import * as fsp from "node:fs/promises";
import * as path from "node:path";
import type { EditReceipt } from "@cocoon/shared";
import {
  DocxArchive, DocxDocument, W_NS,
  createRevisionContext, extractRevisions, findUniqueSubstringMatch, generateDocx,
  getNumberingLevel, getParagraphBookmarkId, getParagraphText, inferStartingRevisionIdState,
  parseStylesXml, parseXml, replaceParagraphTextRange,
  type RevisionContext,
} from "@usejunior/docx-core";
import { compareDocuments, formatUnrepresentedChangeWarnings } from "@usejunior/docx-compare";
import { embedImagesIntoArchive, mergeFragmentNumbering, serializeOoxmlPart } from "./archiveParts.js";
import { compileBlocksToDocSpec, type CreateDocxSpec } from "./docxBlocks.js";
import { PathGuard, SafeDocxWriter, StaleEditError, statFileSnapshot, type FileLockOptions } from "./safeWriter.js";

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

async function buildFromTemplate(spec: CreateDocxSpec, guard: PathGuard) {
  let workingBytes: Buffer = await fsp.readFile(guard.assertReadable(spec.templatePath!));
  const unsupportedWarnings = await scanUnsupportedOoxmlParts(await DocxArchive.load(workingBytes));

  if (spec.templateVariables && Object.keys(spec.templateVariables).length > 0) {
    const tplDoc = await DocxDocument.load(workingBytes);
    tplDoc.insertParagraphBookmarks("cocoon_tpl");
    for (const p of tplDoc.getParagraphs()) {
      for (const [key, val] of Object.entries(spec.templateVariables)) {
        const token = `{{${key}}}`;
        // On from the end of the value, which may contain the token itself.
        for (let idx = getParagraphText(p).indexOf(token); idx !== -1; idx = getParagraphText(p).indexOf(token, idx + val.length)) {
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

/** How often the text is there, counting each place inside one paragraph. */
function countPlaces(paragraphs: Element[], needle: string): number {
  return paragraphs.reduce((sum, p) => {
    const res = findUniqueSubstringMatch(getParagraphText(p), needle);
    return res.status === "not_found" ? sum : sum + res.matchCount;
  }, 0);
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

    const places = countPlaces(candidates, edit.findText);
    if (occurrence === "unique" && places > 1) {
      throw new Error(`Text '${edit.findText}' is in ${places} places; give more of the text around it, or pass paragraphId or occurrence: "first" | "all".`);
    }
    const matched = findMatchingParagraphs(candidates, edit.findText);
    if (matched.length === 0) throw new Error(`Text '${edit.findText}' not found in document.`);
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
