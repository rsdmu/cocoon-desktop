import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assertSafeFilename, isValidSha256 } from "./manifestStore.js";
import { copyLocalFileToPart, downloadHttpToPart, emitProgress } from "./partTransfer.js";
import {
  ChecksumMismatchError,
  ModelDownloadError,
  type DownloadOptions,
  type InstalledModelFile,
  type ModelFileSpec,
  type ModelVariantSpec,
} from "./types.js";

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

  if (fs.existsSync(destPath)) {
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

/** Files wait here until all of a version are verified. */
const stagingOf = (variant: ModelVariantSpec, modelsDir: string): string =>
  path.join(modelsDir, ".staging", `${sanitizeKey(variant.id)}-${sanitizeKey(variant.revision.slice(0, 12))}`);

const bytesAt = (file: string): number => {
  try {
    const stat = fs.statSync(file);
    return stat.isFile() ? stat.size : 0;
  } catch {
    return 0; // Not there, or not readable: nothing is kept.
  }
};

/** What an earlier download of this version left: its whole files, and the part of the next one. */
export function bytesKept(variant: ModelVariantSpec, modelsDir: string, alsoIn: readonly string[] = []): number {
  const stageDir = stagingOf(variant, path.resolve(modelsDir));
  return variant.files.reduce((sum, { filename, sizeBytes }) => {
    const staged = path.join(stageDir, filename);
    if ([...[modelsDir, ...alsoIn].map((dir) => path.join(dir, filename)), staged].some((file) => bytesAt(file) === sizeBytes)) return sum + sizeBytes;
    const part = bytesAt(`${staged}.part`);
    // More than the file holds is not this file: it is taken again from the start.
    return part > sizeBytes ? sum : sum + part;
  }, 0);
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

  const stageDir = stagingOf(variant, resolvedModelsDir);

  const pendingCommits: Array<{ stagedPath: string; finalPath: string }> = [];
  const results: InstalledModelFile[] = [];

  try {
    for (const fileSpec of variant.files) {
      const safeName = assertSafeFilename(fileSpec.filename, "variant.file.filename");
      const finalPath = path.join(resolvedModelsDir, safeName);
      if (!isWithinDir(finalPath, resolvedModelsDir)) {
        throw new ModelDownloadError(`Variant file escapes models directory: ${finalPath}`);
      }

      const places = [finalPath, ...(options.alsoIn ?? []).map((dir) => path.join(path.resolve(dir), safeName))];
      let here: string | undefined;
      for (const place of places) if (!here && await verifyFileSha256(place, fileSpec.sha256)) here = place;
      if (here) {
        const { size } = fs.statSync(here);
        emitProgress(options.onProgress, {
          filename: safeName,
          role: fileSpec.role,
          bytesDownloaded: size,
          totalBytes: size,
          resumedFromBytes: size,
          percent: 100,
          phase: "complete",
        });
        results.push({
          role: fileSpec.role,
          filename: safeName,
          path: here,
          sizeBytes: size,
          sha256: fileSpec.sha256.toLowerCase(),
          ...(fileSpec.lazyMmapSsd !== undefined ? { lazyMmapSsd: fileSpec.lazyMmapSsd } : {}),
        });
        continue;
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
