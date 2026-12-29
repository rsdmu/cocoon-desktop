import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import {
  failureOf,
  ModelDownloadError,
  type DownloadOptions,
  type DownloadProgress,
  type ModelFileSpec,
} from "./types.js";

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_REDIRECTS = 5;

export function emitProgress(
  onProgress: DownloadOptions["onProgress"],
  progress: DownloadProgress,
): void {
  if (onProgress) {
    onProgress(progress);
  }
}

export function copyLocalFileToPart(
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
      reject(new ModelDownloadError(`Failed writing staging file ${partPath}: ${err.message}`, undefined, failureOf(err)));
    });
    writeStream.on("finish", () => {
      cleanup();
      resolve();
    });

    readStream.pipe(writeStream);
  });
}

/** The page that a Wi-Fi network answers in place of everything, until one signs in: a page, or a length that is not the one of the file. */
function isAnotherPage(res: http.IncomingMessage, fileSpec: ModelFileSpec): boolean {
  const length = Number(res.headers["content-length"] ?? 0);
  return /^text\/html\b/i.test(res.headers["content-type"] ?? "") || (fileSpec.sizeBytes > 0 && length > 0 && length !== fileSpec.sizeBytes);
}

/** Writes the body of a 200 or 206 answer to `.part`, after the bytes already there when the server resumes. */
function writeResponseToPart(
  res: http.IncomingMessage,
  partPath: string,
  fileSpec: ModelFileSpec,
  existingPartBytes: number,
  options: DownloadOptions,
  succeed: () => void,
  fail: (err: Error) => void,
): void {
  const status = res.statusCode ?? 0;
  const requestedResume = existingPartBytes > 0;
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
    fail(new ModelDownloadError(`Connection aborted while downloading ${fileSpec.filename}.`, undefined, "network"));
  });

  res.on("error", (err) => {
    writeStream.destroy();
    fail(new ModelDownloadError(`Stream error downloading ${fileSpec.filename}: ${err.message}`, undefined, "network"));
  });

  writeStream.on("error", (err) => {
    // First: letting the answer go says « aborted », which would hide the full disk.
    fail(new ModelDownloadError(`Disk write error for ${partPath}: ${err.message}`, undefined, failureOf(err)));
    res.destroy();
  });

  writeStream.on("finish", () => {
    if (!res.complete) {
      fail(new ModelDownloadError(`Incomplete HTTP response for ${fileSpec.filename}.`, undefined, "network"));
      return;
    }
    succeed();
  });

  res.pipe(writeStream);
}

export function downloadHttpToPart(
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
        // 511: the network itself asks for a sign-in.
        fail(new ModelDownloadError(`Download failed with HTTP ${status} for ${fileSpec.filename}.`, status, status === 511 ? "network" : "other"));
        return;
      }

      if (status === 200 && isAnotherPage(res, fileSpec)) {
        // Nothing is written: gigabytes may be there already.
        res.destroy();
        fail(new ModelDownloadError(`Something else was answered in place of ${fileSpec.filename}.`, status, "network"));
        return;
      }

      writeResponseToPart(res, partPath, fileSpec, existingPartBytes, options, succeed, fail);
    });

    const onAbort = (): void => {
      req.destroy(new ModelDownloadError("Download aborted."));
    };
    options.signal?.addEventListener("abort", onAbort, { once: true });

    req.on("timeout", () => {
      req.destroy(new ModelDownloadError(`Download timed out after ${timeoutMs} ms.`, undefined, "network"));
    });

    req.on("error", (err) => {
      if (err instanceof ModelDownloadError) {
        fail(err);
      } else {
        fail(new ModelDownloadError(`Request error for ${fileSpec.filename}: ${err.message}`, undefined, "network"));
      }
    });
  });
}
