import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Vault } from "@cocoon/gateway";

/** A file exactly as it was opened. */
export interface Original {
  key: string;
  bytes: Buffer;
}

/**
 * Private copies. The originals are sealed in the vault, so that a later save starts from the very
 * file the person saw. The adapters need real paths: they only see `work`, for the time of one act.
 */
export interface Stash {
  keep(bytes: Buffer, ext: string): void;
  /** The file a source block came from: its id holds the key (`s<key>_12`). */
  original(ids: string[], ext: string): Original | null;
  byKey(key: string, ext: string): Buffer | null;
  /** Deletes the originals that no document names any more. */
  forget(keysStillUsed: ReadonlySet<string>): void;
  /** The folder the adapters may read and write. */
  root: string;
  withFolder<T>(work: (folder: string) => Promise<T>): Promise<T>;
}

const FOLDER = "originals";
const KEY = /^[sa]([0-9a-f]{16})_/;
const KEYS = /"[sa]([0-9a-f]{16})_/g;
const ORIGINAL = /^([0-9a-f]{16})\.(docx|xlsx|pptx|csv|md|txt)$/;

export const keyOf = (id: string): string | null => KEY.exec(id)?.[1] ?? null;
export const sha256 = (bytes: Uint8Array): string => crypto.createHash("sha256").update(bytes).digest("hex");
/** The first half of a SHA-256 names a file in the ids of its blocks. */
export const keyFor = (bytes: Uint8Array): string => sha256(bytes).slice(0, 16);
/** Every key named in a stored document, its earlier versions included. */
export const keysIn = (record: string): string[] => [...record.matchAll(KEYS)].map((m) => m[1]);

/** The first versions left the originals in clear on the disk. */
function sealOlder(folder: string, vault: Vault): void {
  if (!fs.existsSync(folder)) return;
  for (const name of fs.readdirSync(folder)) {
    if (ORIGINAL.test(name) && !vault.readBytes(`${FOLDER}/${name}`)) {
      vault.writeBytes(`${FOLDER}/${name}`, fs.readFileSync(path.join(folder, name)));
    }
  }
  fs.rmSync(folder, { recursive: true, force: true });
}

export function createStash(dataDir: string, vault: Vault): Stash {
  const root = path.join(path.resolve(dataDir), "files");
  const works = path.join(root, "work");
  // What an act cut short by a power failure left behind.
  fs.rmSync(works, { recursive: true, force: true });
  fs.mkdirSync(works, { recursive: true, mode: 0o700 });
  sealOlder(path.join(root, FOLDER), vault);

  const byKey = (key: string, ext: string): Buffer | null =>
    ORIGINAL.test(key + ext) ? vault.readBytes(`${FOLDER}/${key}${ext}`) : null;

  return {
    root,
    byKey,

    keep(bytes, ext) {
      const key = keyFor(bytes);
      if (!byKey(key, ext)) vault.writeBytes(`${FOLDER}/${key}${ext}`, bytes);
    },

    original(ids, ext) {
      const counts = new Map<string, number>();
      for (const id of ids) {
        const key = keyOf(id);
        if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      for (const [key] of [...counts].sort((a, b) => b[1] - a[1])) {
        const bytes = byKey(key, ext);
        if (bytes) return { key, bytes };
      }
      return null;
    },

    forget(keysStillUsed) {
      for (const name of vault.list(FOLDER)) {
        const key = ORIGINAL.exec(name.slice(FOLDER.length + 1))?.[1];
        if (key && !keysStillUsed.has(key)) vault.remove(name);
      }
    },

    async withFolder(work) {
      const folder = fs.mkdtempSync(path.join(works, "w-"));
      try {
        return await work(folder);
      } finally {
        fs.rmSync(folder, { recursive: true, force: true });
      }
    },
  };
}
