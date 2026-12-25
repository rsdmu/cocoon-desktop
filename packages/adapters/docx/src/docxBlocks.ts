import * as fsp from "node:fs/promises";
import type { BlockSpec, BorderSpec, DocumentSpec, InlineSpec, NumberingSpec, StyleSpec } from "@usejunior/docx-core";
import type { PathGuard } from "./safeWriter.js";

const EMU_PER_INCH = 914400;
const EMU_PER_PX = 9525;
const MAX_IMG_WIDTH_EMU = Math.round(5.5 * EMU_PER_INCH);

export interface DocxTextRunInput {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: "single" | "double" | "none";
  colorHex?: string;
  sizePt?: number;
  font?: string;
}

export interface DocxListItemInput { text?: string; runs?: DocxTextRunInput[]; level?: number; }

export type DocxBlockInput =
  | { kind: "heading"; level: 1 | 2 | 3; text: string; styleId?: string }
  | { kind: "paragraph"; text?: string; runs?: DocxTextRunInput[]; alignment?: "left" | "center" | "right" | "justify"; styleId?: string }
  | { kind: "list"; style: "bullet" | "numbered"; items: Array<string | DocxListItemInput> }
  | { kind: "table"; headers: string[]; rows: string[][]; columnWidthsTwips?: number[] }
  | { kind: "image"; imagePath?: string; imageBase64?: string; mimeType?: "image/png" | "image/jpeg"; altText?: string; caption?: string; widthInches?: number; heightInches?: number };

export interface CreateDocxSpec {
  title?: string;
  author?: string;
  subject?: string;
  templatePath?: string;
  templateVariables?: Record<string, string>;
  preserveTemplateBody?: boolean;
  blocks: DocxBlockInput[];
}

export interface PendingImageEmbed {
  placeholderToken: string;
  bytes: Buffer;
  ext: "png" | "jpeg";
  mimeType: "image/png" | "image/jpeg";
  altText: string;
  cxEmu: number;
  cyEmu: number;
}

function detectImageTypeAndSize(bytes: Buffer, hintMime?: "image/png" | "image/jpeg") {
  if (bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { ext: "png" as const, mimeType: "image/png" as const, widthPx: bytes.readUInt32BE(16) || 400, heightPx: bytes.readUInt32BE(20) || 300 };
  }
  if ((bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) || hintMime === "image/jpeg") {
    let offset = 2, widthPx = 400, heightPx = 300;
    while (offset + 8 < bytes.length) {
      if (bytes[offset] !== 0xff) { offset += 1; continue; }
      const marker = bytes[offset + 1];
      if (marker === 0xd9 || marker === 0xda) break;
      const segLen = bytes.readUInt16BE(offset + 2);
      const isSof = (marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf);
      if (isSof && offset + 8 < bytes.length) { heightPx = bytes.readUInt16BE(offset + 5) || 300; widthPx = bytes.readUInt16BE(offset + 7) || 400; break; }
      if (segLen < 2) break;
      offset += 2 + segLen;
    }
    return { ext: "jpeg" as const, mimeType: "image/jpeg" as const, widthPx, heightPx };
  }
  if (hintMime === "image/png") return { ext: "png" as const, mimeType: "image/png" as const, widthPx: 400, heightPx: 300 };
  throw new Error("Unsupported image format: only PNG and JPEG images can be embedded into DOCX.");
}

function buildDefaultStyles(extraStyleIds: string[]): StyleSpec[] {
  const heading = (lvl: number, sizePt: number, colorHex: string, before: number, after: number): StyleSpec => ({
    styleId: `Heading${lvl}`, name: `heading ${lvl}`, type: "paragraph", basedOn: "Normal", next: "Normal",
    paragraph: { spacing: { beforeTwips: before, afterTwips: after }, keepNext: true },
    run: { bold: true, sizePt, colorHex },
  });
  const base: StyleSpec[] = [
    heading(1, 18, "1B365D", 280, 120),
    heading(2, 14, "2C5282", 220, 100),
    heading(3, 12, "3B6E8C", 180, 80),
    {
      styleId: "Caption", name: "Caption", type: "paragraph", basedOn: "Normal",
      paragraph: { spacing: { beforeTwips: 60, afterTwips: 140 }, alignment: "center" },
      run: { italic: true, sizePt: 9.5, colorHex: "4A5568" },
    },
  ];
  const declared = new Set(["Normal", ...base.map((s) => s.styleId)]);
  for (const sid of extraStyleIds) {
    if (!declared.has(sid)) { declared.add(sid); base.push({ styleId: sid, name: sid, type: "paragraph", basedOn: "Normal" }); }
  }
  return base;
}

function toInlineRuns(text?: string, runs?: DocxTextRunInput[]): InlineSpec[] {
  if (!runs || runs.length === 0) return [{ kind: "text", text: text ?? "" }];
  return runs.map((r) => ({
    kind: "text" as const, text: r.text,
    ...(r.bold !== undefined ? { bold: r.bold } : {}),
    ...(r.italic !== undefined ? { italic: r.italic } : {}),
    ...(r.underline !== undefined ? { underline: r.underline } : {}),
    ...(r.colorHex ? { colorHex: r.colorHex.replace(/^#/, "") } : {}),
    ...(r.sizePt !== undefined ? { sizePt: r.sizePt } : {}),
    ...(r.font ? { font: r.font } : {}),
  }));
}

function buildTableBlock(headers: string[], rows: string[][], widths?: number[]): BlockSpec {
  const colCount = Math.max(1, headers.length, ...rows.map((r) => r.length));
  const columnWidthsTwips = widths?.length === colCount ? widths : Array(colCount).fill(Math.floor(9360 / colCount));
  const outer: BorderSpec = { style: "single", sizeEighthPt: 6, colorHex: "94A3B8" };
  const inner: BorderSpec = { style: "single", sizeEighthPt: 4, colorHex: "CBD5E1" };
  const marginsTwips = { top: 80, bottom: 80, left: 120, right: 120 };
  return {
    kind: "table", layout: "fixed", columnWidthsTwips,
    borders: { top: outer, bottom: outer, left: inner, right: inner, insideH: inner, insideV: inner },
    rows: [
      {
        header: true,
        cells: Array.from({ length: colCount }, (_, c) => ({
          shadingHex: "1B365D", marginsTwips,
          blocks: [{ kind: "paragraph" as const, runs: [{ kind: "text" as const, text: headers[c] ?? "", bold: true, colorHex: "FFFFFF" }] }],
        })),
      },
      ...rows.map((row, idx) => ({
        cells: Array.from({ length: colCount }, (_, c) => ({
          ...(idx % 2 === 1 ? { shadingHex: "F8FAFC" } : {}), marginsTwips,
          blocks: [{ kind: "paragraph" as const, runs: [{ kind: "text" as const, text: row[c] ?? "" }] }],
        })),
      })),
    ],
  };
}

function buildNumberingSpecs(hasBullet: boolean, numberedListCount: number): NumberingSpec[] {
  const numbering: NumberingSpec[] = [];
  if (hasBullet) {
    numbering.push({
      numId: "cocoon-bullet",
      levels: [0, 1, 2].map((ilvl) => ({
        ilvl, numFmt: "bullet", lvlText: ilvl === 0 ? "•" : ilvl === 1 ? "◦" : "▪",
        indentTwips: { left: 720 * (ilvl + 1), hanging: 360 },
      })),
    });
  }
  if (numberedListCount > 0) {
    const instances = Array.from({ length: Math.max(0, numberedListCount - 1) }, (_, idx) => ({
      numId: `cocoon-numbered-${idx + 2}`, levelOverrides: [{ ilvl: 0, startOverride: 1 }],
    }));
    numbering.push({
      numId: "cocoon-numbered",
      levels: [0, 1, 2].map((ilvl) => ({
        ilvl, start: 1, numFmt: ilvl === 0 ? "decimal" : ilvl === 1 ? "lowerLetter" : "lowerRoman",
        lvlText: `%${ilvl + 1}.`, indentTwips: { left: 720 * (ilvl + 1), hanging: 360 },
      })),
      ...(instances.length > 0 ? { instances } : {}),
    });
  }
  return numbering;
}

export async function compileBlocksToDocSpec(spec: CreateDocxSpec, guard: PathGuard, extraStyleIds: string[] = []) {
  const blocks: BlockSpec[] = [];
  const pendingImages: PendingImageEmbed[] = [];
  let hasBullet = false;
  let numberedCount = 0;

  for (const item of spec.blocks) {
    if (item.kind === "heading") {
      blocks.push({ kind: "paragraph", styleId: item.styleId ?? `Heading${item.level}`, runs: [{ kind: "text", text: item.text }] });
    } else if (item.kind === "paragraph") {
      blocks.push({
        kind: "paragraph", ...(item.styleId ? { styleId: item.styleId } : {}), ...(item.alignment ? { alignment: item.alignment } : {}),
        spacing: { afterTwips: 120 }, runs: toInlineRuns(item.text, item.runs),
      });
    } else if (item.kind === "list") {
      const numId = item.style === "bullet"
        ? ((hasBullet = true), "cocoon-bullet")
        : ((numberedCount += 1), numberedCount === 1 ? "cocoon-numbered" : `cocoon-numbered-${numberedCount}`);
      for (const entry of item.items) {
        const obj: DocxListItemInput = typeof entry === "string" ? { text: entry } : entry;
        blocks.push({ kind: "paragraph", list: { numId, ilvl: Math.max(0, Math.min(2, obj.level ?? 0)) }, spacing: { afterTwips: 60 }, runs: toInlineRuns(obj.text, obj.runs) });
      }
    } else if (item.kind === "table") {
      blocks.push(buildTableBlock(item.headers, item.rows, item.columnWidthsTwips));
    } else if (item.kind === "image") {
      const imgBytes = item.imagePath ? await fsp.readFile(guard.assertReadable(item.imagePath)) : item.imageBase64 ? Buffer.from(item.imageBase64, "base64") : null;
      if (!imgBytes) throw new Error("Image block requires either 'imagePath' or 'imageBase64'.");
      const info = detectImageTypeAndSize(imgBytes, item.mimeType);
      let cxEmu = Math.round(item.widthInches ? item.widthInches * EMU_PER_INCH : info.widthPx * EMU_PER_PX);
      let cyEmu = Math.round(item.heightInches ? item.heightInches * EMU_PER_INCH : info.heightPx * EMU_PER_PX);
      if (!item.widthInches && cxEmu > MAX_IMG_WIDTH_EMU) { const s = MAX_IMG_WIDTH_EMU / cxEmu; cxEmu = MAX_IMG_WIDTH_EMU; cyEmu = Math.round(cyEmu * s); }
      const placeholderToken = `__COCOON_IMG_${pendingImages.length + 1}__`;
      pendingImages.push({ placeholderToken, bytes: imgBytes, ext: info.ext, mimeType: info.mimeType, altText: item.altText ?? `Image ${pendingImages.length + 1}`, cxEmu: Math.max(91440, cxEmu), cyEmu: Math.max(91440, cyEmu) });
      blocks.push({ kind: "paragraph", alignment: "center", runs: [{ kind: "text", text: placeholderToken }] });
      if (item.caption) blocks.push({ kind: "paragraph", styleId: "Caption", runs: [{ kind: "text", text: item.caption }] });
    }
  }
  if (blocks.length === 0) blocks.push({ kind: "paragraph", runs: [{ kind: "text", text: "" }] });

  const numbering = buildNumberingSpecs(hasBullet, numberedCount);
  const referencedStyles = spec.blocks.filter((b): b is Extract<DocxBlockInput, { styleId?: string }> => "styleId" in b && Boolean(b.styleId)).map((b) => b.styleId!);
  const docSpec: DocumentSpec = {
    meta: { ...(spec.title ? { title: spec.title } : {}), author: spec.author ?? "Cocoon", createdIso: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"), application: "Cocoon" },
    defaults: { run: { font: "Calibri", sizePt: 11 } },
    styles: buildDefaultStyles([...extraStyleIds, ...referencedStyles]),
    ...(numbering.length > 0 ? { numbering } : {}),
    sections: [{ blocks }],
  };
  return { docSpec, pendingImages };
}
