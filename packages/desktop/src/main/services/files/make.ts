import path from "node:path";
import { pagesNow, signerOf, type Bilingual, type CanvasDoc, type DocContent, type ExportFormat, type FormField } from "@cocoon/shared";
import type { HostPort, Images, Rendered, SettingsPort } from "@cocoon/gateway";
import { newMark, signChanges } from "./docxAuthors.js";
import { viewDocx } from "./docxRead.js";
import { syncDocx } from "./docxSync.js";
import { BECOMES, MIME } from "./formats.js";
import { withoutHidden } from "./hidden.js";
import { writeMail } from "./mail.js";
import { isRefusal, type Office } from "./office.js";
import type { Opener } from "./open.js";
import { printPage } from "./page.js";
import { writeBack } from "./plainBack.js";
import { decode, readText, writeCsv, writeMarkdown, writeText } from "./plain.js";
import { keyFor, keyOf, type Original, type Stash } from "./stash.js";
import { fail } from "./refusals.js";
import { HIDDEN, STAYS, warn } from "./words.js";

/** From the work on the left to the bytes of a file. */
export type Make = (doc: CanvasDoc, format: ExportFormat, marked: boolean, locale: "en" | "fr", images: Images, original?: () => Buffer | null) => Promise<Rendered>;

/** A name that every system accepts, with the accents of the title. */
export function safeName(title: string): string {
  const name = title.normalize("NFC").replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().replace(/^\.+|[. ]+$/g, "");
  const short = [...name].slice(0, 120).join("").trim();
  return !short || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(short) ? `Document ${short}`.trim() : short;
}

/** Work that is not text in blocks, when it is saved as text. */
function blocksOf(content: DocContent): Extract<DocContent, { kind: "text" }>["blocks"] {
  if (content.kind === "text") return content.blocks;
  if (content.kind === "email") return content.email.blocks;
  if (content.kind === "source") return pagesNow(content).flatMap((p) => readText(p.text, `${p.number}`).map((b) => ({ ...b, id: `p${p.number}_${b.id}` })));
  if (content.kind !== "slides") return [];
  return content.slides.flatMap((s) => [
    { id: `${s.id}_t`, type: "heading" as const, level: 2 as const, runs: [{ text: s.title }], author: s.author },
    ...[...s.bullets, ...(s.bulletsRight ?? [])].map((text, i) => ({ id: `${s.id}_${i}`, type: "list_item" as const, ordered: false, indent: 0, runs: [{ text }], author: s.author })),
    ...(s.table ? [{ id: `${s.id}_g`, type: "table" as const, ...s.table, author: s.author }] : []),
    ...(s.chart ? [{ id: `${s.id}_c`, type: "table" as const, headers: ["", ...s.chart.series.map((x) => x.name)], rows: s.chart.labels.map((l, i) => [l, ...s.chart!.series.map((x) => String(x.values[i] ?? ""))]), author: s.author }] : []),
    ...(s.notes ? [{ id: `${s.id}_n`, type: "quote" as const, runs: [{ text: s.notes }], author: s.author }] : []),
  ]);
}

/** What was opened stays in its own file: a PDF or a text made from here does not hold it. */
function leftIn(doc: CanvasDoc, more: Bilingual[] = []): Bilingual[] {
  const parts = [...STAYS.filter(([told]) => doc.warnings.some(({ en }) => en === told.en)).map(([, part]) => part), ...more];
  return parts.length ? [warn.leftOut(parts.map(({ en }) => en).join(", "), parts.map(({ fr }) => fr).join(", "))] : [];
}

export function createMaker({ stash, office, host, settings, readGranted }: { stash: Stash; office: Office; host: HostPort; settings: SettingsPort; readGranted: Opener["readGranted"] }): Make {
  /** The file as it was opened; else the one on the disk, if it is still the same. */
  async function originalOf(doc: CanvasDoc, ids: string[], ext: string): Promise<Original | null> {
    const kept = stash.original(ids, ext);
    if (kept || !doc.sourcePath || path.extname(doc.sourcePath).toLowerCase() !== ext) return kept;
    try {
      const { bytes } = await readGranted(doc.sourcePath);
      const key = keyFor(bytes);
      return ids.some((id) => keyOf(id) === key) ? { key, bytes } : null;
    } catch {
      return null;
    }
  }

  async function renderDocx(doc: CanvasDoc, marked: boolean, locale: "en" | "fr", images: Images): Promise<Omit<Rendered, "mime" | "fileName">> {
    const blocks = blocksOf(doc.content);
    const source = doc.content.kind === "text" ? await originalOf(doc, blocks.map((b) => b.id), ".docx") : null;
    const lost = !source && doc.sourcePath?.toLowerCase().endsWith(".docx") ? [warn.sourceGone] : [];
    if (!source) {
      const blank = await office.newDocx(doc.title);
      const made = syncDocx(blank, keyFor(blank), blocks, images, { fresh: true });
      return { bytes: made.bytes, warnings: [...lost, ...made.warnings, ...(marked ? [warn.notMarked] : [])] };
    }
    const made = syncDocx(source.bytes, source.key, blocks, images, { marked });
    if (!marked) return made;
    const mark = newMark();
    const compared = await office.compareDocx(source.bytes, made.bytes, mark);
    const { name, signature } = settings.get().letterhead;
    const person = signerOf(signature) || name.trim() || (locale === "fr" ? "Moi" : "Me");
    const original = viewDocx(source.bytes, source.key).units.map((u) => u.block);
    return { bytes: signChanges(compared, mark, original, blocks, person), warnings: made.warnings };
  }

  /** The very file that was opened, with what was written in its fields since. */
  async function withFields(original: Buffer, fields: readonly FormField[]): Promise<{ bytes: Buffer; warnings: Bilingual[] }> {
    const written = fields.filter((field) => field.was !== undefined);
    return written.length ? office.fillPdf(original, Object.fromEntries(written.map(({ id, value }) => [id, value]))) : { bytes: original, warnings: [] };
  }

  /** A PDF is made to be given: without the notes of the speaker, nor the slides and sheets that its file hides. */
  async function forOthers(doc: CanvasDoc): Promise<{ shown: CanvasDoc; left: Bilingual[] }> {
    const { content } = doc;
    if (content.kind !== "slides" && content.kind !== "sheet") return { shown: doc, left: [] };
    const [ids, ext] = content.kind === "slides" ? [content.slides.map((s) => s.id), ".pptx"] : [content.sheets.map((s) => s.id), ".xlsx"];
    const seen = withoutHidden(content, await originalOf(doc, ids, ext));
    const spoken = seen.content.kind === "slides" && seen.content.slides.some(({ notes }) => notes.trim());
    return { shown: { ...doc, content: seen.content }, left: [...(seen.left ? [HIDDEN[content.kind]] : []), ...(spoken ? [HIDDEN.notes] : [])] };
  }

  return async function make(doc: CanvasDoc, format: ExportFormat, marked: boolean, locale: "en" | "fr", images: Images, original?: () => Buffer | null): Promise<Rendered> {
    const { content } = doc;
    if (!BECOMES[content.kind].includes(format)) throw fail.cannotBecome(format);
    const done = (bytes: Buffer, warnings: Bilingual[] = []): Rendered => ({ bytes, warnings, mime: MIME[format], fileName: `${safeName(doc.title)}.${format}` });
    try {
      if (format === "docx") {
        const { bytes, warnings } = await renderDocx(doc, marked, locale, images);
        return done(bytes, warnings);
      }
      if (format === "pdf") {
        const same = content.kind === "source" && content.mime === MIME.pdf && original?.();
        if (same) {
          const { bytes, warnings } = await withFields(same, content.fields ?? []);
          return done(bytes, warnings);
        }
        if (!host.abilities().pdf) throw fail.noPdf();
        const { shown, left } = await forOthers(doc);
        return done(await host.printPdf(printPage(shown, locale, images)), leftIn(doc, left));
      }
      if (content.kind === "sheet" && format === "xlsx") {
        const { bytes, warnings } = await office.writeSheet(content.sheets, await originalOf(doc, content.sheets.map((s) => s.id), ".xlsx"), locale);
        return done(bytes, warnings);
      }
      if (content.kind === "sheet") {
        const first = content.sheets[0] ?? { id: "empty", name: "", rows: [], charts: [] };
        const source = await originalOf(doc, [first.id], ".csv");
        return done(writeCsv(first, source ? decode(source.bytes).text : undefined), content.sheets.length > 1 ? [warn.csvOneSheet] : []);
      }
      if (content.kind === "slides" && format === "pptx") {
        const { bytes, warnings } = await office.writeSlides(content.slides, await originalOf(doc, content.slides.map((s) => s.id), ".pptx"));
        return done(bytes, warnings);
      }
      if (content.kind === "email" && format === "eml") return done(writeMail(content.email, locale, images));
      const blocks = blocksOf(content);
      const source = content.kind === "text" && (format === "md" || format === "txt") ? await originalOf(doc, blocks.map((b) => b.id), `.${format}`) : null;
      const back = source && writeBack(blocks, source, format as "md" | "txt");
      const lost = [...(blocks.some((b) => b.type === "image") ? [warn.imageLost] : []), ...(back?.lost ? [warn.linkLost] : []), ...leftIn(doc)];
      return done(back?.bytes ?? Buffer.from(format === "md" ? writeMarkdown(blocks) : writeText(blocks), "utf8"), lost);
    } catch (error) {
      if (isRefusal(error)) throw error;
      throw fail.notWritten(error);
    }
  }
}
