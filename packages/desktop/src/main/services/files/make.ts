import path from "node:path";
import type { Bilingual, CanvasDoc, DocContent, ExportFormat } from "@cocoon/shared";
import type { HostPort, SettingsPort } from "@cocoon/gateway";
import { newMark, signChanges } from "./docxAuthors.js";
import { viewDocx } from "./docxRead.js";
import { syncDocx, type AssetSource } from "./docxSync.js";
import { BECOMES, MIME } from "./formats.js";
import { writeMail } from "./mail.js";
import { isRefusal, type Office } from "./office.js";
import type { Opener } from "./open.js";
import { printPage } from "./page.js";
import { decode, readText, writeCsv, writeMarkdown, writeText } from "./plain.js";
import { keyFor, keyOf, type Original, type Stash } from "./stash.js";
import { fail, warn } from "./words.js";

/** From the work on the left to the bytes of a file. */
export interface Rendered {
  bytes: Buffer;
  mime: string;
  fileName: string;
  warnings: Bilingual[];
}
export type Make = (doc: CanvasDoc, format: ExportFormat, marked: boolean, locale: "en" | "fr") => Promise<Rendered>;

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
  if (content.kind === "source") return content.pages.flatMap((p) => readText(p.text, `${p.number}`).map((b) => ({ ...b, id: `p${p.number}_${b.id}` })));
  if (content.kind !== "slides") return [];
  return content.slides.flatMap((s) => [
    { id: `${s.id}_t`, type: "heading" as const, level: 2 as const, runs: [{ text: s.title }], author: s.author },
    ...[...s.bullets, ...(s.bulletsRight ?? [])].map((text, i) => ({ id: `${s.id}_${i}`, type: "list_item" as const, ordered: false, indent: 0, runs: [{ text }], author: s.author })),
    ...(s.table ? [{ id: `${s.id}_g`, type: "table" as const, ...s.table, author: s.author }] : []),
    ...(s.chart ? [{ id: `${s.id}_c`, type: "table" as const, headers: ["", ...s.chart.series.map((x) => x.name)], rows: s.chart.labels.map((l, i) => [l, ...s.chart!.series.map((x) => String(x.values[i] ?? ""))]), author: s.author }] : []),
    ...(s.notes ? [{ id: `${s.id}_n`, type: "quote" as const, runs: [{ text: s.notes }], author: s.author }] : []),
  ]);
}

export function createMaker({ stash, office, host, settings, readGranted }: { stash: Stash; office: Office; host: HostPort; settings: SettingsPort; readGranted: Opener["readGranted"] }): Make {
  const asset: AssetSource = (assetId) => {
    const key = keyOf(assetId);
    const bytes = key ? stash.byKey(key, ".docx") : null;
    return bytes ? viewDocx(bytes, key!).assets.find((a) => a.id === assetId) ?? null : null;
  };

  /** The file as it was opened; else the one on the disk, if it is still the same. */
  function originalOf(doc: CanvasDoc, ids: string[], ext: string): Original | null {
    const kept = stash.original(ids, ext);
    if (kept || !doc.sourcePath || path.extname(doc.sourcePath).toLowerCase() !== ext) return kept;
    try {
      const { bytes } = readGranted(doc.sourcePath);
      const key = keyFor(bytes);
      return ids.some((id) => keyOf(id) === key) ? { key, bytes } : null;
    } catch {
      return null;
    }
  }

  async function renderDocx(doc: CanvasDoc, marked: boolean, locale: "en" | "fr"): Promise<Omit<Rendered, "mime" | "fileName">> {
    const blocks = blocksOf(doc.content);
    const source = doc.content.kind === "text" ? originalOf(doc, blocks.map((b) => b.id), ".docx") : null;
    const lost = !source && doc.sourcePath?.toLowerCase().endsWith(".docx") ? [warn.sourceGone] : [];
    if (!source) {
      const blank = await office.newDocx(doc.title);
      const made = syncDocx(blank, keyFor(blank), blocks, asset, true);
      return { bytes: made.bytes, warnings: [...lost, ...made.warnings, ...(marked ? [warn.notMarked] : [])] };
    }
    const made = syncDocx(source.bytes, source.key, blocks, asset);
    if (!marked) return made;
    const mark = newMark();
    const compared = await office.compareDocx(source.bytes, made.bytes, mark);
    const person = settings.get().letterhead.name.trim() || (locale === "fr" ? "Moi" : "Me");
    const original = viewDocx(source.bytes, source.key).units.map((u) => u.block);
    return { bytes: signChanges(compared, mark, original, blocks, person), warnings: made.warnings };
  }

  return async function make(doc: CanvasDoc, format: ExportFormat, marked: boolean, locale: "en" | "fr"): Promise<Rendered> {
    const { content } = doc;
    if (!BECOMES[content.kind].includes(format)) throw fail.cannotBecome(format);
    const done = (bytes: Buffer, warnings: Bilingual[] = []): Rendered => ({ bytes, warnings, mime: MIME[format], fileName: `${safeName(doc.title)}.${format}` });
    try {
      if (format === "docx") {
        const { bytes, warnings } = await renderDocx(doc, marked, locale);
        return done(bytes, warnings);
      }
      if (format === "pdf") {
        if (!host.abilities().pdf) throw fail.noPdf();
        return done(await host.printPdf(printPage(doc, locale, asset)));
      }
      if (content.kind === "sheet" && format === "xlsx") {
        return done(await office.writeSheet(content.sheets, originalOf(doc, content.sheets.map((s) => s.id), ".xlsx"), locale));
      }
      if (content.kind === "sheet") {
        const first = content.sheets[0] ?? { id: "empty", name: "", rows: [], charts: [] };
        const source = originalOf(doc, [first.id], ".csv");
        return done(writeCsv(first, source ? decode(source.bytes).text : undefined), content.sheets.length > 1 ? [warn.csvOneSheet] : []);
      }
      if (content.kind === "slides" && format === "pptx") {
        return done(await office.writeSlides(content.slides, originalOf(doc, content.slides.map((s) => s.id), ".pptx")));
      }
      if (content.kind === "email" && format === "eml") return done(writeMail(content.email, locale));
      const blocks = blocksOf(content);
      return done(Buffer.from(format === "md" ? writeMarkdown(blocks) : writeText(blocks), "utf8"));
    } catch (error) {
      if (isRefusal(error)) throw error;
      throw fail.notWritten();
    }
  }
}
