import fs from "node:fs";
import path from "node:path";
import type {
  Citation,
  FileGrant,
  PreviewArtifact,
  TaskRequest,
  TaskShortcut,
} from "@cocoon/shared";
import type { AdapterBridge } from "./adapterBridge.js";
import type { LocalBackupManager } from "./localBackup.js";
import type { ExtractedFileContext } from "./previewBuilder.js";

export const WORD_COMPARE_PATTERN = /\b(compare|comparer|diff|redline|diff[ée]rences?)\b/i;
export const FOLDER_SEARCH_PATTERN = /\b(search|find|chercher|rechercher|trouver)\b/i;

const SEARCH_STOP_WORDS = new Set([
  "search", "find", "look", "looking", "locate", "chercher", "rechercher", "trouver",
  "folder", "folders", "document", "documents", "file", "files", "approved",
  "dossier", "dossiers", "fichier", "fichiers", "approuve", "approuves",
  "for", "in", "across", "my", "the", "all", "about", "with", "from", "please",
  "dans", "mes", "les", "des", "pour", "sur", "de", "du", "la", "le", "un", "une", "aux", "au",
]);

export function unwrapAdapterResult(
  json?: Record<string, unknown>,
): Record<string, unknown> | null {
  if (!json) return null;
  if (json.result && typeof json.result === "object" && !Array.isArray(json.result)) {
    return json.result as Record<string, unknown>;
  }
  return json;
}

const realpathNative = fs.realpathSync.native ?? fs.realpathSync;

export function normalizeFilesystemPath(inputPath: string): string {
  const resolved = path.resolve(inputPath);
  try {
    return realpathNative(resolved);
  } catch {
    try {
      return path.join(realpathNative(path.dirname(resolved)), path.basename(resolved));
    } catch {
      return resolved;
    }
  }
}

function comparePathForPlatform(inputPath: string): string {
  return process.platform === "win32" ? inputPath.toLowerCase() : inputPath;
}

export function isPathWithinDirectory(candidatePath: string, directoryPath: string): boolean {
  const rel = path.relative(
    comparePathForPlatform(directoryPath),
    comparePathForPlatform(candidatePath),
  );
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

export function findMatchingDirectoryGrant(
  targetPath: string,
  grants: FileGrant[],
  requireWritable: boolean,
): FileGrant | null {
  const normalizedTarget = normalizeFilesystemPath(targetPath);
  let best: { grant: FileGrant; normalizedPath: string } | null = null;
  for (const grant of grants) {
    if (grant.kind !== "directory") continue;
    if (requireWritable && grant.readOnly) continue;
    const normalizedGrant = normalizeFilesystemPath(grant.path);
    if (!isPathWithinDirectory(normalizedTarget, normalizedGrant)) continue;
    if (!best || normalizedGrant.length > best.normalizedPath.length) {
      best = { grant, normalizedPath: normalizedGrant };
    }
  }
  return best ? best.grant : null;
}

export function shouldRunWordCompare(prompt: string, allowedFiles: string[]): boolean {
  return (
    allowedFiles.length === 2 &&
    allowedFiles.every((f) => path.extname(f).toLowerCase() === ".docx") &&
    WORD_COMPARE_PATTERN.test(prompt)
  );
}

export function shouldRunFolderSearch(params: {
  shortcut: TaskShortcut;
  prompt: string;
  allowedFiles: string[];
  approvedFolders: FileGrant[];
}): boolean {
  const { shortcut, prompt, allowedFiles, approvedFolders } = params;
  if (shortcut !== "documents" || approvedFolders.length === 0) return false;
  return allowedFiles.length === 0 || FOLDER_SEARCH_PATTERN.test(prompt);
}

export function extractSearchQuery(prompt: string): string {
  const trimmed = prompt.trim();
  const tokens = trimmed.match(/[\p{L}\p{N}_-]+/gu) ?? [];
  const filtered = tokens.filter((tok) => {
    const folded = tok.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    return folded.length >= 2 && !SEARCH_STOP_WORDS.has(folded);
  });
  return filtered.length > 0 ? filtered.join(" ") : trimmed;
}

function collectWarnings(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

export function buildWordComparePreview(params: {
  request: TaskRequest;
  originalPath: string;
  revisedPath: string;
  result: Record<string, unknown>;
  defaultOutputDir: string;
}): PreviewArtifact {
  const { request, originalPath, revisedPath, result, defaultOutputDir } = params;
  const isFr = request.locale === "fr";
  const origName = path.basename(originalPath);
  const revName = path.basename(revisedPath);
  const origBase = path.basename(originalPath, path.extname(originalPath));
  const revBase = path.basename(revisedPath, path.extname(revisedPath));

  const rawStats = (result.stats ?? {}) as Record<string, unknown>;
  const stats = {
    insertions: Number(rawStats.insertions ?? 0),
    deletions: Number(rawStats.deletions ?? 0),
    modifications: Number(rawStats.modifications ?? 0),
    moves: Number(rawStats.moves ?? 0),
  };

  const insertions = collectWarnings(result.insertions);
  const deletions = collectWarnings(result.deletions);
  const changes = Array.isArray(result.changes)
    ? (result.changes as Array<{ beforeText?: string; afterText?: string }>)
    : [];
  const warnings = Array.from(new Set(collectWarnings(result.unsupportedWarnings)));

  const adapterSummary =
    typeof result.summary === "string" && result.summary.trim()
      ? result.summary.trim()
      : isFr
        ? `Comparaison entre ${origName} et ${revName} : ${stats.insertions} ajout(s), ${stats.deletions} suppression(s), ${stats.modifications} paragraphe(s) modifié(s).`
        : `Compared ${origName} vs ${revName}: ${stats.insertions} insertion(s), ${stats.deletions} deletion(s), ${stats.modifications} modified paragraph(s).`;

  const diffLines = [`--- ${origName}`, `+++ ${revName}`, `@@ ${adapterSummary} @@`];
  for (const delText of deletions.slice(0, 60)) diffLines.push(`- ${delText}`);
  for (const insText of insertions.slice(0, 60)) diffLines.push(`+ ${insText}`);
  if (changes.length > 0) {
    diffLines.push("");
    for (const ch of changes.slice(0, 30)) {
      if (ch.beforeText) diffLines.push(`- ${ch.beforeText}`);
      if (ch.afterText) diffLines.push(`+ ${ch.afterText}`);
    }
  }

  const contentSections = [
    isFr
      ? `### Comparaison Word — ${origName} vs ${revName}`
      : `### Word Comparison — ${origName} vs ${revName}`,
    adapterSummary,
    isFr
      ? `Ajouts : ${stats.insertions} | Suppressions : ${stats.deletions} | Modifications : ${stats.modifications} | Déplacements : ${stats.moves}`
      : `Insertions: ${stats.insertions} | Deletions: ${stats.deletions} | Modifications: ${stats.modifications} | Moves: ${stats.moves}`,
  ];
  if (insertions.length > 0) {
    contentSections.push(
      `${isFr ? "### Ajouts" : "### Insertions"}\n${insertions.slice(0, 40).map((t) => `+ ${t}`).join("\n")}`,
    );
  }
  if (deletions.length > 0) {
    contentSections.push(
      `${isFr ? "### Suppressions" : "### Deletions"}\n${deletions.slice(0, 40).map((t) => `- ${t}`).join("\n")}`,
    );
  }
  if (insertions.length === 0 && deletions.length === 0 && changes.length === 0) {
    contentSections.push(
      isFr
        ? "Aucune différence textuelle détectée entre les deux versions."
        : "No textual differences were detected between the two versions.",
    );
  }

  const outDir = request.outputDirectory ?? defaultOutputDir;
  const citations: Citation[] = [
    {
      sourcePath: originalPath,
      fileName: origName,
      location: isFr ? "Document Word original" : "Original Word document",
      excerpt: (deletions[0] || changes[0]?.beforeText || adapterSummary).slice(0, 220),
    },
    {
      sourcePath: revisedPath,
      fileName: revName,
      location: isFr ? "Document Word révisé" : "Revised Word document",
      excerpt: (insertions[0] || changes[0]?.afterText || adapterSummary).slice(0, 220),
    },
  ];

  return {
    kind: "diff",
    title: isFr
      ? `Comparaison Word — ${origName} vs ${revName}`
      : `Word Comparison — ${origName} vs ${revName}`,
    summary: adapterSummary,
    contentText: contentSections.join("\n\n"),
    diffText: diffLines.join("\n"),
    proposedOutputPath: path.join(outDir, `${origBase}-vs-${revBase}-redline.docx`),
    citations,
    unsupportedWarnings: warnings,
  };
}

export function buildFolderSearchPreview(params: {
  request: TaskRequest;
  query: string;
  results: Array<Record<string, unknown>>;
  indexedFolders: string[];
  indexedFilesCount: number;
  skippedUnchangedCount: number;
  warnings: string[];
  defaultOutputDir: string;
  isPathAllowed: (candidatePath: string) => boolean;
}): PreviewArtifact {
  const {
    request, query, results, indexedFolders, indexedFilesCount,
    skippedUnchangedCount, warnings, defaultOutputDir, isPathAllowed,
  } = params;
  const isFr = request.locale === "fr";

  const citations: Citation[] = [];
  for (const item of results) {
    const sourcePath = typeof item.sourcePath === "string" ? item.sourcePath : "";
    if (!sourcePath || !isPathAllowed(sourcePath)) continue;
    citations.push({
      sourcePath,
      fileName:
        typeof item.fileName === "string" && item.fileName
          ? item.fileName
          : path.basename(sourcePath),
      location:
        typeof item.location === "string" && item.location ? item.location : "document",
      excerpt:
        typeof item.excerpt === "string"
          ? item.excerpt.replace(/\s+/g, " ").trim()
          : "",
      ...(typeof item.confidence === "number" ? { confidence: item.confidence } : {}),
    });
  }

  const lines = [
    isFr ? `### Recherche locale : « ${query} »` : `### Local Folder Search: "${query}"`,
    isFr
      ? `Dossiers indexés : ${indexedFolders.length} (${indexedFilesCount} nouveau(x)/mis à jour, ${skippedUnchangedCount} inchangé(s))`
      : `Indexed folders: ${indexedFolders.length} (${indexedFilesCount} new/updated, ${skippedUnchangedCount} unchanged)`,
  ];

  if (citations.length === 0) {
    lines.push(
      isFr
        ? "Aucun extrait correspondant n'a été trouvé dans vos dossiers approuvés."
        : "No matching passages were found in your approved folders.",
    );
  } else {
    citations.forEach((cit, idx) => {
      const scoreText =
        cit.confidence !== undefined ? ` (${Math.round(cit.confidence * 100)}%)` : "";
      lines.push(
        `${idx + 1}. **${cit.fileName}** — ${cit.location}${scoreText}\n   ${cit.excerpt}\n   Source: ${cit.sourcePath}`,
      );
    });
  }

  const outDir = request.outputDirectory ?? defaultOutputDir;
  return {
    kind: "search_results",
    title: isFr ? `Résultats de recherche — ${query}` : `Search Results — ${query}`,
    summary: isFr
      ? `${citations.length} résultat(s) vérifié(s) dans ${indexedFolders.length} dossier(s) approuvé(s).`
      : `Found ${citations.length} verified match(es) across ${indexedFolders.length} approved folder(s).`,
    contentText: lines.join("\n\n"),
    proposedOutputPath: path.join(outDir, `cocoon-search-results-${Date.now()}.md`),
    citations,
    unsupportedWarnings: Array.from(new Set(warnings)),
  };
}

export function extractDocxContextDetails(
  res: Record<string, unknown>,
  stdoutFallback: string,
  filePath: string,
  fileName: string,
): { text: string; warnings: string[]; citations: Citation[] } {
  const paragraphs = Array.isArray(res.paragraphs)
    ? res.paragraphs
        .map((p) => (typeof p === "string" ? p : (p as { text?: string })?.text ?? ""))
        .filter(Boolean)
        .join("\n")
    : "";
  const text = (
    typeof res.plainText === "string"
      ? res.plainText
      : typeof res.text === "string"
        ? res.text
        : paragraphs || stdoutFallback
  ).slice(0, 12000);
  return {
    text,
    warnings: collectWarnings(res.unsupportedWarnings),
    citations: [
      {
        sourcePath: filePath,
        fileName,
        location: "Word document body",
        excerpt: text.slice(0, 220).replace(/\s+/g, " "),
      },
    ],
  };
}

export function extractExcelContextDetails(
  res: Record<string, unknown>,
  filePath: string,
  fileName: string,
): { text: string; warnings: string[]; citations: Citation[] } {
  const evaluation =
    res.evaluation && typeof res.evaluation === "object"
      ? (res.evaluation as Record<string, unknown>)
      : undefined;
  const warnings = Array.from(
    new Set([
      ...collectWarnings(res.unsupportedWarnings),
      ...collectWarnings(evaluation?.unsupportedWarnings),
    ]),
  );

  const sheets = Array.isArray(res.sheets) ? (res.sheets as Array<Record<string, unknown>>) : [];
  const sheetNames = sheets
    .map((s) => (typeof s.name === "string" ? s.name : ""))
    .filter(Boolean);

  const formulaLines: string[] = [];
  const evaluated =
    evaluation?.evaluated && typeof evaluation.evaluated === "object"
      ? (evaluation.evaluated as Record<string, Record<string, unknown>>)
      : undefined;
  if (evaluated) {
    for (const [cellRef, entry] of Object.entries(evaluated)) {
      const formula = typeof entry?.formula === "string" ? entry.formula : "";
      const status = typeof entry?.status === "string" ? entry.status : "unknown";
      const reason = typeof entry?.reason === "string" ? entry.reason : "";
      const valueDisplay =
        entry?.value !== undefined && entry?.value !== null
          ? String(entry.value)
          : status === "blocked"
            ? "[blocked]"
            : "[uncalculated]";
      const detail = reason ? `${status}: ${reason}` : status;
      formulaLines.push(`- ${cellRef}: ${formula} => ${valueDisplay} (${detail})`);
    }
  }

  const sheetBlocks = sheets.map((sheet) => {
    const name = typeof sheet.name === "string" ? sheet.name : "Sheet";
    const rows = Array.isArray(sheet.rows) ? (sheet.rows as unknown[][]) : [];
    const rowLines = rows
      .slice(0, 60)
      .map((row, idx) => {
        if (!Array.isArray(row)) return "";
        const cells = row.map((v) => (v === null || v === undefined ? "" : String(v)));
        return cells.some(Boolean) ? `Row ${idx + 1}: ${cells.join(" | ")}` : "";
      })
      .filter(Boolean);
    return `### Sheet: ${name}\n${rowLines.join("\n") || "(empty sheet)"}`;
  });

  const sections = [`Workbook: ${fileName}`];
  if (formulaLines.length > 0) sections.push(`Calculated Formulas:\n${formulaLines.join("\n")}`);
  sections.push(sheetBlocks.length > 0 ? sheetBlocks.join("\n\n") : JSON.stringify(res, null, 2));

  const text = sections.join("\n\n").slice(0, 12000);
  const excerptSource = formulaLines[0] || text;
  return {
    text,
    warnings,
    citations: [
      {
        sourcePath: filePath,
        fileName,
        location: sheetNames.join(", ") || "workbook sheets",
        excerpt: excerptSource.slice(0, 220).replace(/\s+/g, " "),
      },
    ],
  };
}

export function extractPptxContextDetails(
  res: Record<string, unknown>,
  filePath: string,
  fileName: string,
): { text: string; warnings: string[]; citations: Citation[] } {
  const warnings = Array.from(new Set(collectWarnings(res.unsupportedWarnings)));
  const slides = Array.isArray(res.slides) ? (res.slides as Array<Record<string, unknown>>) : [];

  const slideLines = slides.map((slide, idx) => {
    const parts: string[] = [];
    if (typeof slide.title === "string" && slide.title.trim()) parts.push(slide.title.trim());
    if (Array.isArray(slide.textBoxes)) {
      for (const box of slide.textBoxes as Array<{ paragraphs?: unknown[] }>) {
        if (!Array.isArray(box?.paragraphs)) continue;
        for (const para of box.paragraphs) {
          if (typeof para === "string" && para.trim()) parts.push(para.trim());
        }
      }
    }
    if (Array.isArray(slide.texts)) {
      for (const t of slide.texts) {
        if (typeof t === "string" && t.trim()) parts.push(t.trim());
      }
    }
    if (Array.isArray(slide.tables)) {
      for (const tbl of slide.tables as Array<{ rows?: unknown[][] }>) {
        if (!Array.isArray(tbl?.rows)) continue;
        for (const row of tbl.rows) {
          if (!Array.isArray(row)) continue;
          const line = row.map((c) => String(c ?? "").trim()).filter(Boolean).join(" | ");
          if (line) parts.push(line);
        }
      }
    }
    if (typeof slide.notes === "string" && slide.notes.trim()) parts.push(`Notes: ${slide.notes.trim()}`);
    return `Slide ${idx + 1}: ${Array.from(new Set(parts)).join(" | ")}`;
  });

  const text = (slideLines.join("\n") || JSON.stringify(res, null, 2)).slice(0, 12000);
  return {
    text,
    warnings,
    citations: [
      {
        sourcePath: filePath,
        fileName,
        location: slides.length > 0 ? `slides 1-${slides.length}` : "slide deck",
        excerpt: text.slice(0, 220).replace(/\s+/g, " "),
      },
    ],
  };
}

export function extractOcrContextDetails(
  res: Record<string, unknown>,
  stdoutFallback: string,
  filePath: string,
  fileName: string,
  ext: string,
): { text: string; warnings: string[]; citations: Citation[] } {
  const warnings = Array.from(new Set(collectWarnings(res.unsupportedWarnings)));
  const pages = Array.isArray(res.pages) ? res.pages : [];
  const pageTexts = pages
    .map((p, idx) => {
      const pObj = p as { pageNumber?: number; text?: string };
      return `[Page ${pObj.pageNumber ?? idx + 1}]\n${pObj.text ?? ""}`;
    })
    .join("\n\n");

  const text = (
    typeof res.plainText === "string" && res.plainText
      ? res.plainText
      : typeof res.fullText === "string"
        ? res.fullText
        : typeof res.text === "string"
          ? res.text
          : pageTexts || stdoutFallback
  ).slice(0, 12000);

  const citations: Citation[] = [];
  if (Array.isArray(res.citations) && res.citations.length > 0) {
    for (const rawCit of res.citations.slice(0, 6)) {
      const c = rawCit as Partial<Citation>;
      citations.push({
        sourcePath: c.sourcePath ?? filePath,
        fileName: c.fileName ?? fileName,
        location: c.location ?? "page 1",
        excerpt: (c.excerpt ?? text.slice(0, 180)).replace(/\s+/g, " "),
      });
    }
  } else {
    citations.push({
      sourcePath: filePath,
      fileName,
      location: ext === ".pdf" ? "page 1" : "OCR scan page 1",
      excerpt: text.slice(0, 220).replace(/\s+/g, " "),
    });
  }
  return { text, warnings, citations };
}

export async function extractFileContextWithBridge(params: {
  requestId: string;
  filePath: string;
  bridge: AdapterBridge;
  backups: LocalBackupManager;
  getApprovedRoots: (filePath: string) => string[];
  ensurePythonGrant: (requestId: string, targetPath: string, readOnly: boolean) => Promise<void>;
}): Promise<ExtractedFileContext> {
  const { requestId, filePath, bridge, backups, getApprovedRoots, ensurePythonGrant } = params;
  const fileName = path.basename(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const fingerprint = backups.fingerprintFile(filePath);
  const warnings: string[] = [];
  const citations: Citation[] = [];
  let text = "";

  if (ext === ".docx") {
    const out = await bridge.runDocxCli(requestId, "word_read", getApprovedRoots(filePath), { path: filePath });
    const res = unwrapAdapterResult(out.json);
    if (out.ok && res) {
      const d = extractDocxContextDetails(res, out.stdout, filePath, fileName);
      text = d.text;
      warnings.push(...d.warnings);
      citations.push(...d.citations);
    } else {
      warnings.push(`Word document "${fileName}" queued with local metadata preview (${out.stderr || "Word adapter unavailable"}).`);
      text = `[Word document: ${fileName}]`;
      citations.push({ sourcePath: filePath, fileName, location: "file metadata", excerpt: fileName });
    }
  } else if (ext === ".xlsx") {
    await ensurePythonGrant(requestId, filePath, true);
    const out = await bridge.runPythonAdapter(requestId, "excel_read", { path: filePath });
    const res = unwrapAdapterResult(out.json);
    if (out.ok && res) {
      const d = extractExcelContextDetails(res, filePath, fileName);
      text = d.text;
      warnings.push(...d.warnings);
      citations.push(...d.citations);
    } else {
      warnings.push(`Spreadsheet "${fileName}" inspected with limited metadata.`);
      text = `[Excel workbook: ${fileName}]`;
    }
  } else if (ext === ".pptx") {
    await ensurePythonGrant(requestId, filePath, true);
    const out = await bridge.runPythonAdapter(requestId, "pptx_read", { path: filePath });
    const res = unwrapAdapterResult(out.json);
    if (out.ok && res) {
      const d = extractPptxContextDetails(res, filePath, fileName);
      text = d.text;
      warnings.push(...d.warnings);
      citations.push(...d.citations);
    } else {
      warnings.push(`Presentation "${fileName}" inspected with limited metadata.`);
      text = `[PowerPoint deck: ${fileName}]`;
    }
  } else if ([".pdf", ".png", ".jpg", ".jpeg", ".tif", ".tiff"].includes(ext)) {
    await ensurePythonGrant(requestId, filePath, true);
    const out = await bridge.runPythonAdapter(requestId, "docs_extract_and_ocr", {
      path: filePath,
      lang: "eng+fra",
      maxOcrPages: 10,
    });
    const res = unwrapAdapterResult(out.json);
    if (out.ok && res) {
      const d = extractOcrContextDetails(res, out.stdout, filePath, fileName, ext);
      text = d.text;
      warnings.push(...d.warnings);
      citations.push(...d.citations);
    } else {
      warnings.push(`Document "${fileName}" could not be extracted via Python OCR adapter (${out.stderr || "unavailable"}).`);
      text = `[Document: ${fileName}]`;
    }
  } else if (fs.existsSync(filePath)) {
    const raw = fs.readFileSync(filePath, "utf-8");
    text = raw.slice(0, 16000);
    const lines = text.split(/\r?\n/);
    citations.push({
      sourcePath: filePath,
      fileName,
      location: `lines 1-${Math.min(lines.length, 40)}`,
      excerpt: text.slice(0, 220).replace(/\s+/g, " "),
    });
  }

  return {
    filePath,
    fileName,
    extension: ext,
    text,
    citations,
    warnings: Array.from(new Set(warnings)),
    fingerprint,
  };
}

export function buildDocxCreateBlocks(contentText: string): Array<Record<string, unknown>> {
  const blocks = contentText
    .split(/\n{2,}/)
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((chunk) =>
      chunk.startsWith("### ")
        ? { kind: "heading", level: 2, text: chunk.slice(4) }
        : { kind: "paragraph", text: chunk },
    );
  return blocks.length > 0 ? blocks : [{ kind: "paragraph", text: contentText }];
}

export function buildPythonOfficeSpec(
  ext: string,
  title: string,
  contentText: string,
): Record<string, unknown> {
  const lines = contentText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 40);
  if (ext === ".xlsx") {
    return {
      sheets: [
        {
          name: "Summary",
          rows: [["Cocoon Summary", title], ...lines.map((line, idx) => [`Line ${idx + 1}`, line])],
        },
      ],
    };
  }
  return { slides: [{ title, bullets: lines.slice(0, 8) }] };
}
