import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { KeyKeeper } from "./ports.js";

const KEY_BYTES = 32;
const FILE = "vault.key";

/** The vault's key in a file only this account can read. Used where no system keychain is given. */
export function createFileKeeper(dir: string): KeyKeeper {
  const file = path.join(path.resolve(dir), FILE);
  let cached: Buffer | null = null;

  const read = (): Buffer | null => {
    try {
      return fs.readFileSync(file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  };

  const make = (): Buffer => {
    const key = crypto.randomBytes(KEY_BYTES);
    let fd: number;
    try {
      // `wx`: two programs that start together never overwrite each other's key.
      fd = fs.openSync(file, "wx", 0o600);
    } catch (error) {
      const other = (error as NodeJS.ErrnoException).code === "EEXIST" ? read() : null;
      if (other?.length === KEY_BYTES) return other;
      throw error;
    }
    try {
      fs.writeSync(fd, key);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    return key;
  };

  return {
    masterKey() {
      if (!cached) {
        fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
        const found = read();
        if (found?.length === KEY_BYTES) {
          fs.chmodSync(file, 0o600);
          cached = found;
        } else {
          // A key of the wrong size opens nothing. It is kept aside, not deleted.
          if (found) fs.renameSync(file, `${file}.${Date.now()}.damaged`);
          cached = make();
        }
      }
      return Buffer.from(cached);
    },
  };
}
