import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { crc32, inflateRawSync } from "node:zlib";
import type { PluginManifest } from "@cocoon/shared";
import { MANIFEST_NAME, parseManifest, PLUGIN_ID } from "./manifest.js";
import { fail } from "./words.js";

/** The files of a plugin: read from a folder or a zip, checked, put in place. Nothing is run. */

export interface PackageFile {
  /** Relative, with « / ». */
  name: string;
  bytes: Buffer;
  executable: boolean;
}

export const LIMITS = { files: 3000, fileBytes: 20 * 1024 * 1024, totalBytes: 60 * 1024 * 1024, depth: 24, nameLength: 400 };

const tooMany = () => fail("too_large", `The plugin has more than ${LIMITS.files} files.`, `Le module contient plus de ${LIMITS.files} fichiers.`);
const tooLarge = () => fail("too_large", "The plugin is too large. The limit is 60 MB, and 20 MB for one file.", "Le module est trop volumineux. La limite est de 60 Mo, et de 20 Mo pour un fichier.");
const badZip = () => fail("bad_request", "This zip file cannot be read. Make it again, then try once more.", "Ce fichier zip est illisible. Créez-le de nouveau, puis réessayez.");
const unsafeName = (name: string) => {
  const shown = JSON.stringify(name.slice(0, 120));
  return fail("bad_request", `The plugin was refused: the file name ${shown} is not safe.`, `Le module a été refusé : le nom de fichier ${shown} n’est pas sûr.`);
};
const linkRefused = (name: string) =>
  fail("bad_request", `The plugin was refused: « ${name.slice(0, 120)} » is a link to another file. Put the file itself.`, `Le module a été refusé : « ${name.slice(0, 120)} » est un lien vers un autre fichier. Mettez le fichier lui-même.`);

/** What systems and tools leave behind, never needed to run. `.bin` holds only links. */
function ignored(name: string): boolean {
  const parts = name.split("/");
  const last = parts[parts.length - 1];
  return parts[0] === "__MACOSX" || parts.includes(".git") || last === ".DS_Store" || last.startsWith("._") || /(?:^|\/)node_modules\/\.bin(?:\/|$)/.test(name);
}

function checkName(name: string): void {
  // A colon is a drive or a hidden stream on Windows; a backslash is a folder there.
  if (!name || name.length > LIMITS.nameLength || /[\\:\u0000-\u001f]/.test(name) || name.startsWith("/")) throw unsafeName(name);
  const parts = name.split("/");
  if (parts.length > LIMITS.depth || parts.some((part) => part === "" || part === "." || part === ".." || /[. ]$/.test(part))) throw unsafeName(name);
}

/** Two names that differ only by case are one file on macOS and Windows. */
function checkTogether(files: PackageFile[]): PackageFile[] {
  const seen = new Set<string>();
  for (const file of files) {
    const key = file.name.normalize("NFC").toLowerCase();
    if (seen.has(key)) throw unsafeName(file.name);
    seen.add(key);
  }
  for (const key of seen) {
    for (let at = key.lastIndexOf("/"); at > 0; at = key.lastIndexOf("/", at - 1)) {
      if (seen.has(key.slice(0, at))) throw unsafeName(key);
    }
  }
  return files;
}

export function readFolder(root: string): PackageFile[] {
  const files: PackageFile[] = [];
  let total = 0;
  const walk = (relative: string): void => {
    for (const entry of fs.readdirSync(path.join(root, relative), { withFileTypes: true })) {
      const name = relative ? `${relative}/${entry.name}` : entry.name;
      if (ignored(name)) continue;
      checkName(name);
      if (entry.isSymbolicLink()) throw linkRefused(name);
      if (entry.isDirectory()) {
        walk(name);
        continue;
      }
      if (!entry.isFile()) throw unsafeName(name);
      if (files.length >= LIMITS.files) throw tooMany();
      // O_NOFOLLOW: the file could become a link between the listing and the reading.
      const fd = fs.openSync(path.join(root, name), fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
      try {
        const stat = fs.fstatSync(fd);
        total += stat.size;
        if (stat.size > LIMITS.fileBytes || total > LIMITS.totalBytes) throw tooLarge();
        files.push({ name, bytes: fs.readFileSync(fd), executable: (stat.mode & 0o111) !== 0 });
      } finally {
        fs.closeSync(fd);
      }
    }
  };
  walk("");
  return checkTogether(files);
}

/**
 * Reads a zip from its central directory. The attributes there are the only place where a link
 * shows, and each file is inflated with a hard limit: a declared size is never believed.
 */
export function readZip(zip: Buffer): PackageFile[] {
  if (zip.length > LIMITS.totalBytes) throw tooLarge();
  let end = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 0xffff); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw badZip();
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  if (count > LIMITS.files * 2) throw tooMany();
  const files: PackageFile[] = [];
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (at + 46 > zip.length || zip.readUInt32LE(at) !== 0x02014b50) throw badZip();
    const flags = zip.readUInt16LE(at + 8);
    const method = zip.readUInt16LE(at + 10);
    const crc = zip.readUInt32LE(at + 16);
    const packed = zip.readUInt32LE(at + 20);
    const size = zip.readUInt32LE(at + 24);
    const nameLength = zip.readUInt16LE(at + 28);
    const mode = zip.readUInt32LE(at + 38) >>> 16;
    const local = zip.readUInt32LE(at + 42);
    const name = zip.toString("utf8", at + 46, at + 46 + nameLength);
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);

    const folder = name.endsWith("/");
    const plain = folder ? name.slice(0, -1) : name;
    checkName(plain);
    if (ignored(plain)) continue;
    const type = mode & 0o170000;
    if (type === 0o120000) throw linkRefused(plain);
    if (folder) continue;
    if (type !== 0 && type !== 0o100000) throw unsafeName(plain);
    if (flags & 1 || (method !== 0 && method !== 8)) throw badZip();
    if (files.length >= LIMITS.files) throw tooMany();
    total += size;
    if (size > LIMITS.fileBytes || total > LIMITS.totalBytes) throw tooLarge();
    files.push({ name: plain, bytes: unpack(zip, { local, packed, size, method, crc }), executable: (mode & 0o111) !== 0 });
  }
  return checkTogether(withoutWrapper(files));
}

function unpack(zip: Buffer, entry: { local: number; packed: number; size: number; method: number; crc: number }): Buffer {
  const { local, packed, size, method, crc } = entry;
  if (local + 30 > zip.length || zip.readUInt32LE(local) !== 0x04034b50) throw badZip();
  const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  if (start + packed > zip.length) throw badZip();
  const raw = zip.subarray(start, start + packed);
  let bytes: Buffer;
  try {
    bytes = method === 0 ? Buffer.from(raw) : inflateRawSync(raw, { maxOutputLength: Math.max(1, size) });
  } catch {
    throw badZip();
  }
  if (bytes.length !== size || crc32(bytes) !== crc) throw badZip();
  return bytes;
}

/** A zip made from a folder often holds that one folder: its content is the plugin. */
function withoutWrapper(files: PackageFile[]): PackageFile[] {
  if (files.some((f) => f.name === MANIFEST_NAME)) return files;
  const top = files[0]?.name.split("/")[0];
  if (!top || !files.every((f) => f.name.startsWith(`${top}/`))) return files;
  return files.map((f) => ({ ...f, name: f.name.slice(top.length + 1) }));
}

export function manifestOf(files: PackageFile[]): PluginManifest {
  const file = files.find((f) => f.name === MANIFEST_NAME);
  if (!file) {
    throw fail("bad_request", `There is no ${MANIFEST_NAME} at the root of this plugin.`, `Il n’y a pas de ${MANIFEST_NAME} à la racine de ce module.`);
  }
  const manifest = parseManifest(file.bytes);
  for (const [id, server] of Object.entries(manifest.mcpServers ?? {})) {
    for (const text of [server.command, ...(server.args ?? [])]) {
      if (!text.startsWith("${pluginDir}/")) continue;
      const inside = path.posix.normalize(text.slice("${pluginDir}/".length));
      if (inside.startsWith("..") || !files.some((f) => f.name === inside || f.name.startsWith(`${inside}/`))) {
        throw fail("bad_request", `mcpServers.${id}: « ${text} » is not in the plugin.`, `mcpServers.${id} : « ${text} » n’est pas dans le module.`);
      }
    }
  }
  return manifest;
}

export function digestOf(files: PackageFile[]): string {
  const hash = createHash("sha256");
  for (const file of [...files].sort((a, b) => (a.name < b.name ? -1 : 1))) {
    hash.update(JSON.stringify([file.name, file.bytes.length, file.executable && process.platform !== "win32"])).update(file.bytes);
  }
  return hash.digest("hex");
}

/** Written beside its place, then put there in one move. The former version comes back if that fails. */
export function putInPlace(pluginsDir: string, id: string, files: PackageFile[]): void {
  const staging = path.join(pluginsDir, `.new-${id}~${randomUUID()}`);
  const former = path.join(pluginsDir, `.old-${id}~${randomUUID()}`);
  const target = path.join(pluginsDir, id);
  let moved = false;
  try {
    fs.mkdirSync(staging, { recursive: true, mode: 0o700 });
    for (const file of files) {
      const to = path.join(staging, ...file.name.split("/"));
      fs.mkdirSync(path.dirname(to), { recursive: true, mode: 0o700 });
      fs.writeFileSync(to, file.bytes, { flag: "wx", mode: file.executable ? 0o700 : 0o600 });
    }
    if (fs.existsSync(target)) {
      fs.renameSync(target, former);
      moved = true;
    }
    fs.renameSync(staging, target);
  } catch (error) {
    if (moved && !fs.existsSync(target)) fs.renameSync(former, target);
    fs.rmSync(staging, { recursive: true, force: true });
    throw error;
  }
  fs.rmSync(former, { recursive: true, force: true });
}

/** After a stop in the middle of an installation: the former version returns, the rest goes. */
export function tidy(pluginsDir: string): void {
  for (const name of fs.readdirSync(pluginsDir)) {
    const id = /^\.(?:old|new)-(.+)~[0-9a-f-]{36}$/.exec(name)?.[1];
    if (!id || !PLUGIN_ID.test(id)) continue;
    const from = path.join(pluginsDir, name);
    if (name.startsWith(".old-") && !fs.existsSync(path.join(pluginsDir, id))) fs.renameSync(from, path.join(pluginsDir, id));
    else fs.rmSync(from, { recursive: true, force: true });
  }
}
