import fs from "node:fs/promises";
import path from "node:path";
import type { GrantsPort, OpenedFile } from "@cocoon/gateway";
import { checkArchive } from "./docxParts.js";
import { MAX_BYTES, OPENS, SOURCES, TooLarge } from "./formats.js";
import { isRefusal, type Office } from "./office.js";
import { readApart } from "./readApart.js";
import { createReadings } from "./readings.js";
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

/** The files whose next save starts from the original. */
const ORIGINALS = new Set([".docx", ".xlsx", ".pptx", ".csv", ".md", ".txt"]);
/** In memory, a heavy sheet weighs more than the second it saves. Of a PDF, only the words are kept. */
const MOST_KEPT = 2 * 1024 * 1024;

export function createOpener({ grants, stash, office }: { grants: GrantsPort; stash: Stash; office: Office }): Opener {
  const readings = createReadings();

  async function read(name: string, ext: string, bytes: Buffer): Promise<Read> {
    const key = keyFor(bytes);
    if (SOURCES[ext]) {
      const { pages, fields, warnings } = await office.openSource(bytes, ext);
      return { content: { kind: "source", mime: SOURCES[ext], pages, ...(fields.length ? { fields } : {}) }, warnings };
    }
    if (ext !== ".xlsx" && ext !== ".pptx") return readApart(name, bytes, key);
    checkArchive(bytes);
    if (ext === ".xlsx") {
      const { sheets, warnings } = await office.openSheet(bytes, key);
      return { content: { kind: "sheet", sheets }, warnings };
    }
    const { slides, warnings } = await office.openSlides(bytes, key);
    return { content: { kind: "slides", slides }, warnings };
  }

  async function parse(name: string, bytes: Buffer, keep: boolean): Promise<Read> {
    const ext = path.extname(name).toLowerCase();
    if (!OPENS.has(ext)) throw fail.unknownType(name);
    if (bytes.length > MAX_BYTES) throw fail.tooLarge(name);
    if (!bytes.length) throw fail.empty(name);
    try {
      const heavy = !SOURCES[ext] && bytes.length > MOST_KEPT;
      const { content, ...rest } = await (heavy ? read(name, ext, bytes) : readings(`${sha256(bytes)} ${name}`, () => read(name, ext, bytes)));
      // A document is made of a copy: what is kept does not change with it.
      const opened = { ...rest, content: heavy ? content : structuredClone(content) };
      // Last, with nothing to wait for after it: a tidy-up cannot come before the document exists.
      if (keep && ORIGINALS.has(ext)) stash.keep(bytes, ext);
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
