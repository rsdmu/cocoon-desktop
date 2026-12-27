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

  const readBytes = (name: string): Buffer | null => {
    const file = fileOf(name);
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
      const head = MAGIC.length;
      if (sealed.length < head + NONCE + TAG || !sealed.subarray(0, head).equals(MAGIC)) throw new Error("format");
      const open = crypto.createDecipheriv("aes-256-gcm", key, sealed.subarray(head, head + NONCE), {
        authTagLength: TAG,
      });
      open.setAAD(Buffer.from(name, "utf8"));
      open.setAuthTag(sealed.subarray(head + NONCE, head + NONCE + TAG));
      return Buffer.concat([open.update(sealed.subarray(head + NONCE + TAG)), open.final()]);
    } catch {
      setAside(file, name);
      return null;
    }
  };

  const writeBytes = (name: string, bytes: Buffer): void => {
    const file = fileOf(name);
    const folder = path.dirname(file);
    fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
    const nonce = crypto.randomBytes(NONCE);
    const seal = crypto.createCipheriv("aes-256-gcm", key, nonce, { authTagLength: TAG });
    seal.setAAD(Buffer.from(name, "utf8"));
    const body = Buffer.concat([seal.update(bytes), seal.final()]);
    const temp = `${file}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`;
    try {
      const fd = fs.openSync(temp, "wx", 0o600);
      try {
        fs.writeFileSync(fd, Buffer.concat([MAGIC, nonce, seal.getAuthTag(), body]));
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
    write(name, value) {
      const text = JSON.stringify(value);
      if (text === undefined) throw new Error("Nothing to write.");
      writeBytes(name, Buffer.from(text, "utf8"));
    },
    remove(name) {
      fs.rmSync(fileOf(name), { force: true });
    },
    size: (name) => fs.statSync(fileOf(name), { throwIfNoEntry: false })?.size ?? 0,
    list(folder) {
      const parts = checked(folder);
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(folderOf(parts), { withFileTypes: true });
      } catch {
        return [];
      }
      return entries
        .filter((entry) => entry.isFile() && entry.name.endsWith(EXT))
        .map((entry) => fromDisk(entry.name.slice(0, -EXT.length)))
        .filter((id) => SEGMENT.test(id))
        .map((id) => `${folder}/${id}`)
        .sort();
    },
  };
}
