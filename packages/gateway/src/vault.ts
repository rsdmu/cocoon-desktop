import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { GatewayError, type KeyKeeper, type Vault } from "./ports.js";

const MAGIC = Buffer.from("CCV1");
const NONCE = 12;
const TAG = 16;
const EXT = ".sealed";
const SEGMENT = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;
const MAX_DEPTH = 6;
const RETRY_MS = 5_000;

/** Capitals are marked, because « A » and « a » are the same file on macOS and Windows. */
const toDisk = (segment: string): string => segment.replace(/[A-Z]/g, (c) => `^${c.toLowerCase()}`);
const fromDisk = (segment: string): string => segment.replace(/\^([a-z])/g, (_, c: string) => c.toUpperCase());

function checked(name: string): string[] {
  const parts = typeof name === "string" ? name.split("/") : [];
  if (parts.length === 0 || parts.length > MAX_DEPTH || !parts.every((part) => SEGMENT.test(part))) {
    throw new GatewayError("bad_request", {
      en: "Choose another name.",
      fr: "Choisissez un autre nom.",
    });
  }
  return parts;
}

function syncFolder(folder: string): void {
  try {
    const fd = fs.openSync(folder, "r");
    try {
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    // Windows cannot sync a folder. The rename is still atomic.
  }
}

function bytesOf(value: unknown): Buffer {
  const text = JSON.stringify(value);
  if (text === undefined) throw new Error("Nothing to write.");
  return Buffer.from(text, "utf8");
}

function seal(key: Buffer, name: string, bytes: Buffer): Buffer {
  const nonce = crypto.randomBytes(NONCE);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, nonce, { authTagLength: TAG });
  cipher.setAAD(Buffer.from(name, "utf8"));
  const body = Buffer.concat([cipher.update(bytes), cipher.final()]);
  return Buffer.concat([MAGIC, nonce, cipher.getAuthTag(), body]);
}

/** Throws when the bytes were changed, or sealed under another name or key. */
function unseal(key: Buffer, name: string, sealed: Buffer): Buffer {
  const head = MAGIC.length;
  if (sealed.length < head + NONCE + TAG || !sealed.subarray(0, head).equals(MAGIC)) throw new Error("format");
  const cipher = crypto.createDecipheriv("aes-256-gcm", key, sealed.subarray(head, head + NONCE), { authTagLength: TAG });
  cipher.setAAD(Buffer.from(name, "utf8"));
  cipher.setAuthTag(sealed.subarray(head + NONCE, head + NONCE + TAG));
  return Buffer.concat([cipher.update(sealed.subarray(head + NONCE + TAG)), cipher.final()]);
}

/**
 * One sealed file for each record: magic, nonce, tag, then the words. The record's name is
 * authenticated with it, so a file put in the place of another does not open.
 *
 * `list("docs")` gives whole names (`docs/x`), ready for `read`, only of that folder, sorted.
 * A record and its bytes share one space of names: `write` and `writeBytes` replace each other.
 */
export function createVault({ dir, keeper }: { dir: string; keeper: KeyKeeper }): Vault {
  const root = path.resolve(dir);
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  fs.chmodSync(root, 0o700);
  const master = keeper.masterKey();
  if (master.length < 32) throw new Error("The vault key is too short.");
  const key = Buffer.from(crypto.hkdfSync("sha256", master, Buffer.alloc(0), "cocoon-vault-v1", 32));

  const folderOf = (parts: string[]): string => path.join(root, ...parts.map(toDisk));
  const fileOf = (name: string): string => folderOf(checked(name)) + EXT;

  const setAside = (file: string, name: string): void => {
    let target = `${file}.damaged`;
    if (fs.existsSync(target)) target = `${file}.${Date.now()}.damaged`;
    try {
      fs.renameSync(file, target);
    } catch {
      // Already gone, or a read-only disk: the record stays closed either way.
    }
    console.error(`[vault] « ${name} » does not open and was set aside.`);
  };

  /** What the disk refused, most often because it is full. */
  const late = new Map<string, Buffer>();
  const listeners: Array<(name: string) => void> = [];
  let timer: NodeJS.Timeout | undefined;

  const readBytes = (name: string): Buffer | null => {
    const file = fileOf(name);
    const waiting = late.get(name);
    if (waiting) return waiting;
    let sealed: Buffer;
    try {
      sealed = fs.readFileSync(file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      // A disk that does not answer is not a damaged record: leave the file where it is.
      throw new GatewayError("internal", {
        en: "Cocoon could not read its files. Check the disk, then try again.",
        fr: "Cocoon n’a pas pu lire ses fichiers. Vérifiez le disque, puis réessayez.",
      });
    }
    try {
      return unseal(key, name, sealed);
    } catch {
      setAside(file, name);
      return null;
    }
  };

  const writeBytes = (name: string, bytes: Buffer): void => {
    const file = fileOf(name);
    const folder = path.dirname(file);
    fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
    const sealed = seal(key, name, bytes);
    const temp = `${file}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`;
    try {
      const fd = fs.openSync(temp, "wx", 0o600);
      try {
        fs.writeFileSync(fd, sealed);
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      fs.renameSync(temp, file);
    } catch (error) {
      fs.rmSync(temp, { force: true });
      throw error;
    }
    syncFolder(folder);
    late.delete(name);
  };

  const flush = (): void => {
    clearTimeout(timer);
    timer = undefined;
    for (const [name, bytes] of [...late]) {
      try {
        writeBytes(name, bytes);
      } catch {
        continue;
      }
      for (const listener of listeners) listener(name);
    }
    if (late.size) later();
  };

  const later = (): void => {
    timer ??= setTimeout(flush, RETRY_MS);
    timer.unref?.();
  };

  return {
    readBytes,
    writeBytes,
    read<T>(name: string): T | null {
      const bytes = readBytes(name);
      if (!bytes) return null;
      try {
        return JSON.parse(bytes.toString("utf8")) as T;
      } catch {
        setAside(fileOf(name), name);
        return null;
      }
    },
    write: (name, value) => writeBytes(name, bytesOf(value)),
    keep(name, value) {
      const bytes = bytesOf(value);
      try {
        writeBytes(name, bytes);
      } catch (error) {
        late.set(name, bytes);
        later();
        try {
          console.error(`[vault] « ${name} » is not on the disk yet: ${(error as NodeJS.ErrnoException).code ?? "refused"}.`);
        } catch {
          // The log is on the same full disk: the work is held all the same.
        }
      }
    },
    late: (name) => (name ? late.has(name) : late.size > 0),
    whenKept: (listener) => void listeners.push(listener),
    flush,
    remove(name) {
      late.delete(name);
      fs.rmSync(fileOf(name), { force: true });
    },
    size: (name) => late.get(name)?.length ?? fs.statSync(fileOf(name), { throwIfNoEntry: false })?.size ?? 0,
    list(folder) {
      const parts = checked(folder);
      const waiting = [...late.keys()].filter((name) => name.startsWith(`${folder}/`) && !name.includes("/", folder.length + 1));
      let entries: fs.Dirent[] = [];
      try {
        entries = fs.readdirSync(folderOf(parts), { withFileTypes: true });
      } catch {
        // No such folder yet.
      }
      const kept = entries
        .filter((entry) => entry.isFile() && entry.name.endsWith(EXT))
        .map((entry) => fromDisk(entry.name.slice(0, -EXT.length)))
        .filter((id) => SEGMENT.test(id))
        .map((id) => `${folder}/${id}`);
      return [...new Set([...kept, ...waiting])].sort();
    },
  };
}
