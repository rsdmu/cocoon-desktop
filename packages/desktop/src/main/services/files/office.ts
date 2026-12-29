import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Bilingual, Cell, FormField, Sheet, SheetChart, Slide, SourcePage } from "@cocoon/shared";
import type { AdapterBridge } from "../../adapterBridge.js";
import { asField, GatewayError, type ReadField } from "@cocoon/gateway";
import type { Original, Stash } from "./stash.js";
import { TooLarge } from "./formats.js";
import { fail } from "./refusals.js";
import { FORM_NOTES, SHEET_LOSSES, SHEET_NOTES, SLIDE_NOTES, warn } from "./words.js";

/** Excel, PowerPoint, PDF and pictures go through the Python adapters, on private copies only. */
interface RawSheet {
  name: string;
  rows: Array<Array<Cell | null>>;
  widths: Array<number | null>;
  charts: Array<Omit<SheetChart, "id"> | null>;
}
type RawSlide = Omit<Slide, "id" | "author">;
interface RawForm {
  fields: ReadField[];
  /** There is a form, and why nobody can fill it in here. */
  why: string | null;
}

export interface Office {
  run<T>(command: string, payload: Record<string, unknown>): Promise<T>;
  openSheet(bytes: Buffer, key: string): Promise<{ sheets: Sheet[]; warnings: Bilingual[] }>;
  openSlides(bytes: Buffer, key: string): Promise<{ slides: Slide[]; warnings: Bilingual[] }>;
  openSource(bytes: Buffer, ext: string): Promise<{ pages: SourcePage[]; fields: FormField[]; warnings: Bilingual[] }>;
  writeSheet(sheets: Sheet[], source: Original | null, locale: "en" | "fr"): Promise<{ bytes: Buffer; warnings: Bilingual[] }>;
  writeSlides(slides: Slide[], source: Original | null): Promise<{ bytes: Buffer; warnings: Bilingual[] }>;
  /** The places to write in on a form that is only printed. */
  readBlanks(bytes: Buffer): Promise<FormField[]>;
  /** The form as it was, with these fields filled. */
  fillPdf(original: Buffer, values: Record<string, string>): Promise<{ bytes: Buffer; warnings: Bilingual[] }>;
  newDocx(title: string): Promise<Buffer>;
  /** `author` signs each change of the comparison. */
  compareDocx(original: Buffer, revised: Buffer, author: string): Promise<Buffer>;
}

/** Widths are pixels on the screen and characters in Excel. */
const toPixels = (width: number | null): number => (width ? Math.round(width * 7 + 5) : 0);
const toCharacters = (pixels: number): number => Math.max(1, Math.round(((pixels - 5) / 7) * 100) / 100);
/** The place in the original file: `s<key>_3` → 3. */
const indexIn = (source: { key: string } | null, id: string): number | null => {
  const place = source && id.startsWith(`s${source.key}_`) ? id.slice(source.key.length + 2) : "";
  return /^\d+$/.test(place) ? Number(place) : null;
};
/** A slide made from one of the file: `s<key>_3_c_…` → 3. */
const slideSource = (source: { key: string } | null, id: string): { sourceIndex: number | null; copied: boolean } => {
  const from = id.replace(/_c_[a-z0-9]+$/, "");
  return { sourceIndex: indexIn(source, from), copied: from !== id };
};
/** In clear only inside the folder of one act, which is deleted when the act ends. */
function placed(folder: string, source: Original | null, ext: string): string | undefined {
  if (!source) return undefined;
  const file = path.join(folder, `original${ext}`);
  fs.writeFileSync(file, source.bytes, { mode: 0o600 });
  return file;
}
const MAX_SCANNED = 60;

class AdapterError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

export function createOffice(bridge: AdapterBridge, stash: Stash): Office {
  let granted: Promise<void> | null = null;

  const python = async <T>(command: string, payload: Record<string, unknown>): Promise<T> => {
    const id = `files-${crypto.randomUUID()}`;
    const out = await bridge.runPythonAdapter(id, command, payload);
    if (out.cancelled) throw new TooLarge();
    const json = out.json as { ok?: boolean; result?: T; error?: { code?: string; message?: string } } | undefined;
    if (!out.ok || !json?.result) throw new AdapterError(json?.error?.code ?? "AdapterFailed", json?.error?.message ?? (out.stderr || "The adapter did not answer."));
    return json.result;
  };
  /** The adapters refuse any place that was not granted: they get this private folder, once. */
  const run = async <T>(command: string, payload: Record<string, unknown>): Promise<T> => {
    granted ??= python("policy_grant", { path: stash.root, kind: "directory", readOnly: false }).then(() => undefined);
    await granted.catch((error: unknown) => {
      granted = null;
      throw error;
    });
    return python<T>(command, payload);
  };
  const word = async (folder: string, action: string, payload: Record<string, unknown>): Promise<void> => {
    const out = await bridge.runDocxCli(`files-${crypto.randomUUID()}`, action, [], { ...payload, approvedRoots: [folder] });
    if (!out.ok) throw new AdapterError("WordFailed", out.stderr || "The Word adapter did not answer.");
  };
  const reading = <T>(bytes: Buffer, ext: string, work: (file: string) => Promise<T>): Promise<T> =>
    stash.withFolder(async (folder) => {
      const file = path.join(folder, `source${ext}`);
      fs.writeFileSync(file, bytes, { mode: 0o600 });
      return work(file);
    });
  const writing = (ext: string, work: (file: string, folder: string) => Promise<unknown>): Promise<Buffer> =>
    stash.withFolder(async (folder) => {
      const file = path.join(folder, `result${ext}`);
      await work(file, folder);
      return fs.readFileSync(file);
    });
  const wordsFor = (notes: string[], table: Record<string, Bilingual>): Bilingual[] => notes.map((n) => table[n]).filter((n): n is Bilingual => Boolean(n));

  return {
    run,

    async openSheet(bytes, key) {
      const raw = await reading(bytes, ".xlsx", (file) => run<{ sheets: RawSheet[]; notes: string[] }>("excel_read_model", { path: file }));
      const sheets = raw.sheets.map((s, i): Sheet => ({
        id: `s${key}_${i}`,
        name: s.name,
        rows: s.rows.map((row) => row.map((cell) => cell ?? { value: null })),
        ...(s.widths.some((w) => w) ? { columnWidths: s.widths.map(toPixels) } : {}),
        charts: s.charts.flatMap((c, k) => (c ? [{ id: `s${key}_${i}_c${k}`, ...c }] : [])),
      }));
      return { sheets, warnings: wordsFor(raw.notes, SHEET_NOTES) };
    },

    async openSlides(bytes, key) {
      const raw = await reading(bytes, ".pptx", (file) => run<{ slides: RawSlide[]; notes: string[] }>("pptx_read_model", { path: file }));
      return {
        slides: raw.slides.map((s, i): Slide => ({ ...s, id: `s${key}_${i}`, author: "source" })),
        warnings: wordsFor(raw.notes, SLIDE_NOTES),
      };
    },

    openSource: (bytes, ext) =>
      reading(bytes, ext, async (file) => {
        const pages: SourcePage[] = [];
        const warnings = new Set<Bilingual>();
        let form: RawForm | undefined;
        interface Read { form?: RawForm; pages: Array<{ pageNumber: number; method: string; text: string }>; pageCount: number; truncated: boolean; unsupportedWarnings: string[] }
        for (let start = 1, scanned = 0; ; ) {
          const read: Read = await run("docs_extract_and_ocr", { path: file, lang: "eng+fra", maxOcrPages: 10, startPage: start, form: start === 1 && ext === ".pdf" });
          form ??= read.form;
          for (const p of read.pages) pages.push({ number: p.pageNumber, text: p.text, ocr: p.method === "ocr" });
          scanned += 10;
          const next = (pages.at(-1)?.number ?? 0) + 1;
          if (!read.truncated) {
            if (pages.length < read.pageCount) warnings.add(warn.pagesMissing);
            break;
          }
          if (scanned >= MAX_SCANNED || next <= start) {
            warnings.add(warn.pagesMissing);
            break;
          }
          start = next;
        }
        if (pages.some((p) => p.ocr && p.text.trim())) warnings.add(warn.ocr);
        if (!pages.some((p) => p.text.trim())) warnings.add(warn.noText);
        if (form?.why) warnings.add(FORM_NOTES[form.why] ?? FORM_NOTES.unread!);
        const fields = (form?.fields ?? []).map(asField);
        return { pages, fields, warnings: [...warnings] };
      }),

    readBlanks: (bytes) => reading(bytes, ".pdf", async (file) => (await run<{ fields: ReadField[] }>("pdf_blanks_read", { path: file })).fields.map(asField)),

    async writeSheet(sheets, source, locale) {
      const spec = {
        locale,
        sheets: sheets.map((s) => ({ name: s.name, sourceIndex: indexIn(source, s.id), rows: s.rows, widths: (s.columnWidths ?? []).map((w) => (w ? toCharacters(w) : null)), charts: s.charts.map(({ id: _id, ...c }) => c) })),
      };
      let notes: string[] = [];
      const bytes = await writing(".xlsx", async (file, folder) => {
        ({ notes } = await run<{ notes: string[] }>("excel_write_model", { path: file, spec: { ...spec, sourcePath: placed(folder, source, ".xlsx") } }));
      }).catch((error: unknown) => {
        if (error instanceof AdapterError && error.code === "UnsafeExcelFormulaError") throw fail.badFormula(/^(.+)!([A-Z]+\d+): /.exec(error.message)?.slice(1));
        throw error;
      });
      return { bytes, warnings: wordsFor(notes, SHEET_LOSSES) };
    },

    async writeSlides(slides, source) {
      let notes: string[] = [];
      const bytes = await writing(".pptx", async (file, folder) => {
        const spec = { sourcePath: placed(folder, source, ".pptx"), slides: slides.map((s) => ({ ...s, ...slideSource(source, s.id) })) };
        ({ notes } = await run<{ notes: string[] }>("pptx_write_model", { path: file, spec }));
      });
      return { bytes, warnings: notes.includes("comments") ? [warn.slideComments] : [] };
    },

    async fillPdf(original, values) {
      let undrawn: string[] = [];
      const bytes = await writing(".pdf", async (file, folder) => {
        ({ undrawn } = await run<{ undrawn: string[] }>("pdf_form_write", { path: file, source: placed(folder, { key: "", bytes: original }, ".pdf"), values }));
      }).catch((error: unknown) => {
        if (error instanceof AdapterError && error.code === "PdfFormError") throw fail.notFilled(/« (.*?) »/.exec(error.message)?.[1]);
        throw error;
      });
      return { bytes, warnings: undrawn.length ? [warn.undrawn(undrawn.slice(0, 5).join(", "))] : [] };
    },

    newDocx: (title) => writing(".docx", (file, folder) => word(folder, "word_create", { targetPath: file, spec: { title, blocks: [] } })),

    compareDocx: (original, revised, author) =>
      writing(".docx", async (file, folder) => {
        const [before, after] = [path.join(folder, "before.docx"), path.join(folder, "after.docx")];
        fs.writeFileSync(before, original);
        fs.writeFileSync(after, revised);
        await word(folder, "word_compare", { originalPath: before, revisedPath: after, outputPath: file, options: { author } });
      }),
  };
}

export const isRefusal = (error: unknown): error is GatewayError => error instanceof GatewayError;
