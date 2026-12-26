import fs from "node:fs";
import path from "node:path";
import type { GrantsPort, OpenedFile } from "@cocoon/gateway";
import { checkArchive } from "./docxParts.js";
import { openDocx } from "./docxRead.js";
import { MAX_BYTES, OPENS, SOURCES } from "./formats.js";
import { openMail } from "./mail.js";
import { isRefusal, type Office } from "./office.js";
import { decode, readCsv, readMarkdown, readText } from "./plain.js";
import { keyFor, sha256, type Stash } from "./stash.js";
import { fail, warn } from "./words.js";

/** From the bytes of a file to the work on the left. */
export interface Opener {
  /** `keep`: a document will be made of it, so the original is kept for its next save. */
  parse(name: string, bytes: Buffer, keep: boolean): Promise<Pick<OpenedFile, "content" | "warnings" | "assets" | "halves">>;
  readGranted(file: string): { real: string; bytes: Buffer };
  open(file: string, keep: boolean): Promise<OpenedFile>;
}

export function createOpener({ grants, stash, office }: { grants: GrantsPort; stash: Stash; office: Office }): Opener {
  async function parse(name: string, bytes: Buffer, keep: boolean): Promise<Pick<OpenedFile, "content" | "warnings" | "assets" | "halves">> {
    const ext = path.extname(name).toLowerCase();
    if (!OPENS.has(ext)) throw fail.unknownType(name);
    if (bytes.length > MAX_BYTES) throw fail.tooLarge(name);
    const key = keyFor(bytes);
    try {
      if (ext === ".docx" || ext === ".xlsx" || ext === ".pptx") {
        checkArchive(bytes);
        const opened = ext === ".docx" ? openDocx(bytes, key)
          : ext === ".xlsx" ? await office.openSheet(bytes, key).then((o) => ({ content: { kind: "sheet" as const, sheets: o.sheets }, warnings: o.warnings }))
          : await office.openSlides(bytes, key).then((o) => ({ content: { kind: "slides" as const, slides: o.slides }, warnings: o.warnings }));
        // Last, with nothing to wait for after it: a tidy-up cannot come before the document exists.
        if (keep) stash.keep(bytes, ext);
        return opened;
      }
      if (SOURCES[ext]) {
        const { pages, fields, warnings } = await office.openSource(bytes, ext);
        return { content: { kind: "source", mime: SOURCES[ext], pages, ...(fields.length ? { fields } : {}) }, warnings };
      }
      if (ext === ".eml") {
        const { email, warnings } = openMail(bytes, key);
        return { content: { kind: "email", email }, warnings };
      }
      const { text, guessed } = decode(bytes);
      const warnings = guessed ? [warn.encoding] : [];
      if (ext === ".csv") {
        const sheet = readCsv(text, path.basename(name, path.extname(name)).slice(0, 31), key);
        if (keep) stash.keep(bytes, ext);
        return { content: { kind: "sheet", sheets: [sheet] }, warnings };
      }
      return { content: { kind: "text", blocks: ext === ".txt" ? readText(text, key) : readMarkdown(text, key) }, warnings };
    } catch (error) {
      if (isRefusal(error)) throw error;
      throw fail.damaged(name);
    }
  }

  function readGranted(file: string): { real: string; bytes: Buffer } {
    const real = grants.assert(file, "read");
    const name = path.basename(real);
    if (!OPENS.has(path.extname(name).toLowerCase())) throw fail.unknownType(name);
    const stat = fs.statSync(real, { throwIfNoEntry: false });
    if (!stat?.isFile()) throw fail.missing(name);
    if (stat.size > MAX_BYTES) throw fail.tooLarge(name);
    return { real, bytes: fs.readFileSync(real) };
  }

  async function open(file: string, keep: boolean): Promise<OpenedFile> {
    const { real, bytes } = readGranted(file);
    const name = path.basename(real);
    return { title: path.basename(name, path.extname(name)), ...(await parse(name, bytes, keep)), sourcePath: real, sourceSha256: sha256(bytes) };
  }

  return { parse, readGranted, open };
}
