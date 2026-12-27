import fs from "node:fs";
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
  readGranted(file: string): { real: string; bytes: Buffer };
  open(file: string, keep: boolean): Promise<OpenedFile>;
}

export function createOpener({ grants, stash, office }: { grants: GrantsPort; stash: Stash; office: Office }): Opener {
  async function parse(name: string, bytes: Buffer, keep: boolean): Promise<Read> {
    const ext = path.extname(name).toLowerCase();
    if (!OPENS.has(ext)) throw fail.unknownType(name);
    if (bytes.length > MAX_BYTES) throw fail.tooLarge(name);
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
      throw error instanceof TooLarge ? fail.tooLarge(name) : fail.damaged(name);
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
