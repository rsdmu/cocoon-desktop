import fs from "node:fs/promises";
import path from "node:path";
import type { GrantsPort, OpenedFile } from "@cocoon/gateway";
import { checkArchive } from "./docxParts.js";
import { MAX_BYTES, OPENS, SOURCES, TooLarge } from "./formats.js";
import { isRefusal, type Office } from "./office.js";
import { readApart } from "./readApart.js";
import type { Read } from "./readers.js";
import { fail } from "./refusals.js";
import { keyFor, sha256, type Stash } from "./stash.js";

/** From the bytes of a file to the work on the left. */
export interface Opener {
  /** `keep`: a document will be made of it, so the original is kept for its next save. */
  parse(name: string, bytes: Buffer, keep: boolean): Promise<Read>;
  readGranted(file: string): Promise<{ real: string; bytes: Buffer }>;
  open(file: string, keep: boolean): Promise<OpenedFile>;
}

/** An Office file with a password sits in an older kind of container; the PDF reader says so itself. */
const CONTAINER = Buffer.from("d0cf11e0a1b11ae1", "hex");
const isLocked = (bytes: Buffer, error: unknown): boolean =>
  (bytes.subarray(0, CONTAINER.length).equals(CONTAINER) && bytes.includes(Buffer.from("EncryptedPackage", "utf16le"))) ||
  (error instanceof Error && error.message.includes("is protected by a password"));

export function createOpener({ grants, stash, office }: { grants: GrantsPort; stash: Stash; office: Office }): Opener {
  async function parse(name: string, bytes: Buffer, keep: boolean): Promise<Read> {
    const ext = path.extname(name).toLowerCase();
    if (!OPENS.has(ext)) throw fail.unknownType(name);
    if (bytes.length > MAX_BYTES) throw fail.tooLarge(name);
    if (!bytes.length) throw fail.empty(name);
    const key = keyFor(bytes);
    try {
      if (ext === ".xlsx" || ext === ".pptx") {
        checkArchive(bytes);
        const opened = ext === ".xlsx" ? await office.openSheet(bytes, key).then((o) => ({ content: { kind: "sheet" as const, sheets: o.sheets }, warnings: o.warnings }))
          : await office.openSlides(bytes, key).then((o) => ({ content: { kind: "slides" as const, slides: o.slides }, warnings: o.warnings }));
        if (keep) stash.keep(bytes, ext);
        return opened;
      }
      if (SOURCES[ext]) {
        const { pages, fields, warnings } = await office.openSource(bytes, ext);
        return { content: { kind: "source", mime: SOURCES[ext], pages, ...(fields.length ? { fields } : {}) }, warnings };
      }
      const opened = await readApart(name, bytes, key);
      // Last, with nothing to wait for after it: a tidy-up cannot come before the document exists.
      if (keep && (ext === ".docx" || ext === ".csv")) stash.keep(bytes, ext);
      return opened;
    } catch (error) {
      if (isRefusal(error)) throw error;
      if (error instanceof TooLarge) throw fail.tooLarge(name);
      throw isLocked(bytes, error) ? fail.locked(name) : fail.damaged(name, error);
    }
  }

  /** Beside the app: a slow network or an online folder can take its time. */
  async function readGranted(file: string): Promise<{ real: string; bytes: Buffer }> {
    const real = grants.assert(file, "read");
    const name = path.basename(real);
    if (!OPENS.has(path.extname(name).toLowerCase())) throw fail.unknownType(name);
    try {
      const stat = await fs.stat(real);
      if (!stat.isFile()) throw fail.missing(name);
      if (stat.size > MAX_BYTES) throw fail.tooLarge(name);
      return { real, bytes: await fs.readFile(real) };
    } catch (error) {
      throw isRefusal(error) ? error : fail.unread(name, error);
    }
  }

  async function open(file: string, keep: boolean): Promise<OpenedFile> {
    const { real, bytes } = await readGranted(file);
    const name = path.basename(real);
    return { title: path.basename(name, path.extname(name)), ...(await parse(name, bytes, keep)), sourcePath: real, sourceSha256: sha256(bytes) };
  }

  return { parse, readGranted, open };
}
