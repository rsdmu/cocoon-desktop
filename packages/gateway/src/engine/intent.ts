import { understand, type TaskKind } from "@cocoon/harness";
import type { Attachment, CanvasDoc, DocKind, Selection, TaskShortcut } from "@cocoon/shared";
import { fold } from "./language.js";

/**
 * What the person wants, decided by code: a small model is asked one simple thing at a time.
 * `send` and `upload` are never read from a document, only from the person's own words.
 */
export type Job =
  | "answer"
  | "write"
  | "edit_text"
  | "new_sheet"
  | "edit_sheet"
  | "new_slides"
  | "edit_slides"
  | "new_email"
  | "send"
  | "upload";

const POLITE = /^(?:(?:please|ok|okay|hi|hello|bonjour|cocoon|now|then|and|et|alors|maintenant|merci de|svp|s'il (?:te|vous) plait|(?:can|could|would|will) you|(?:peux|pourrais)[- ]tu|(?:pouvez|pourriez)[- ]vous|i (?:want|need|would like)(?: you)? to|je (?:veux|voudrais|souhaite)|j'aimerais|tu peux|vous pouvez)[\s,:.!]*)+/;

const SEND = /^(?:send|envoie|envoies|envoyez|envoyer|expedie[rz]?)\b/;
// « Send a note… » asks for a new one: only the French « à » may follow the verb.
const SEND_THIS = /^(?!send an? )(?:send|envoie|envoyez|envoyer|expedie[rz]?)(?:[- ](?:it|le|la|now|maintenant)|\s+(?:this|that|the|ce|cet|cette|le|la|mon|my)\s+(?:e-?mail|mail|message|courriel|reply|answer|reponse|draft|brouillon))?(?:[\s,]+(?:(?:now|maintenant|to|a|aux?|with|avec|from|depuis|using|via|please|svp|b?cc|cci|en copie|in copy|copie|copy)\b|\S+@).*)?[\s.!]*$/;
const UPLOAD = /^(?:upload|televerse[rz]?|depose[rz]?|(?:save|put|enregistre[rz]?|mets|mettez|envoie|envoyez|send)\b.*\b(?:to|on|in|into|sur|dans|vers|a) (?:(?:my|our|the|mon|notre|le|google|microsoft) ?)*(?:drive|onedrive|sharepoint)\b)/;

const QUESTION = /^(?:what|who|whom|whose|when|where|why|how|which|is|are|was|were|do|does|did|has|have|should|am|qui|que|qu'|quoi|quand|ou|pourquoi|comment|combien|quel|quelle|quels|quelles|lequel|laquelle|lesquels|lesquelles|est-ce|est-il|y a-t-il|a quoi|explain|explique[rz]?|summari[sz]e|sum up|resume[rz]?|find|cherche[rz]?|trouve[rz]?|compare[rz]?|list|liste[rz]?|tell|dis|dites|check|verifie[rz]?)\b/;
const SUMMARY = /^(?:make|give|write|do|fais|faites|donne[rz]?)(?:[- ]moi| me)?\s+(?:an?|un|une|the|le)\s+(?:\w+\s+)?(?:summary|resume)\b/;
const EDIT = /\b(?:rewrite|rephrase|reword|shorten|shorter|condense|expand|longer|improve|fix|correct|proofread|translate|simplify|simpler|clearer|friendlier|warmer|formal|polish|tighten|revise|clarify|smooth|change|replace|remove|delete|add|insert|edit|update|adjust|make (?:it|this|that|the)|turn (?:it|this)|reecri\w*|reformul\w*|raccourci\w*|court|courte|abreg\w*|allong\w*|developp\w*|amelior\w*|corrige\w*|revis(?:e[rz]?|ez)|resserr\w*|clarifi\w*|adouci\w*|traduis\w*|traduire|simplifi\w*|simple|clair|claire|change[rz]?|remplace[rz]?|supprime[rz]?|retire[rz]?|enleve[rz]?|ajoute[rz]?|insere[rz]?|modifie[rz]?|rends|rendez|mets|mettez|formel|formelle|chaleureu(?:x|se))\b/;
/** « … and tell me if it is safe to sign »: an opinion is asked for, wherever it stands in the request. */
const OPINION = /\b(?:tell (?:me|us)|let (?:me|us) know|dis[- ]moi|dites[- ]moi|(?:me|nous) dire|(?:i|we|i'd|we'd|i would|we would) (?:want|need|like) to know|(?:veux|voudrais|aimerais) savoir)\b/;
/** « Make this letter shorter » names what is there; « make a letter » does not. */
const CHANGE_THIS = /^(?:make|turn|rends|rendez|fais|faites) (?:this|that|the|my|ce|cet|cette|la|le|l'|ma|mon)\b/;
/** « Too long », said of the open text. */
const COMPLAINT = /^(?:(?:it|this|that|c')(?: is|'s|est)? ?)?(?:(?:much|way|a bit|a little|beaucoup|bien|un peu) )?(?:too|trop) \w+[\s.!]*$/;
const PAGE = /\b(?:one|two|1|2|une|deux)[- ]pages?\b/;
const MAKE = /\b(?:write|draft|compose|create|make|prepare|generate|build|redige\w*|ecris|ecrire|ecrivez|prepare[rz]?|cree[rz]?|creer|fais|faites|faire|genere[rz]?|compose[rz]?|monte[rz]?)\b/;
/** « I need a flyer… », « il me faut une lettre… »: the thing named first is asked for, as with « make a… ». */
const NEED = String.raw`(?:^|[.;:!,]\s*|\b(?:mais|but|so|donc|alors)\s+)(?:(?:i|we)(?:'d like| would like| need| want)|(?:j'ai|on a|nous avons|on aurait|j'aurais) besoin|il (?:me|nous) (?:faut|faudrait)|(?:ca|cela) (?:me|nous) (?:prend|prendrait|faut|faudrait)|(?:je|on|nous) (?:veux|veut|voulons|voudrais|voudrait))\s+`;
const COUNT = String.raw`(?:an?|some|\d+|two|three|four|five|six|seven|eight|une?|des|d'une?|de|d'|quelques|de quelques|deux|trois|quatre|cinq|sept|huit)\s*`;
/** At most three words between the count and the thing: « a summary of the report » asks for a summary. */
const DESCRIBED = String.raw`(?:(?!(?:of|for|from|about|on|in|with|and|to|de|du|des|pour|sur|dans|avec|et)\b)[\w'-]+\s+){0,3}`;
const naming = (things: RegExp, count = COUNT): RegExp => new RegExp(`${NEED}${count}${DESCRIBED}${things.source}`);
const REPLY = /\b(?:reply|respond|answer (?:this|the|that|to|him|her|them)|repond\w*|reponse)\b/;

const N_EMAIL = /\b(?:e-?mail|mail|courriel|courriels)\b/;
const N_SLIDES = /\b(?:slides?|slide ?show|deck|presentation|powerpoint|pptx?|diapos?|diapositives?|diaporama)\b/;
const N_SHEET = /\b(?:spreadsheet|excel|xlsx|sheet|workbook|budget|feuille de calcul|classeur|tableur|chiffrier)\b/;
const N_DOC = /\b(?:letter|memo|report|document|proposal|minutes|agenda|contract|policy|notice|article|summary document|word|docx|lettre|note de service|rapport|proposition|proces-verbal|ordre du jour|contrat|politique|avis|compte rendu)\b/;
/** What stands in rows and columns, when nothing says in which program. */
const N_TABLE = /\b(?:tables?|tableaux?|horaires?|schedules?|timetables?|rosters?|inventory|inventaires?|grids?|grilles?|trackers?)\b/;
const MAKE_TABLE = new RegExp(`${MAKE.source}(?:[- ](?:moi|nous|me|us))? ${COUNT}${DESCRIBED}${N_TABLE.source}`);
const NEED_SHEET = naming(new RegExp(`(?:${N_SHEET.source}|${N_TABLE.source})`), String.raw`(?:${COUNT}|(?:the|le|la|l'|mon|my|our|notre)\s*)`);
const NEED_DOC = naming(N_DOC);
const NEED_SLIDES = naming(N_SLIDES);
/** « Which one costs most? Put it in the file »: a question that ends in work on the file. */
const INTO_FILE = /\b(?:put|write|add|mets|mettez|mettre|inscri\w*|ecris|ecrivez|ajoute[rz]?)\b[^.?!]*\b(?:in|into|to|dans|au|a) (?:the|my|this|le|la|mon|ma|ce|cette) (?:\w+ )?(?:file|sheet|table|spreadsheet|fichier|feuille|tableau|classeur|tableur)\b/;
const NEW = /\b(?:new|another|nouveau|nouvelle|nouvel|autre)\b/;
const TOTAL = /\b(?:totals?|totaux|sums?|somme|sommes|subtotals?|sous-total|sous-totaux|average|averages|moyennes?|formulas?|formules?|calculate|calcule[rz]?|column|colonne|row|ligne|cell|cellule)\b/;

export interface IntentInput {
  text: string;
  shortcut?: TaskShortcut;
  selection?: Selection;
  doc: CanvasDoc | null;
  attachments: Attachment[];
}

export function plain(text: string): string {
  return fold(text).trim().replace(POLITE, "").trim();
}

/** A request that ends in « ? » or starts like one, once the politeness is off. */
function isQuestion(text: string): boolean {
  const t = plain(text);
  const opinion = t.search(OPINION);
  // « Shorten this and tell me what you removed » is first a change. « Révisez » may be either, so it does not count.
  if (opinion >= 0 && !EDIT.test(t.slice(0, opinion).replace(/\brevis\w*/g, "")) && !MAKE.test(t.slice(0, opinion))) return true;
  return QUESTION.test(t) || SUMMARY.test(t) || (/\?\s*$/.test(t) && t === fold(text).trim());
}

export function decideJob(input: IntentInput): Job {
  const t = plain(input.text);
  const kind: DocKind | null = input.doc?.content.kind ?? null;
  const file = !kind && input.attachments.length === 1 ? editableKind(input.attachments[0]!) : null;
  if ((kind ?? file) === "sheet" && INTO_FILE.test(t) && !UPLOAD.test(t)) return "edit_sheet";
  const question = isQuestion(input.text);
  const edits = EDIT.test(t);
  const makes = MAKE.test(t);
  // Read with its first words: « I need » is no politeness when a thing follows.
  const whole = fold(input.text).trim();

  if (UPLOAD.test(t)) return "upload";
  if (SEND.test(t) && SEND_THIS.test(t)) return "send";
  // « I need the budget by Friday. I want to know what is left »: the thing named comes before the question.
  const table = !kind && !N_DOC.test(t) && NEED_SHEET.test(whole);
  if (question && !table && !REPLY.test(t)) return "answer";
  if ((kind === "text" || kind === "email") && COMPLAINT.test(t)) return "edit_text";

  if (N_SLIDES.test(t) && (makes || !kind || NEED_SLIDES.test(whole)) && !(kind === "slides" && !NEW.test(t))) return "new_slides";
  if (REPLY.test(t) || (N_EMAIL.test(t) && (makes || SEND.test(t)) && !(kind === "email" && !NEW.test(t)))) return "new_email";
  if (N_SHEET.test(t) && makes && kind !== "sheet") return "new_sheet";
  // With a sheet attached, a table beside the data is worked out from the data itself.
  if (table || (!kind && !N_DOC.test(t) && MAKE_TABLE.test(t))) return file === "sheet" ? "edit_sheet" : "new_sheet";

  if (input.selection && (kind === "text" || kind === "email") && (edits || makes)) return "edit_text";
  if (file === "text" && edits && CHANGE_THIS.test(t)) return "edit_text";
  if (N_DOC.test(t) && (makes || (!kind && NEED_DOC.test(whole))) && !(edits && kind === "text")) return "write";

  if (kind === "sheet" && (edits || makes || TOTAL.test(t))) return "edit_sheet";
  if (kind === "slides" && (edits || makes)) return "edit_slides";
  if ((kind === "text" || kind === "email") && (edits || makes)) return "edit_text";

  // A PDF or a scan is never changed: its new version is a new document.
  if (kind === "source" && edits) return "write";

  switch (input.shortcut) {
    case "email":
      return "new_email";
    case "powerpoint":
      return "new_slides";
    case "excel":
      return "new_sheet";
    case "word":
      return kind === "text" ? "edit_text" : "write";
    case "documents":
      return "answer";
  }
  // « Translate this file » with nothing open: the file is opened on the left, then changed there.
  if (file === "sheet" && (edits || TOTAL.test(t))) return "edit_sheet";
  if (file === "slides" && edits) return "edit_slides";
  if (file === "text" && edits) return "edit_text";
  return makes ? "write" : "answer";
}

const CHANGES: ReadonlySet<TaskKind> = new Set(["rewrite", "shorten", "simplify", "correct", "translate"]);
const JOBS: Partial<Record<TaskKind, Job>> = { email: "new_email", reply: "new_email", letter: "write", report: "write", summary: "answer", docqa: "answer", ask: "answer", slides: "new_slides" };

/**
 * With a file attached and nothing open, the words are read once more, by the harness that will do
 * the work: « write to the team » is an email even when no one says « email ».
 */
export function jobWithFiles(job: Job, input: IntentInput, ui: "en" | "fr"): Job {
  if (input.doc || input.selection || input.shortcut || !input.attachments.length || !REREAD.has(job)) return job;
  const sources = input.attachments.map((a, i) => ({ id: `a${i}`, name: a.name, kind: "text" as const, paragraphs: [""] }));
  const t = plain(input.text);
  if (isQuestion(input.text) || (EDIT.test(t) && CHANGE_THIS.test(t)) || (job === "write" && PAGE.test(t))) return job;
  const { kind, sure } = understand({ request: input.text, ui, sources, today: "" });
  if (sure < UNSURE) return job;
  if (!CHANGES.has(kind)) return JOBS[kind] ?? job;
  const file = input.attachments.length === 1 ? editableKind(input.attachments[0]!) : null;
  if (file === "slides" || file === "sheet") return job;
  return file === "text" ? "edit_text" : "write";
}
/** Under this, the reading is a guess, and a guess does not replace a job. */
const UNSURE = 0.25;
const REREAD: ReadonlySet<Job> = new Set<Job>(["answer", "write", "edit_text", "new_email", "new_slides"]);

export function editableKind(attachment: Attachment): "text" | "sheet" | "slides" | null {
  if (attachment.kind !== "file" && attachment.kind !== "upload") return null;
  const ext = attachment.name.toLowerCase().split(".").pop() ?? "";
  if (["xlsx", "xlsm", "csv"].includes(ext)) return "sheet";
  if (ext === "pptx") return "slides";
  return ["docx", "txt", "md"].includes(ext) ? "text" : null;
}

const INSERT = /\b(?:add|insert|continue|append|ajoute[rz]?|insere[rz]?|continue[rz]?|poursui\w*)\b/;
const DELETE = /^(?:delete|remove|supprime[rz]?|retire[rz]?|enleve[rz]?|efface[rz]?)\s+(?:this|that|these|the selection|it|ce|cet|cette|ces|la selection|le|ca)?\s*(?:paragraphs?|passages?|sections?|blocks?|lines?|sentences?|text|paragraphes?|blocs?|lignes?|texte)?[\s.!]*$/;
const WHOLE = /\b(?:translate|proofread|simplify|shorten|shorter|condense|rewrite|rephrase|reword|improve|polish|correct|fix|formal|friendlier|warmer|clearer|simpler|longer|traduis\w*|traduire|corrige\w*|simplifi\w*|simple|raccourci\w*|court|courte|abreg\w*|condens\w*|reecri\w*|reformul\w*|amelior\w*|formel|formelle|clair|claire|chaleureu(?:x|se)|allong\w*)\b/;
const PART = /\b(?:first|second|third|last|paragraph|section|title|heading|sentence|intro\w*|conclusion|premier|premiere|deuxieme|troisieme|dernier|derniere|paragraphe|titre|phrase)\b/;

/** How a change to a text is asked of the model. */
export function editShape(text: string): "insert" | "delete" | "whole" | "points" {
  const t = plain(text);
  if (DELETE.test(t)) return "delete";
  if (INSERT.test(t)) return "insert";
  return WHOLE.test(t) && !PART.test(t) ? "whole" : "points";
}

const TOTAL_ONLY = /\b(?:please|add|insert|calculate|compute|make|put|give|show|me|us|the|an?|and|of|in|to|for|at|on|under|below|all|each|every|this|that|these|my|it|numbers?|amounts?|figures?|columns?|rows?|lines?|sheets?|tables?|files?|bottom|end|totals?|sums?|averages?|(?:s'il|svp|ajoute|insere|calcule|fai|met|donne|montre)(?:[rzs]|tes|tez)?|(?:te|vous) plait|moi|nous|les?|la|l'|des?|du|d'|une?|et|en|au|aux|a|sur|sous|pour|dans|chaque|tou(?:te)?s|ce(?:s|tte)?|mon|mes|ca|nombres?|montants?|chiffres?|colonnes?|lignes?|feuilles?|tableaux?|fichiers?|bas|fin|totaux|sommes?|moyennes?)(?![\w'])/g;

/** « Add the totals » and nothing else: code does it alone. « Sort it and add a total » is for the model. */
export const wantsTotals = (text: string): "SUM" | "AVERAGE" | null => {
  const t = plain(text);
  if (/[^\s.,;:!?-]/.test(t.replace(TOTAL_ONLY, " "))) return null;
  if (/\b(?:averages?|moyennes?)\b/.test(t)) return /\b(?:totals?|totaux|sums?|sommes?)\b/.test(t) ? null : "AVERAGE";
  return /\b(?:totals?|totaux|sums?|sommes?)\b/.test(t) ? "SUM" : null;
};
