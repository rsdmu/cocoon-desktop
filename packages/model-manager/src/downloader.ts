import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assertSafeFilename, isValidSha256 } from "./manifestStore.js";
import {
  ChecksumMismatchError,
  ModelDownloadError,
  type DownloadOptions,
  type DownloadProgress,
  type InstalledModelFile,
  type ModelFileSpec,
  type ModelVariantSpec,
} from "./types.js";

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_REDIRECTS = 5;

function timingSafeHexEqual(expectedHex: string, actualHex: string): boolean {
  const a = expectedHex.trim().toLowerCase();
  const b = actualHex.trim().toLowerCase();
  if (!isValidSha256(a) || !isValidSha256(b)) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

function isWithinDir(candidatePath: string, rootDir: string): boolean {
  const rel = path.relative(path.resolve(rootDir), path.resolve(candidatePath));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function sanitizeKey(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]+/g, "_");
}

function emitProgress(
  onProgress: DownloadOptions["onProgress"],
  progress: DownloadProgress,
): void {
  if (onProgress) {
    onProgress(progress);
  }
}

/**
 * Compute the lowercase hexadecimal SHA-256 digest of a file using streaming reads.
 */
export function computeFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    const stream = fs.createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", (err) => reject(err));
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

/**
 * Stream-verify a file on disk against an expected 64-character SHA-256 digest.
 */
export async function verifyFileSha256(
  filePath: string,
  expectedSha256: string,
): Promise<boolean> {
  if (!isValidSha256(expectedSha256)) {
    return false;
  }
  let stat: fs.Stats;
  try {
    stat = fs.statSync(filePath);
  } catch {
    return false;
  }
  if (!stat.isFile()) {
    return false;
  }
  const actualSha256 = await computeFileSha256(filePath);
  return timingSafeHexEqual(expectedSha256, actualSha256);
}

function copyLocalFileToPart(
  sourcePath: string,
  partPath: string,
  fileSpec: ModelFileSpec,
  options: DownloadOptions,
): Promise<void> {
  return new Promise((resolve, reject) => {
    let stat: fs.Stats;
    try {
      stat = fs.statSync(sourcePath);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      reject(new ModelDownloadError(`Local source file not readable at ${sourcePath}: ${msg}`));
      return;
    }
    if (!stat.isFile()) {
      reject(new ModelDownloadError(`Local source path is not a regular file: ${sourcePath}`));
      return;
    }

    const totalBytes = fileSpec.sizeBytes > 0 ? fileSpec.sizeBytes : stat.size;
    let bytesCopied = 0;

    const readStream = fs.createReadStream(sourcePath);
    const writeStream = fs.createWriteStream(partPath, { flags: "w" });

    const onAbort = (): void => {
      readStream.destroy(new ModelDownloadError("Download aborted."));
      writeStream.destroy();
    };
    options.signal?.addEventListener("abort", onAbort, { once: true });

    const cleanup = (): void => {
      options.signal?.removeEventListener("abort", onAbort);
    };

    readStream.on("data", (chunk: string | Buffer) => {
      bytesCopied += typeof chunk === "string" ? Buffer.byteLength(chunk) : chunk.length;
      emitProgress(options.onProgress, {
        filename: fileSpec.filename,
        role: fileSpec.role,
        bytesDownloaded: bytesCopied,
        totalBytes,
        resumedFromBytes: 0,
        percent: totalBytes > 0 ? Math.min(100, Math.round((bytesCopied / totalBytes) * 100)) : 100,
        phase: "downloading",
      });
    });

    readStream.on("error", (err) => {
      cleanup();
      writeStream.destroy();
      reject(new ModelDownloadError(`Failed reading local source ${sourcePath}: ${err.message}`));
    });
    writeStream.on("error", (err) => {
      cleanup();
      readStream.destroy();
      reject(new ModelDownloadError(`Failed writing staging file ${partPath}: ${err.message}`));
    });
    writeStream.on("finish", () => {
      cleanup();
      resolve();
    });

    readStream.pipe(writeStream);
  });
}

function downloadHttpToPart(
  urlStr: string,
  partPath: string,
  fileSpec: ModelFileSpec,
  existingPartBytes: number,
  options: DownloadOptions,
  redirectCount = 0,
): Promise<void> {
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(new ModelDownloadError("Download aborted before request started."));
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(urlStr);
    } catch {
      reject(new ModelDownloadError(`Invalid download URL: ${urlStr}`));
      return;
    }

    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      reject(new ModelDownloadError(`Unsupported HTTP protocol: ${parsedUrl.protocol}`));
      return;
    }

    const transport = parsedUrl.protocol === "https:" ? https : http;
    const headers: Record<string, string> = {
      "User-Agent": "Cocoon-ModelManager/0.2.0",
    };
    const requestedResume = existingPartBytes > 0;
    if (requestedResume) {
      headers.Range = `bytes=${existingPartBytes}-`;
    }

    let settled = false;
    const fail = (err: Error): void => {
      if (!settled) {
        settled = true;
        options.signal?.removeEventListener("abort", onAbort);
        reject(err);
      }
    };
    const succeed = (): void => {
      if (!settled) {
        settled = true;
        options.signal?.removeEventListener("abort", onAbort);
        resolve();
      }
    };

    const req = transport.get(parsedUrl, { headers, timeout: timeoutMs }, (res) => {
      const status = res.statusCode ?? 0;

      if ([301, 302, 303, 307, 308].includes(status)) {
        const location = res.headers.location;
        res.resume();
        if (!location) {
          fail(new ModelDownloadError(`HTTP ${status} redirect missing Location header.`, status));
          return;
        }
        if (redirectCount >= maxRedirects) {
          fail(new ModelDownloadError(`Exceeded maximum redirects (${maxRedirects}).`, status));
          return;
        }
        const nextUrl = new URL(location, parsedUrl).toString();
        options.signal?.removeEventListener("abort", onAbort);
        settled = true;
        downloadHttpToPart(nextUrl, partPath, fileSpec, existingPartBytes, options, redirectCount + 1)
          .then(resolve, reject);
        return;
      }

      if (status === 416 && requestedResume) {
        res.resume();
        fs.rmSync(partPath, { force: true });
        options.signal?.removeEventListener("abort", onAbort);
        settled = true;
        downloadHttpToPart(urlStr, partPath, fileSpec, 0, options, redirectCount).then(resolve, reject);
        return;
      }

      if (status !== 200 && status !== 206) {
        res.resume();
        fail(new ModelDownloadError(`Download failed with HTTP ${status} for ${fileSpec.filename}.`, status));
        return;
      }

      let appendMode = false;
      let resumedFromBytes = 0;

      if (status === 206 && requestedResume) {
        const contentRange = res.headers["content-range"];
        if (contentRange && !contentRange.startsWith(`bytes ${existingPartBytes}-`)) {
          res.resume();
          fail(
            new ModelDownloadError(
              `Server returned unexpected Content-Range "${contentRange}" for offset ${existingPartBytes}.`,
              status,
            ),
          );
          return;
        }
        appendMode = true;
        resumedFromBytes = existingPartBytes;
      }

      const contentLengthHeader = Number(res.headers["content-length"] ?? 0);
      const totalBytes =
        fileSpec.sizeBytes > 0
          ? fileSpec.sizeBytes
          : contentLengthHeader > 0
            ? resumedFromBytes + contentLengthHeader
            : 0;

      let bytesDownloaded = resumedFromBytes;
      const writeStream = fs.createWriteStream(partPath, { flags: appendMode ? "a" : "w" });

      res.on("data", (chunk: Buffer) => {
        bytesDownloaded += chunk.length;
        emitProgress(options.onProgress, {
          filename: fileSpec.filename,
          role: fileSpec.role,
          bytesDownloaded,
          totalBytes,
          resumedFromBytes,
          percent:
            totalBytes > 0 ? Math.min(100, Math.round((bytesDownloaded / totalBytes) * 100)) : 0,
          phase: "downloading",
        });
      });

      res.on("aborted", () => {
        writeStream.destroy();
        fail(new ModelDownloadError(`Connection aborted while downloading ${fileSpec.filename}.`));
      });

      res.on("error", (err) => {
        writeStream.destroy();
        fail(new ModelDownloadError(`Stream error downloading ${fileSpec.filename}: ${err.message}`));
      });

      writeStream.on("error", (err) => {
        res.destroy();
        fail(new ModelDownloadError(`Disk write error for ${partPath}: ${err.message}`));
      });

      writeStream.on("finish", () => {
        if (!res.complete) {
          fail(new ModelDownloadError(`Incomplete HTTP response for ${fileSpec.filename}.`));
          return;
        }
        succeed();
      });

      res.pipe(writeStream);
    });

    const onAbort = (): void => {
      req.destroy(new ModelDownloadError("Download aborted."));
    };
    options.signal?.addEventListener("abort", onAbort, { once: true });

    req.on("timeout", () => {
      req.destroy(new ModelDownloadError(`Download timed out after ${timeoutMs} ms.`));
    });

    req.on("error", (err) => {
      if (err instanceof ModelDownloadError) {
        fail(err);
      } else {
        fail(new ModelDownloadError(`Request error for ${fileSpec.filename}: ${err.message}`));
      }
    });
  });
}

/**
 * Download a single model file shard (`http://`, `https://`, or `file://`) into `.part`
 * with HTTP `Range` resume support, stream-verify SHA-256 before atomic `renameSync`,
 * and delete tampered `.part` files on mismatch without touching existing destination files.
 */
export async function downloadVerifiedFile(
  fileSpec: ModelFileSpec,
  destDir: string,
  options: DownloadOptions = {},
): Promise<InstalledModelFile> {
  const safeName = assertSafeFilename(fileSpec.filename, "fileSpec.filename");
  if (!isValidSha256(fileSpec.sha256)) {
    throw new ModelDownloadError(`Invalid expected SHA-256 for ${safeName}.`);
  }
  const expectedSha256 = fileSpec.sha256.toLowerCase();

  const resolvedDestDir = path.resolve(destDir);
  fs.mkdirSync(resolvedDestDir, { recursive: true });
  const destPath = path.join(resolvedDestDir, safeName);
  if (!isWithinDir(destPath, resolvedDestDir)) {
    throw new ModelDownloadError(`Destination path escapes target directory: ${destPath}`);
  }

  if (!options.forceRedownload && fs.existsSync(destPath)) {
    if (await verifyFileSha256(destPath, expectedSha256)) {
      const existingStat = fs.statSync(destPath);
      emitProgress(options.onProgress, {
        filename: safeName,
        role: fileSpec.role,
        bytesDownloaded: existingStat.size,
        totalBytes: existingStat.size,
        resumedFromBytes: existingStat.size,
        percent: 100,
        phase: "complete",
      });
      return {
        role: fileSpec.role,
        filename: safeName,
        path: destPath,
        sizeBytes: existingStat.size,
        sha256: expectedSha256,
        ...(fileSpec.lazyMmapSsd !== undefined ? { lazyMmapSsd: fileSpec.lazyMmapSsd } : {}),
      };
    }
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(fileSpec.url);
  } catch {
    throw new ModelDownloadError(`Invalid file URL "${fileSpec.url}" for ${safeName}.`);
  }

  const partPath = `${destPath}.part`;
  let resumedFromBytes = 0;

  if (parsedUrl.protocol === "file:") {
    const sourcePath = fileURLToPath(parsedUrl);
    await copyLocalFileToPart(sourcePath, partPath, fileSpec, options);
  } else if (parsedUrl.protocol === "http:" || parsedUrl.protocol === "https:") {
    if (fs.existsSync(partPath)) {
      const partStat = fs.statSync(partPath);
      if (partStat.isFile() && partStat.size > 0) {
        if (fileSpec.sizeBytes > 0 && partStat.size === fileSpec.sizeBytes) {
          if (await verifyFileSha256(partPath, expectedSha256)) {
            fs.renameSync(partPath, destPath);
            emitProgress(options.onProgress, {
              filename: safeName,
              role: fileSpec.role,
              bytesDownloaded: partStat.size,
              totalBytes: partStat.size,
              resumedFromBytes: partStat.size,
              percent: 100,
              phase: "complete",
            });
            return {
              role: fileSpec.role,
              filename: safeName,
              path: destPath,
              sizeBytes: partStat.size,
              sha256: expectedSha256,
              ...(fileSpec.lazyMmapSsd !== undefined ? { lazyMmapSsd: fileSpec.lazyMmapSsd } : {}),
            };
          }
          fs.rmSync(partPath, { force: true });
        } else if (fileSpec.sizeBytes > 0 && partStat.size > fileSpec.sizeBytes) {
          fs.rmSync(partPath, { force: true });
        } else {
          resumedFromBytes = partStat.size;
        }
      }
    }

    await downloadHttpToPart(fileSpec.url, partPath, fileSpec, resumedFromBytes, options);
  } else {
    throw new ModelDownloadError(`Unsupported URL protocol "${parsedUrl.protocol}" for ${safeName}.`);
  }

  const partStat = fs.statSync(partPath);
  emitProgress(options.onProgress, {
    filename: safeName,
    role: fileSpec.role,
    bytesDownloaded: partStat.size,
    totalBytes: fileSpec.sizeBytes > 0 ? fileSpec.sizeBytes : partStat.size,
    resumedFromBytes,
    percent: 100,
    phase: "verifying",
  });

  const actualSha256 = await computeFileSha256(partPath);
  if (!timingSafeHexEqual(expectedSha256, actualSha256)) {
    fs.rmSync(partPath, { force: true });
    throw new ChecksumMismatchError(partPath, expectedSha256, actualSha256);
  }

  fs.renameSync(partPath, destPath);
  emitProgress(options.onProgress, {
    filename: safeName,
    role: fileSpec.role,
    bytesDownloaded: partStat.size,
    totalBytes: partStat.size,
    resumedFromBytes,
    percent: 100,
    phase: "complete",
  });

  return {
    role: fileSpec.role,
    filename: safeName,
    path: destPath,
    sizeBytes: partStat.size,
    sha256: expectedSha256,
    ...(fileSpec.lazyMmapSsd !== undefined ? { lazyMmapSsd: fileSpec.lazyMmapSsd } : {}),
  };
}

/**
 * Download and verify ALL shards of a model variant (`model` + optional `ple_ssd` shard)
 * atomically via a staging directory so failed/tampered shards never pollute `modelsDir`.
 */
export async function downloadVariant(
  variant: ModelVariantSpec,
  modelsDir: string,
  options: DownloadOptions = {},
): Promise<InstalledModelFile[]> {
  if (!variant.files || variant.files.length === 0) {
    throw new ModelDownloadError(`Variant "${variant.id}" has no files to download.`);
  }

  const resolvedModelsDir = path.resolve(modelsDir);
  fs.mkdirSync(resolvedModelsDir, { recursive: true });

  const stageKey = `${sanitizeKey(variant.id)}-${sanitizeKey(variant.revision.slice(0, 12))}`;
  const stageDir = path.join(resolvedModelsDir, ".staging", stageKey);

  const pendingCommits: Array<{ stagedPath: string; finalPath: string }> = [];
  const results: InstalledModelFile[] = [];

  try {
    for (const fileSpec of variant.files) {
      const safeName = assertSafeFilename(fileSpec.filename, "variant.file.filename");
      const finalPath = path.join(resolvedModelsDir, safeName);
      if (!isWithinDir(finalPath, resolvedModelsDir)) {
        throw new ModelDownloadError(`Variant file escapes models directory: ${finalPath}`);
      }

      if (!options.forceRedownload && fs.existsSync(finalPath)) {
        if (await verifyFileSha256(finalPath, fileSpec.sha256)) {
          const stat = fs.statSync(finalPath);
          emitProgress(options.onProgress, {
            filename: safeName,
            role: fileSpec.role,
            bytesDownloaded: stat.size,
            totalBytes: stat.size,
            resumedFromBytes: stat.size,
            percent: 100,
            phase: "complete",
          });
          results.push({
            role: fileSpec.role,
            filename: safeName,
            path: finalPath,
            sizeBytes: stat.size,
            sha256: fileSpec.sha256.toLowerCase(),
            ...(fileSpec.lazyMmapSsd !== undefined ? { lazyMmapSsd: fileSpec.lazyMmapSsd } : {}),
          });
          continue;
        }
      }

      const staged = await downloadVerifiedFile(fileSpec, stageDir, options);
      pendingCommits.push({ stagedPath: staged.path, finalPath });
      results.push({
        ...staged,
        path: finalPath,
      });
    }
  } catch (err) {
    if (err instanceof ChecksumMismatchError) {
      fs.rmSync(stageDir, { recursive: true, force: true });
    }
    throw err;
  }

  const committed: Array<{ stagedPath: string; finalPath: string }> = [];
  try {
    for (const item of pendingCommits) {
      fs.renameSync(item.stagedPath, item.finalPath);
      committed.push(item);
    }
  } catch (err) {
    for (const item of committed.reverse()) {
      try {
        if (fs.existsSync(item.finalPath)) {
          fs.renameSync(item.finalPath, item.stagedPath);
        }
      } catch {
        // Best-effort undo on filesystem rename error.
      }
    }
    throw err;
  }

  try {
    if (fs.existsSync(stageDir) && fs.readdirSync(stageDir).length === 0) {
      fs.rmdirSync(stageDir);
    }
    const stagingRoot = path.join(resolvedModelsDir, ".staging");
    if (fs.existsSync(stagingRoot) && fs.readdirSync(stagingRoot).length === 0) {
      fs.rmdirSync(stagingRoot);
    }
  } catch {
    // Non-fatal staging directory cleanup.
  }

  return results;
}
