import * as fsp from "node:fs/promises";
import * as path from "node:path";
import type { EditReceipt } from "@cocoon/shared";
import {
  A_NS, DocxArchive, DocxDocument, R_NS, W_NS, WP_NS, XML_DECL,
  createRevisionContext, extractRevisions, findUniqueSubstringMatch, generateDocx,
  getNumberingLevel, getParagraphBookmarkId, getParagraphText, inferStartingRevisionIdState,
  parseStylesXml, parseXml, replaceParagraphTextRange, serializeXml,
  type BlockSpec, type BorderSpec, type DocumentSpec, type InlineSpec,
  type NumberingSpec, type RevisionContext, type StyleSpec,
} from "@usejunior/docx-core";
import { compareDocuments, formatUnrepresentedChangeWarnings } from "@usejunior/docx-compare";
import { PathGuard, SafeDocxWriter, StaleEditError, statFileSnapshot, type FileLockOptions } from "./safeWriter.js";

const PIC_NS = "http://schemas.openxmlformats.org/drawingml/2006/picture";
const RELS_NS = "http://schemas.openxmlformats.org/package/2006/relationships";
const CT_NS = "http://schemas.openxmlformats.org/package/2006/content-types";
const IMAGE_REL_TYPE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image";
const NUMBERING_REL_TYPE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering";
const NUMBERING_CT = "application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml";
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

export interface CreateDocxOptions { expectedSha256?: string | null; summary?: string; lockOptions?: FileLockOptions; }
export interface CreateDocxResult { receipt: EditReceipt; mediaFiles: string[]; unsupportedWarnings: string[]; }

export type DocxEditOperation =
  | { kind: "replace_text"; findText: string; replaceText: string; paragraphId?: string; occurrence?: "unique" | "first" | "all" }
  | { kind: "insert_paragraph"; anchorParagraphId?: string; anchorText?: string; position: "before" | "after"; text: string; styleSourceId?: string }
  | { kind: "delete_paragraph"; paragraphId?: string; matchText?: string };

export interface EditDocxOptions {
  expectedSha256?: string;
  mode?: "tracked" | "clean";
  author?: string;
  date?: Date;
  summary?: string;
  lockOptions?: FileLockOptions;
}

export interface EditDocxResult {
  receipt: EditReceipt;
  previewDiff: string;
  appliedEdits: number;
  mode: "tracked" | "clean";
  unsupportedWarnings: string[];
}

export interface DocxReadResult {
  path: string;
  sha256: string;
  mtimeMs: number;
  sizeBytes: number;
  metadata: { title: string | null; author: string | null; subject: string | null; created: string | null; modified: string | null; application: string | null };
  headings: Array<{ id: string; level: number; text: string; styleId: string | null }>;
  paragraphs: Array<{
    id: string;
    index: number;
    text: string;
    styleId: string | null;
    styleName: string;
    headingLevel: number | null;
    list: { numId: string; level: number; label: string; kind: "bullet" | "numbered" } | null;
    inTable: boolean;
  }>;
  lists: Array<{ numId: string; kind: "bullet" | "numbered"; items: Array<{ id: string; level: number; label: string; text: string }> }>;
  tables: Array<{ tableIndex: number; headers: string[]; rows: string[][]; records: Record<string, string>[] }>;
  images: string[];
  trackedChanges: Array<{
    paragraphId: string | null;
    beforeText: string;
    afterText: string;
    revisions: Array<{ type: string; text: string; author: string; id?: string; date?: string }>;
  }>;
  plainText: string;
  unsupportedWarnings: string[];
}

export interface CompareDocxOptions { author?: string; date?: Date; ignoreFormatting?: boolean; detectMoves?: boolean; lockOptions?: FileLockOptions; }

export interface CompareDocxResult {
  originalPath: string;
  revisedPath: string;
  outputPath: string | null;
  stats: { insertions: number; deletions: number; modifications: number; formatChanges: number; moves: number };
  insertions: string[];
  deletions: string[];
  changes: Array<{ beforeText: string; afterText: string; revisions: Array<{ type: string; text: string; author: string }> }>;
  summary: string;
  receipt: EditReceipt | null;
  unsupportedWarnings: string[];
}

interface PendingImageEmbed {
  placeholderToken: string;
  bytes: Buffer;
  ext: "png" | "jpeg";
  mimeType: "image/png" | "image/jpeg";
  altText: string;
  cxEmu: number;
  cyEmu: number;
}

const ARCHIVE_FEATURE_RULES: ReadonlyArray<{ label: string; match: (lower: string) => boolean; note: string }> = [
  { label: "SmartArt diagrams", match: (f) => f.startsWith("word/diagrams/"), note: "preserved untouched but not directly editable" },
  { label: "VBA macro project", match: (f) => f === "word/vbaproject.bin" || f.startsWith("word/vba"), note: "preserved as opaque binary and never executed" },
  { label: "embedded OLE objects", match: (f) => f.startsWith("word/embeddings/"), note: "preserved untouched" },
  { label: "ActiveX controls", match: (f) => f.startsWith("word/activex/"), note: "preserved untouched" },
  { label: "embedded charts", match: (f) => f.startsWith("word/charts/"), note: "preserved untouched" },
];

const XML_FEATURE_RULES: ReadonlyArray<{ pattern: RegExp; message: string }> = [
  { pattern: /<m:oMath(?:Para)?\b/, message: "Complex OOXML feature detected: Office Math (OMML) equations may have limited edit support." },
  { pattern: /<w:sdt\b/, message: "Complex OOXML feature detected: structured document tags (content controls) are preserved." },
  { pattern: /<w:txbxContent\b/, message: "Complex OOXML feature detected: floating text boxes are preserved." },
];

function serializeOoxmlPart(doc: Document): string {
  const raw = serializeXml(doc);
  return raw.startsWith("<?xml") ? raw : `${XML_DECL}\n${raw}`;
}

export async function scanUnsupportedOoxmlParts(archive: DocxArchive): Promise<string[]> {
  const warnings: string[] = [];
  const files = archive.listFiles();
  for (const rule of ARCHIVE_FEATURE_RULES) {
    const matched = files.filter((f) => rule.match(f.toLowerCase()));
    if (matched.length > 0) {
      warnings.push(`Unsupported OOXML feature detected: ${rule.label} (${matched.join(", ")}) are ${rule.note}.`);
    }
  }
  const docXml = await archive.getFile("word/document.xml");
  if (docXml) {
    for (const rule of XML_FEATURE_RULES) {
      if (rule.pattern.test(docXml)) warnings.push(rule.message);
    }
  }
  return warnings;
}

function inferHeadingLevel(styleId: string | null, styleName: string, nodeHeading?: { source: string; level: number | null }): number | null {
  if (nodeHeading && typeof nodeHeading.level === "number" && (nodeHeading.source === "word_style" || nodeHeading.source === "outline_level")) {
    return nodeHeading.level;
  }
  const m = /^Heading\s*(\d)$/i.exec((styleId ?? styleName).trim());
  return m ? Number.parseInt(m[1], 10) : null;
}

export async function readDocx(filePath: string, guard: PathGuard): Promise<DocxReadResult> {
  const canonicalPath = guard.assertReadable(filePath);
  const snapshot = await statFileSnapshot(canonicalPath);
  if (!snapshot) throw new Error(`DOCX file not found: '${canonicalPath}'.`);

  const bytes = await fsp.readFile(canonicalPath);
  const archive = await DocxArchive.load(bytes);
  const unsupportedWarnings = await scanUnsupportedOoxmlParts(archive);
  const images = archive.listFiles().filter((f) => f.toLowerCase().startsWith("word/media/")).sort();

  const doc = await DocxDocument.load(bytes);
  doc.insertParagraphBookmarks("cocoon_read");
  const { nodes } = doc.buildDocumentView({ includeSemanticTags: false, showFormatting: true });
  const numberingModel = doc.getNumberingModel();
  const [props, comments] = await Promise.all([doc.getDocumentProperties(), doc.getComments()]);
  const extractedTables = doc.extractTables({ rejectMergedCells: false });
  const revisionsResult = extractRevisions(doc.getDocumentXmlClone(), comments);

  const headings: DocxReadResult["headings"] = [];
  const paragraphs: DocxReadResult["paragraphs"] = [];
  const listBuckets = new Map<string, DocxReadResult["lists"][number]>();

  nodes.forEach((node, index) => {
    const headingLevel = inferHeadingLevel(node.paragraph_style_id, node.paragraph_style_name, node.heading);
    const text = node.clean_text;
    if (headingLevel !== null && text.trim().length > 0) {
      headings.push({ id: node.id, level: headingLevel, text, styleId: node.paragraph_style_id });
    }
    let listInfo: DocxReadResult["paragraphs"][number]["list"] = null;
    if (node.numbering.num_id !== null) {
      const level = node.numbering.ilvl ?? 0;
      const lvlDef = numberingModel ? getNumberingLevel(numberingModel, node.numbering.num_id, level) : null;
      const kind: "bullet" | "numbered" = lvlDef?.numFmt === "bullet" ? "bullet" : "numbered";
      listInfo = { numId: node.numbering.num_id, level, label: node.list_label, kind };
      const bucket = listBuckets.get(node.numbering.num_id) ?? { numId: node.numbering.num_id, kind, items: [] };
      bucket.items.push({ id: node.id, level, label: node.list_label, text });
      listBuckets.set(node.numbering.num_id, bucket);
    }
    paragraphs.push({
      id: node.id, index, text, styleId: node.paragraph_style_id, styleName: node.paragraph_style_name,
      headingLevel, list: listInfo, inTable: Boolean(node.table_context),
    });
  });

  return {
    path: canonicalPath,
    sha256: snapshot.sha256,
    mtimeMs: snapshot.mtimeMs,
    sizeBytes: snapshot.sizeBytes,
    metadata: {
      title: props.core.title, author: props.core.creator, subject: props.core.subject,
      created: props.core.created, modified: props.core.modified, application: props.app.application,
    },
    headings,
    paragraphs,
    lists: Array.from(listBuckets.values()),
    tables: extractedTables.tables.map((t) => ({
      tableIndex: t.tableIndex, headers: t.headers, rows: t.rawRows.slice(1).map((r) => r.cells.map((c) => c.text)), records: t.rows,
    })),
    images,
    trackedChanges: revisionsResult.changes.map((ch) => ({
      paragraphId: ch.para_id, beforeText: ch.before_text, afterText: ch.after_text,
      revisions: ch.revisions.map((r) => ({ type: r.type, text: r.text, author: r.author, ...(r.id ? { id: r.id } : {}), ...(r.date ? { date: r.date } : {}) })),
    })),
    plainText: paragraphs.map((p) => p.text).filter(Boolean).join("\n"),
    unsupportedWarnings,
  };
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

async function compileBlocksToDocSpec(spec: CreateDocxSpec, guard: PathGuard, extraStyleIds: string[] = []) {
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

function escapeXmlAttr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function buildDrawingRunXml(rId: string, docPrId: number, name: string, altText: string, cx: number, cy: number): string {
  const n = escapeXmlAttr(name), d = escapeXmlAttr(altText);
  return `<w:r xmlns:w="${W_NS}" xmlns:r="${R_NS}" xmlns:wp="${WP_NS}" xmlns:a="${A_NS}" xmlns:pic="${PIC_NS}"><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="${docPrId}" name="${n}" descr="${d}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="${PIC_NS}"><pic:pic><pic:nvPicPr><pic:cNvPr id="${docPrId}" name="${n}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
}

function allocateNextRelId(relsDoc: Document): string {
  let maxId = 0;
  for (const rel of Array.from(relsDoc.getElementsByTagName("Relationship"))) {
    const m = /^rId(\d+)$/.exec(rel.getAttribute("Id") ?? "");
    if (m) maxId = Math.max(maxId, Number.parseInt(m[1], 10));
  }
  return `rId${maxId + 1}`;
}

function ensureContentType(ctDoc: Document, tag: "Default" | "Override", keyAttr: string, keyVal: string, contentType: string): void {
  const exists = Array.from(ctDoc.getElementsByTagName(tag)).some((el) => (el.getAttribute(keyAttr) ?? "").toLowerCase() === keyVal.toLowerCase());
  if (!exists) {
    const el = ctDoc.createElementNS(CT_NS, tag);
    el.setAttribute(keyAttr, keyVal);
    el.setAttribute("ContentType", contentType);
    ctDoc.documentElement.appendChild(el);
  }
}

async function embedImagesIntoArchive(archive: DocxArchive, pendingImages: PendingImageEmbed[]): Promise<string[]> {
  if (pendingImages.length === 0) return [];
  const docDom = parseXml(await archive.getDocumentXml(), { partName: "word/document.xml" });
  for (const [attr, ns] of [["xmlns:r", R_NS], ["xmlns:wp", WP_NS], ["xmlns:a", A_NS], ["xmlns:pic", PIC_NS]]) {
    if (!docDom.documentElement.getAttribute(attr)) docDom.documentElement.setAttribute(attr, ns);
  }
  const ctXml = await archive.getFile("[Content_Types].xml");
  if (!ctXml) throw new Error("DOCX archive is missing [Content_Types].xml.");
  const ctDom = parseXml(ctXml, { partName: "[Content_Types].xml" });
  const relsDom = parseXml((await archive.getFile("word/_rels/document.xml.rels")) ?? `${XML_DECL}\n<Relationships xmlns="${RELS_NS}"/>`, { partName: "word/_rels/document.xml.rels" });

  const existing = new Set(archive.listFiles().map((f) => f.toLowerCase()));
  let mediaCounter = 1, docPrCounter = 100;
  const written: string[] = [];

  for (const img of pendingImages) {
    while (existing.has(`word/media/image${mediaCounter}.${img.ext}`)) mediaCounter += 1;
    const relTarget = `media/image${mediaCounter}.${img.ext}`;
    const mediaPath = `word/${relTarget}`;
    existing.add(mediaPath.toLowerCase());
    archive.setFile(mediaPath, img.bytes);
    written.push(mediaPath);

    ensureContentType(ctDom, "Default", "Extension", img.ext, img.mimeType);
    const rId = allocateNextRelId(relsDom);
    const relEl = relsDom.createElementNS(RELS_NS, "Relationship");
    relEl.setAttribute("Id", rId);
    relEl.setAttribute("Type", IMAGE_REL_TYPE);
    relEl.setAttribute("Target", relTarget);
    relsDom.documentElement.appendChild(relEl);

    const runEl = docDom.importNode(parseXml(buildDrawingRunXml(rId, docPrCounter++, `Picture ${mediaCounter}`, img.altText, img.cxEmu, img.cyEmu)).documentElement, true);
    const targetP = Array.from(docDom.getElementsByTagNameNS(W_NS, "p")).find((p) => getParagraphText(p).trim() === img.placeholderToken);
    if (targetP) {
      for (const child of Array.from(targetP.childNodes)) {
        if (!(child.nodeType === 1 && (child as Element).localName === "pPr")) targetP.removeChild(child);
      }
      targetP.appendChild(runEl);
    } else {
      const body = docDom.getElementsByTagNameNS(W_NS, "body").item(0)!;
      const newP = docDom.createElementNS(W_NS, "w:p");
      newP.appendChild(runEl);
      body.insertBefore(newP, Array.from(body.childNodes).find((n) => n.nodeType === 1 && (n as Element).localName === "sectPr") ?? null);
    }
    mediaCounter += 1;
  }

  archive.setDocumentXml(serializeOoxmlPart(docDom));
  archive.setFile("word/_rels/document.xml.rels", serializeOoxmlPart(relsDom));
  archive.setFile("[Content_Types].xml", serializeOoxmlPart(ctDom));
  return written;
}

async function mergeFragmentNumbering(archive: DocxArchive, fragmentArchive: DocxArchive, fragmentDom: Document): Promise<void> {
  const fragNumXml = await fragmentArchive.getFile("word/numbering.xml");
  if (!fragNumXml) return;
  const existingXml = await archive.getFile("word/numbering.xml");
  if (!existingXml) {
    archive.setFile("word/numbering.xml", fragNumXml);
    const relsDom = parseXml((await archive.getFile("word/_rels/document.xml.rels")) ?? `${XML_DECL}\n<Relationships xmlns="${RELS_NS}"/>`, { partName: "word/_rels/document.xml.rels" });
    const relEl = relsDom.createElementNS(RELS_NS, "Relationship");
    relEl.setAttribute("Id", allocateNextRelId(relsDom));
    relEl.setAttribute("Type", NUMBERING_REL_TYPE);
    relEl.setAttribute("Target", "numbering.xml");
    relsDom.documentElement.appendChild(relEl);
    archive.setFile("word/_rels/document.xml.rels", serializeOoxmlPart(relsDom));
    const ctStr = await archive.getFile("[Content_Types].xml");
    if (ctStr) {
      const ctDom = parseXml(ctStr, { partName: "[Content_Types].xml" });
      ensureContentType(ctDom, "Override", "PartName", "/word/numbering.xml", NUMBERING_CT);
      archive.setFile("[Content_Types].xml", serializeOoxmlPart(ctDom));
    }
    return;
  }

  const targetNumDom = parseXml(existingXml, { partName: "word/numbering.xml" });
  const fragNumDom = parseXml(fragNumXml, { partName: "word/numbering.xml" });
  const getWAttr = (el: Element, attr: string) => el.getAttributeNS(W_NS, attr) || el.getAttribute(`w:${attr}`) || "";
  const maxAttr = (dom: Document, tag: string, attr: string) =>
    Array.from(dom.getElementsByTagNameNS(W_NS, tag)).reduce((acc, el) => Math.max(acc, Number.parseInt(getWAttr(el, attr) || "0", 10) || 0), 0);

  let nextAbs = maxAttr(targetNumDom, "abstractNum", "abstractNumId") + 1;
  let nextNum = maxAttr(targetNumDom, "num", "numId") + 1;
  const absMap = new Map<string, string>(), numMap = new Map<string, string>();

  for (const absEl of Array.from(fragNumDom.getElementsByTagNameNS(W_NS, "abstractNum"))) {
    const newId = String(nextAbs++);
    absMap.set(getWAttr(absEl, "abstractNumId") || "0", newId);
    const imported = targetNumDom.importNode(absEl, true) as Element;
    imported.setAttribute("w:abstractNumId", newId);
    targetNumDom.documentElement.insertBefore(imported, targetNumDom.getElementsByTagNameNS(W_NS, "num").item(0) ?? null);
  }
  for (const numEl of Array.from(fragNumDom.getElementsByTagNameNS(W_NS, "num"))) {
    const newId = String(nextNum++);
    numMap.set(getWAttr(numEl, "numId") || "1", newId);
    const imported = targetNumDom.importNode(numEl, true) as Element;
    imported.setAttribute("w:numId", newId);
    for (const ref of Array.from(imported.getElementsByTagNameNS(W_NS, "abstractNumId"))) {
      const mapped = absMap.get(getWAttr(ref, "val") || "0");
      if (mapped) ref.setAttribute("w:val", mapped);
    }
    targetNumDom.documentElement.appendChild(imported);
  }
  for (const numIdEl of Array.from(fragmentDom.getElementsByTagNameNS(W_NS, "numId"))) {
    const mapped = numMap.get(getWAttr(numIdEl, "val"));
    if (mapped) numIdEl.setAttribute("w:val", mapped);
  }
  archive.setFile("word/numbering.xml", serializeOoxmlPart(targetNumDom));
}

async function buildFromTemplate(spec: CreateDocxSpec, guard: PathGuard) {
  let workingBytes: Buffer = await fsp.readFile(guard.assertReadable(spec.templatePath!));
  const unsupportedWarnings = await scanUnsupportedOoxmlParts(await DocxArchive.load(workingBytes));

  if (spec.templateVariables && Object.keys(spec.templateVariables).length > 0) {
    const tplDoc = await DocxDocument.load(workingBytes);
    tplDoc.insertParagraphBookmarks("cocoon_tpl");
    for (const p of tplDoc.getParagraphs()) {
      for (const [key, val] of Object.entries(spec.templateVariables)) {
        const token = `{{${key}}}`;
        for (let idx = getParagraphText(p).indexOf(token); idx !== -1; idx = getParagraphText(p).indexOf(token)) {
          replaceParagraphTextRange(p, idx, idx + token.length, val, undefined, { paragraphIsNumbered: tplDoc.isParagraphNumbered(p) });
          tplDoc.markMutated();
        }
      }
    }
    workingBytes = (await tplDoc.toBuffer({ cleanBookmarks: true, minimalReserialization: true })).buffer;
  }

  const archive = await DocxArchive.load(workingBytes);
  const stylesXmlStr = await archive.getStylesXml();
  const templateStyleIds: string[] = [];
  if (stylesXmlStr) {
    for (const [sid, def] of parseStylesXml(parseXml(stylesXmlStr, { partName: "word/styles.xml" })).byId.entries()) {
      if (!def.styleType || def.styleType === "paragraph") templateStyleIds.push(sid);
    }
  }

  let mediaFiles: string[] = [];
  if (spec.blocks.length > 0) {
    const { docSpec, pendingImages } = await compileBlocksToDocSpec(spec, guard, templateStyleIds);
    const fragmentArchive = await DocxArchive.load(await generateDocx(docSpec));
    const targetDom = parseXml(await archive.getDocumentXml(), { partName: "word/document.xml" });
    const fragmentDom = parseXml(await fragmentArchive.getDocumentXml(), { partName: "word/document.xml" });
    const targetBody = targetDom.getElementsByTagNameNS(W_NS, "body").item(0);
    const fragmentBody = fragmentDom.getElementsByTagNameNS(W_NS, "body").item(0);
    if (!targetBody || !fragmentBody) throw new Error("Template DOCX is missing a valid <w:body> element.");

    if (!spec.preserveTemplateBody && !spec.templateVariables) {
      for (const child of Array.from(targetBody.childNodes)) {
        if (!(child.nodeType === 1 && (child as Element).localName === "sectPr")) targetBody.removeChild(child);
      }
    }
    await mergeFragmentNumbering(archive, fragmentArchive, fragmentDom);

    const sectPr = Array.from(targetBody.childNodes).find((n) => n.nodeType === 1 && (n as Element).localName === "sectPr");
    for (const child of Array.from(fragmentBody.childNodes)) {
      if (child.nodeType === 1 && (child as Element).localName !== "sectPr") {
        targetBody.insertBefore(targetDom.importNode(child, true), sectPr ?? null);
      }
    }
    archive.setDocumentXml(serializeOoxmlPart(targetDom));
    mediaFiles = await embedImagesIntoArchive(archive, pendingImages);
  }

  let outBuffer = await archive.save();
  if (spec.title || spec.author || spec.subject) {
    const propsDoc = await DocxDocument.load(outBuffer);
    await propsDoc.setDocumentProperties({
      core: { ...(spec.title ? { title: spec.title } : {}), ...(spec.author ? { creator: spec.author } : {}), ...(spec.subject ? { subject: spec.subject } : {}) },
    });
    outBuffer = (await propsDoc.toBuffer({ cleanBookmarks: true })).buffer;
  }
  return { buffer: outBuffer, mediaFiles, unsupportedWarnings };
}

export async function createDocx(
  targetPath: string,
  spec: CreateDocxSpec,
  guard: PathGuard,
  options?: CreateDocxOptions,
): Promise<CreateDocxResult> {
  const canonicalTarget = guard.assertWritable(targetPath);
  let outBuffer: Buffer;
  let mediaFiles: string[];
  let unsupportedWarnings: string[] = [];

  if (spec.templatePath) {
    ({ buffer: outBuffer, mediaFiles, unsupportedWarnings } = await buildFromTemplate(spec, guard));
  } else {
    const { docSpec, pendingImages } = await compileBlocksToDocSpec(spec, guard);
    const baseBuffer = await generateDocx(docSpec);
    if (pendingImages.length > 0) {
      const archive = await DocxArchive.load(baseBuffer);
      mediaFiles = await embedImagesIntoArchive(archive, pendingImages);
      outBuffer = await archive.save();
    } else {
      mediaFiles = [];
      outBuffer = baseBuffer;
    }
    if (spec.subject) {
      const doc = await DocxDocument.load(outBuffer);
      await doc.setDocumentProperties({ core: { subject: spec.subject } });
      outBuffer = (await doc.toBuffer({ cleanBookmarks: true })).buffer;
    }
  }

  const receipt = await new SafeDocxWriter(guard).writeAtomic({
    targetPath: canonicalTarget,
    content: outBuffer,
    expectedSha256: options?.expectedSha256,
    summary: options?.summary ?? `Created DOCX ${path.basename(canonicalTarget)}${spec.templatePath ? " from template" : ""}`,
    unsupportedWarnings,
    lockOptions: options?.lockOptions,
  });
  return { receipt, mediaFiles, unsupportedWarnings };
}

function findMatchingParagraphs(paragraphs: Element[], needle: string) {
  const matches: Array<{ element: Element; start: number; end: number; text: string }> = [];
  for (const p of paragraphs) {
    const text = getParagraphText(p);
    const res = findUniqueSubstringMatch(text, needle);
    if (res.status === "unique") matches.push({ element: p, start: res.start, end: res.end, text });
    else if (res.status === "multiple") {
      const idx = text.indexOf(needle);
      if (idx !== -1) matches.push({ element: p, start: idx, end: idx + needle.length, text });
    }
  }
  return matches;
}

function applySingleEdit(doc: DocxDocument, edit: DocxEditOperation, revisionCtx: RevisionContext | undefined, diffLines: string[]): void {
  if (edit.kind === "replace_text") {
    const occurrence = edit.occurrence ?? "unique";
    const candidates = edit.paragraphId
      ? [doc.getParagraphElementById(edit.paragraphId) ?? (() => { throw new Error(`Paragraph '${edit.paragraphId}' not found.`); })()]
      : doc.getParagraphs();

    if (occurrence === "all") {
      let replaced = 0;
      for (const p of candidates) {
        const text = getParagraphText(p);
        const spans: Array<{ start: number; end: number }> = [];
        for (let pos = text.indexOf(edit.findText); pos !== -1; pos = text.indexOf(edit.findText, pos + Math.max(1, edit.findText.length))) {
          spans.push({ start: pos, end: pos + edit.findText.length });
        }
        if (spans.length === 0) continue;
        for (let i = spans.length - 1; i >= 0; i--) {
          replaceParagraphTextRange(p, spans[i].start, spans[i].end, edit.replaceText, revisionCtx, { paragraphIsNumbered: doc.isParagraphNumbered(p) });
          replaced += 1;
        }
        doc.markMutated();
        diffLines.push(`- ${text}`, `+ ${getParagraphText(p)}`);
      }
      if (replaced === 0) throw new Error(`Text '${edit.findText}' not found in document.`);
      return;
    }

    const matched = findMatchingParagraphs(candidates, edit.findText);
    if (matched.length === 0) throw new Error(`Text '${edit.findText}' not found in document.`);
    if (occurrence === "unique" && matched.length > 1) {
      throw new Error(`Text '${edit.findText}' matched ${matched.length} paragraphs; pass paragraphId or occurrence: "first" | "all".`);
    }
    const target = matched[0];
    replaceParagraphTextRange(target.element, target.start, target.end, edit.replaceText, revisionCtx, { paragraphIsNumbered: doc.isParagraphNumbered(target.element) });
    doc.markMutated();
    diffLines.push(`- ${target.text}`, `+ ${getParagraphText(target.element)}`);
    return;
  }

  if (edit.kind === "insert_paragraph") {
    let anchorId = edit.anchorParagraphId;
    if (!anchorId && edit.anchorText) {
      const matched = findMatchingParagraphs(doc.getParagraphs(), edit.anchorText);
      if (matched.length === 0) throw new Error(`Anchor text '${edit.anchorText}' not found for paragraph insertion.`);
      anchorId = getParagraphBookmarkId(matched[0].element) ?? undefined;
    }
    if (!anchorId) {
      const lastP = doc.getParagraphs().at(-1);
      anchorId = lastP ? (getParagraphBookmarkId(lastP) ?? undefined) : undefined;
    }
    if (!anchorId) throw new Error("Unable to resolve anchor paragraph for insert_paragraph.");
    doc.insertParagraph(
      { positionalAnchorNodeId: anchorId, relativePosition: edit.position === "before" ? "BEFORE" : "AFTER", newText: edit.text, ...(edit.styleSourceId ? { styleSourceId: edit.styleSourceId } : {}) },
      revisionCtx,
    );
    diffLines.push(`+ [insert ${edit.position}] ${edit.text}`);
    return;
  }

  const targetP = edit.paragraphId
    ? doc.getParagraphElementById(edit.paragraphId)
    : edit.matchText ? (findMatchingParagraphs(doc.getParagraphs(), edit.matchText)[0]?.element ?? null) : null;
  if (!targetP) throw new Error("Target paragraph not found for delete_paragraph.");
  const beforeText = getParagraphText(targetP);
  replaceParagraphTextRange(targetP, 0, beforeText.length, "", revisionCtx, { paragraphIsNumbered: doc.isParagraphNumbered(targetP), removeBookmarkedNumberedParagraph: true });
  doc.markMutated();
  diffLines.push(`- ${beforeText}`);
}

export async function editDocx(
  targetPath: string,
  edits: DocxEditOperation[],
  guard: PathGuard,
  options?: EditDocxOptions,
): Promise<EditDocxResult> {
  const canonicalTarget = guard.assertWritable(targetPath);
  const snapshot = await statFileSnapshot(canonicalTarget);
  if (!snapshot) throw new Error(`Cannot edit missing DOCX file: '${canonicalTarget}'.`);
  if (options?.expectedSha256 !== undefined && options.expectedSha256 !== snapshot.sha256) {
    throw new StaleEditError(
      `Stale-edit check failed for '${canonicalTarget}': expected SHA-256 ${options.expectedSha256}, found ${snapshot.sha256}.`,
      options.expectedSha256,
      snapshot.sha256,
    );
  }
  if (!Array.isArray(edits) || edits.length === 0) throw new Error("editDocx requires at least one edit operation.");

  const originalBytes = await fsp.readFile(canonicalTarget);
  const unsupportedWarnings = await scanUnsupportedOoxmlParts(await DocxArchive.load(originalBytes));

  const mode: "tracked" | "clean" = options?.mode ?? "tracked";
  const doc = await DocxDocument.load(originalBytes);
  doc.insertParagraphBookmarks("cocoon_edit");
  const revisionCtx = mode === "tracked"
    ? createRevisionContext({
        author: options?.author ?? "Cocoon",
        date: options?.date ?? new Date(),
        idState: inferStartingRevisionIdState(...(await doc.getRevisionSeedDocuments())),
      })
    : undefined;

  const diffLines: string[] = [];
  for (const edit of edits) applySingleEdit(doc, edit, revisionCtx, diffLines);

  const { buffer: outBuffer } = await doc.toBuffer({ cleanBookmarks: true, minimalReserialization: true });
  const receipt = await new SafeDocxWriter(guard).writeAtomic({
    targetPath: canonicalTarget,
    content: outBuffer,
    expectedSha256: options?.expectedSha256 ?? snapshot.sha256,
    summary: options?.summary ?? `Applied ${edits.length} ${mode} edit(s) to ${path.basename(canonicalTarget)}`,
    unsupportedWarnings,
    lockOptions: options?.lockOptions,
  });
  return { receipt, previewDiff: diffLines.join("\n"), appliedEdits: edits.length, mode, unsupportedWarnings };
}

export async function compareDocx(
  originalPath: string,
  revisedPath: string,
  guard: PathGuard,
  outputPath?: string,
  options?: CompareDocxOptions,
): Promise<CompareDocxResult> {
  const canonicalOriginal = guard.assertReadable(originalPath);
  const canonicalRevised = guard.assertReadable(revisedPath);
  const canonicalOutput = outputPath ? guard.assertWritable(outputPath) : null;

  const [originalBytes, revisedBytes] = await Promise.all([fsp.readFile(canonicalOriginal), fsp.readFile(canonicalRevised)]);
  const [origArchive, revArchive] = await Promise.all([DocxArchive.load(originalBytes), DocxArchive.load(revisedBytes)]);
  const unsupportedWarnings = Array.from(
    new Set([...(await scanUnsupportedOoxmlParts(origArchive)), ...(await scanUnsupportedOoxmlParts(revArchive))]),
  );

  const compareResult = await compareDocuments(originalBytes, revisedBytes, {
    author: options?.author ?? "Cocoon",
    ...(options?.date ? { date: options.date } : {}),
    ignoreFormatting: options?.ignoreFormatting ?? false,
    detectMoves: options?.detectMoves ?? true,
  });
  if (compareResult.unrepresentedChanges?.length) {
    unsupportedWarnings.push(...formatUnrepresentedChangeWarnings(compareResult.unrepresentedChanges));
  }

  const redlineDoc = await DocxDocument.load(compareResult.document);
  const extracted = extractRevisions(redlineDoc.getDocumentXmlClone(), []);
  const insertions: string[] = [], deletions: string[] = [];
  const changes = extracted.changes.map((ch) => ({
    beforeText: ch.before_text,
    afterText: ch.after_text,
    revisions: ch.revisions.map((r) => {
      if (r.type === "INSERTION" && r.text) insertions.push(r.text);
      if (r.type === "DELETION" && r.text) deletions.push(r.text);
      return { type: r.type, text: r.text, author: r.author };
    }),
  }));

  const summary =
    `Compared ${path.basename(canonicalOriginal)} vs ${path.basename(canonicalRevised)}: ` +
    `${compareResult.stats.insertions} insertion(s), ${compareResult.stats.deletions} deletion(s), ` +
    `${compareResult.stats.modifications} modified paragraph(s), ${compareResult.stats.moves} move(s).`;

  const receipt = canonicalOutput
    ? await new SafeDocxWriter(guard).writeAtomic({
        targetPath: canonicalOutput,
        content: compareResult.document,
        summary,
        unsupportedWarnings,
        lockOptions: options?.lockOptions,
      })
    : null;

  return {
    originalPath: canonicalOriginal,
    revisedPath: canonicalRevised,
    outputPath: canonicalOutput,
    stats: {
      insertions: compareResult.stats.insertions,
      deletions: compareResult.stats.deletions,
      modifications: compareResult.stats.modifications,
      formatChanges: compareResult.stats.formatChanges,
      moves: compareResult.stats.moves,
    },
    insertions,
    deletions,
    changes,
    summary,
    receipt,
    unsupportedWarnings,
  };
}
