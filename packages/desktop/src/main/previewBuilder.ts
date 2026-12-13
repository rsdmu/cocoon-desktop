import path from "node:path";
import type {
  Citation,
  LocaleCode,
  PreviewArtifact,
  TaskRequest,
  TaskShortcut,
} from "@cocoon/shared";
import type { FileFingerprint } from "./localBackup.js";

export interface ExtractedFileContext {
  filePath: string;
  fileName: string;
  extension: string;
  text: string;
  citations: Citation[];
  warnings: string[];
  fingerprint: FileFingerprint | null;
}

export function inferShortcut(request: TaskRequest): TaskShortcut {
  if (request.shortcut) return request.shortcut;
  const firstExt = request.selectedFiles[0]
    ? path.extname(request.selectedFiles[0]).toLowerCase()
    : "";
  if (firstExt === ".docx") return "word";
  if (firstExt === ".xlsx" || firstExt === ".csv") return "excel";
  if (firstExt === ".pptx") return "powerpoint";
  if (firstExt === ".eml") return "email";
  if (/\b(email|mail|courriel|reply|répondre)\b/i.test(request.prompt)) return "email";
  if (/\b(excel|spreadsheet|budget|chiffrier|tableur)\b/i.test(request.prompt)) return "excel";
  if (/\b(slide|presentation|powerpoint|diapositive)\b/i.test(request.prompt)) return "powerpoint";
  if (/\b(word|letter|lettre|docx|report|rapport)\b/i.test(request.prompt)) return "word";
  return "documents";
}

export function parseSimpleEml(raw: string): {
  from: string;
  to: string;
  subject: string;
  body: string;
} {
  const splitIdx = raw.search(/\r?\n\r?\n/);
  const headerBlock = splitIdx >= 0 ? raw.slice(0, splitIdx) : raw;
  const body = splitIdx >= 0 ? raw.slice(splitIdx).trim() : "";
  const getHeader = (name: string): string => {
    const match = headerBlock.match(new RegExp(`^${name}:\\s*(.+)$`, "im"));
    return match ? match[1].trim() : "";
  };
  return {
    from: getHeader("From"),
    to: getHeader("To"),
    subject: getHeader("Subject"),
    body,
  };
}

export function formatEmlContent(
  draft: NonNullable<PreviewArtifact["emailDraft"]>,
): string {
  const lines = [
    `To: ${draft.to.join(", ") || "recipient@example.org"}`,
    ...(draft.cc.length > 0 ? [`Cc: ${draft.cc.join(", ")}`] : []),
    `Subject: ${draft.subject}`,
    `Date: ${new Date().toUTCString()}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "",
    draft.body,
    "",
  ];
  return lines.join("\r\n");
}

export function createUnifiedDiff(
  beforeText: string,
  afterText: string,
  fileName: string,
): string {
  const beforeLines = beforeText.split(/\r?\n/).slice(0, 60);
  const afterLines = afterText.split(/\r?\n/).slice(0, 60);
  const out = [`--- ${fileName} (current)`, `+++ ${fileName} (proposed)`];
  const maxLen = Math.max(beforeLines.length, afterLines.length);
  for (let i = 0; i < maxLen; i += 1) {
    const b = beforeLines[i];
    const a = afterLines[i];
    if (b === a) {
      if (b !== undefined) out.push(`  ${b}`);
    } else {
      if (b !== undefined) out.push(`- ${b}`);
      if (a !== undefined) out.push(`+ ${a}`);
    }
  }
  return out.join("\n");
}

function buildLocalFallbackSummary(
  locale: LocaleCode,
  prompt: string,
  contexts: ExtractedFileContext[],
): string {
  const isFr = locale === "fr";
  const header = isFr
    ? `Résultat préparé localement pour : ${prompt}`
    : `Locally prepared result for: ${prompt}`;

  if (contexts.length === 0) {
    return isFr
      ? `${header}\n\nAucun fichier n'était joint. Vous pouvez enregistrer ce brouillon ou joindre un fichier pour une analyse avec citations.`
      : `${header}\n\nNo files were attached. You can save this draft or attach files for cited review.`;
  }

  const sections = contexts.map((ctx) => {
    const snippet = ctx.text.slice(0, 900).trim();
    return `### ${ctx.fileName}\n${snippet}`;
  });

  return `${header}\n\n${sections.join("\n\n")}`;
}

export function buildPreviewArtifact(params: {
  request: TaskRequest;
  shortcut: TaskShortcut;
  contexts: ExtractedFileContext[];
  modelText: string | null;
  defaultOutputDir: string;
  canWritePath: (candidate: string) => boolean;
}): PreviewArtifact {
  const { request, shortcut, contexts, modelText, defaultOutputDir, canWritePath } =
    params;
  const isFr = request.locale === "fr";
  const citations = contexts.flatMap((c) => c.citations);
  const warnings = contexts.flatMap((c) => c.warnings);
  const outDir = request.outputDirectory ?? defaultOutputDir;
  const firstCtx = contexts[0];

  if (shortcut === "email") {
    const parsed =
      firstCtx && firstCtx.extension === ".eml"
        ? parseSimpleEml(firstCtx.text)
        : { from: "", to: "", subject: "", body: firstCtx?.text ?? "" };

    const replySubject = parsed.subject
      ? parsed.subject.startsWith("Re:")
        ? parsed.subject
        : `Re: ${parsed.subject}`
      : isFr
        ? "Réponse proposée"
        : "Draft reply";

    const draftBody =
      modelText ??
      (isFr
        ? `Bonjour,\n\nMerci pour votre message. Voici la réponse préparée localement selon votre demande (« ${request.prompt} »).\n\n${parsed.body ? `Points relevés :\n- ${parsed.body.slice(0, 320).replace(/\s+/g, " ")}\n\n` : ""}Cordialement,`
        : `Hello,\n\nThank you for reaching out. Here is a draft prepared locally based on your request ("${request.prompt}").\n\n${parsed.body ? `Key points from the original message:\n- ${parsed.body.slice(0, 320).replace(/\s+/g, " ")}\n\n` : ""}Best regards,`);

    const emlPath = path.join(outDir, `cocoon-email-draft-${Date.now()}.eml`);
    return {
      kind: "email",
      title: isFr ? "Aperçu du courriel" : "Email draft preview",
      summary: isFr
        ? "Brouillon préparé localement. Aucun courriel n'est envoyé sans votre approbation explicite."
        : "Draft prepared locally. No email is sent without your explicit approval.",
      contentText: draftBody,
      proposedOutputPath: emlPath,
      citations,
      unsupportedWarnings: warnings,
      emailDraft: {
        to: parsed.from ? [parsed.from] : [],
        cc: [],
        subject: replySubject,
        body: draftBody,
        emlPath,
      },
    };
  }

  const kindMap: Record<TaskShortcut, PreviewArtifact["kind"]> = {
    email: "email",
    word: "docx",
    excel: "xlsx",
    powerpoint: "pptx",
    documents: "search_results",
  };

  const extMap: Record<TaskShortcut, string> = {
    email: ".eml",
    word: ".docx",
    excel: ".xlsx",
    powerpoint: ".pptx",
    documents: ".md",
  };

  const baseName = firstCtx
    ? path.basename(firstCtx.fileName, firstCtx.extension)
    : "cocoon-document";
  const proposedOutputPath =
    firstCtx && canWritePath(firstCtx.filePath)
      ? firstCtx.filePath
      : path.join(outDir, `${baseName}-cocoon${extMap[shortcut]}`);

  const generatedText =
    modelText ??
    buildLocalFallbackSummary(request.locale, request.prompt, contexts);

  const diffText =
    firstCtx && firstCtx.text && !firstCtx.text.startsWith("[")
      ? createUnifiedDiff(firstCtx.text, generatedText, firstCtx.fileName)
      : undefined;

  return {
    kind: diffText ? "diff" : kindMap[shortcut],
    title: isFr
      ? `Aperçu — ${firstCtx?.fileName ?? "Nouveau document"}`
      : `Preview — ${firstCtx?.fileName ?? "New document"}`,
    summary: isFr
      ? "Aperçu non destructif généré localement. Vos fichiers originaux n'ont pas encore été modifiés."
      : "Non-destructive preview generated locally. Your original files have not been modified yet.",
    contentText: generatedText,
    diffText,
    proposedOutputPath,
    citations,
    unsupportedWarnings: warnings,
  };
}
