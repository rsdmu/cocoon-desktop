import { chmodSync, lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { newId } from "@cocoon/shared";
import { GatewayError } from "../ports.js";
import { WORDS } from "./words.js";

const LIMIT = 200 * 1024 * 1024;
const HOUR = 60 * 60 * 1000;

interface Upload {
  name: string;
  bytes: Buffer | null;
  file: string | null;
  timer: NodeJS.Timeout;
}

/** The last part of a name, without what a file system or a screen could take for something else. */
export function safeName(name: unknown): string {
  const last = typeof name === "string" ? (name.split(/[\\/]/).pop() ?? "") : "";
  // eslint-disable-next-line no-control-regex
  const clean = last.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "").trim();
  return clean === "" || clean === "." || clean === ".." ? "file" : clean.slice(-200);
}

const FOLDER = /^cocoon-uploads-(\d+)-/;

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** What a Cocoon that did not end by itself left in the folder of the system. */
function sweep(): void {
  for (const name of readdirSync(tmpdir())) {
    const pid = Number(FOLDER.exec(name)?.[1]);
    if (!pid || isRunning(pid)) continue;
    const folder = path.join(tmpdir(), name);
    try {
      if (lstatSync(folder).isDirectory()) rmSync(folder, { recursive: true, force: true });
    } catch {
      // Of another person on this computer.
    }
  }
}

/** Files given by a browser: in memory while they are few, then in a private folder, for an hour. */
export function createUploads(options: { memoryLimit?: number; keepMs?: number } = {}) {
  const memoryLimit = options.memoryLimit ?? LIMIT;
  const keepMs = options.keepMs ?? HOUR;
  const uploads = new Map<string, Upload>();
  let inMemory = 0;
  let folder: string | null = null;
  try {
    sweep();
  } catch (error) {
    console.error("[files] the folder of large files could not be looked at", error);
  }

  const privateFolder = (): string => {
    if (!folder) {
      const made = mkdtempSync(path.join(tmpdir(), `cocoon-uploads-${process.pid}-`));
      chmodSync(made, 0o700);
      folder = made;
      process.once("exit", () => rmSync(made, { recursive: true, force: true }));
    }
    return folder;
  };

  const drop = (id: string): void => {
    const upload = uploads.get(id);
    if (!upload) return;
    uploads.delete(id);
    clearTimeout(upload.timer);
    if (upload.bytes) inMemory -= upload.bytes.length;
    if (upload.file) rmSync(upload.file, { force: true });
  };

  return {
    put(name: string, bytes: Buffer): { uploadId: string; name: string; size: number } {
      if (bytes.length === 0) throw new GatewayError("bad_request", WORDS.uploadEmpty);
      if (bytes.length > LIMIT) throw new GatewayError("too_large", WORDS.uploadLarge);
      const uploadId = newId("up");
      const clean = safeName(name);
      const fits = inMemory + bytes.length <= memoryLimit;
      let file: string | null = null;
      if (fits) inMemory += bytes.length;
      else {
        file = path.join(privateFolder(), uploadId);
        writeFileSync(file, bytes, { mode: 0o600, flag: "wx" });
      }
      const timer = setTimeout(() => drop(uploadId), keepMs);
      timer.unref();
      uploads.set(uploadId, { name: clean, bytes: fits ? bytes : null, file, timer });
      return { uploadId, name: clean, size: bytes.length };
    },
    has: (uploadId: string): boolean => uploads.has(uploadId),
    get(uploadId: string): { name: string; bytes: Buffer } {
      const upload = uploads.get(uploadId);
      if (!upload) throw new GatewayError("not_found", WORDS.uploadMissing);
      try {
        return { name: upload.name, bytes: upload.bytes ?? readFileSync(upload.file!) };
      } catch {
        drop(uploadId);
        throw new GatewayError("not_found", WORDS.uploadMissing);
      }
    },
  };
}

export type Uploads = ReturnType<typeof createUploads>;
