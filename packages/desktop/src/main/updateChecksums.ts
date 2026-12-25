import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const SHA256_HEX_RE = /^[0-9a-f]{64}$/i;

export function sha256Buffer(data: Buffer): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

export function timingSafeHexEqual(expectedHex: string, actualHex: string): boolean {
  const a = expectedHex.toLowerCase();
  const b = actualHex.toLowerCase();
  if (!SHA256_HEX_RE.test(a) || !SHA256_HEX_RE.test(b) || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

export function hashDirectoryTree(rootDir: string): Record<string, string> {
  const result: Record<string, string> = {};
  const resolvedRoot = path.resolve(rootDir);
  const walk = (currentDir: string): void => {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      const relPosix = path.relative(resolvedRoot, fullPath).split(path.sep).join("/");
      if (entry.isSymbolicLink()) {
        result[relPosix] = `symlink:${fs.readlinkSync(fullPath)}`;
      } else if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile()) {
        result[relPosix] = sha256Buffer(fs.readFileSync(fullPath));
      }
    }
  };
  walk(resolvedRoot);
  return result;
}

export function compareDirectoryHashes(
  expected: Record<string, string>,
  actual: Record<string, string>,
): { match: boolean; mismatchDetail?: string } {
  const expectedKeys = Object.keys(expected).sort();
  const actualKeys = Object.keys(actual).sort();
  if (expectedKeys.length !== actualKeys.length) {
    return {
      match: false,
      mismatchDetail: `File count mismatch (expected ${expectedKeys.length}, found ${actualKeys.length}).`,
    };
  }
  for (let i = 0; i < expectedKeys.length; i += 1) {
    const key = expectedKeys[i];
    if (key !== actualKeys[i]) {
      return { match: false, mismatchDetail: `File set mismatch: expected "${key}", found "${actualKeys[i]}".` };
    }
    if (expected[key] !== actual[key]) {
      return { match: false, mismatchDetail: `Checksum mismatch for "${key}".` };
    }
  }
  return { match: true };
}
