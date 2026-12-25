import type { LocalModel, SourceInput, Task, TaskInput, TaskKind } from "../types.js";
import { demandsOf } from "./demands.js";
import { continued } from "./followup.js";
import { pickKind, rankKinds } from "./kind.js";
import { askedLanguage, languageOf, outputLanguage, textOfInput } from "./language.js";
import { limitsOf, quotedIn } from "./limits.js";
import { countWords, fold, plain } from "./words.js";

const ON_A_TEXT: ReadonlySet<TaskKind> = new Set(["rewrite", "shorten", "simplify", "correct", "translate", "summary", "reply"]);
const SMALL: ReadonlySet<TaskKind> = new Set(["rewrite", "shorten", "simplify", "correct", "ask", "docqa", "email"]);

/** « Translate “see you soon” into French »: one text between marks, soon after the verb. */
const MARKED = /^([^«“"\n]{3,60})(?:«\s*([^«»]{2,600}?)\s*»|“([^“”]{2,600})”|"([^"\n]{2,600})")([^«“"\n]*)$/;
const ON_IT = /^(?:translat\w*|correct|proofread|fix|simplify|shorten|rephrase|reword|rewrite|summari[sz]e|make this|tradu\w*|corrige\w*|simplifi\w*|raccourci\w*|reformul\w*|reecri\w*|resume\w*|rend(?:s|ez) ce\w*)\b/;
/** « Rewrite it for “Maison Rouge” », « change the title to “Notice” »: these marks hold a name or a detail. */
const A_DETAIL = /\b(?:for|with|to|by|as|in|from|about|say|include|mention|add|pour|avec|par|a|comme|dans|sur|dire|inclu\w*|mentionn\w*|ajout\w*)$/;

function marked(request: string): { order: string; text: string } | null {
  const found = request.trim().match(MARKED);
  const order = found?.[1]!.replace(/[\s:]+$/, "") ?? "";
  if (!found || !ON_IT.test(plain(order)) || A_DETAIL.test(plain(order))) return null;
  return { order: `${order}${found[5]}`, text: (found[2] ?? found[3] ?? found[4])! };
}

/** « Correct this: … »: the pasted text is material, not part of the order. */
function unpasted(input: TaskInput, kind: TaskKind): TaskInput {
  if (input.sources.length || input.target || !ON_A_TEXT.has(kind)) return input;
  const given = (order: string, text: string): TaskInput => {
    const paragraphs = text.split(/\n+/).map((p) => p.trim()).filter(Boolean);
    const pasted: SourceInput = { id: "pasted", name: "", kind: "text", paragraphs };
    return { ...input, request: order, sources: [pasted] };
  };
  const quote = marked(input.request);
  if (quote) return given(quote.order, quote.text);
  const cut = input.request.match(/^([^\n]{3,240}?)(?::\s+|:?\s*\n+)([\s\S]+)$/);
  return cut?.[1] && cut[2] && countWords(cut[2]) >= 5 ? given(cut[1].trim(), cut[2]) : input;
}

function addressOf(request: string, fallback: Task["address"]): Task["address"] {
  const text = fold(request);
  if (/\b(?:vouvoie\w*|vouvoyer|vouvoiement)\b/.test(text)) return "vous";
  return /\b(?:tutoie\w*|tutoyer|tutoiement)\b/.test(text) ? "tu" : fallback;
}

function tierOf(kind: TaskKind, input: TaskInput, demands: Task["demands"]): Task["tier"] {
  const size = countWords(textOfInput(input));
  if (size > 1200 || ((kind === "letter" || kind === "report") && size > 400)) return "careful";
  return SMALL.has(kind) && size < 150 && demands.length <= 3 && !demands.some((d) => d.verb === "compute") ? "fast" : "normal";
}

let made = 0;

/** What the person wants, read by code. `sure` says when the model should be asked. */
export function understand(given: TaskInput): Task {
  const id = `task-${++made}`;
  // A text given between marks is new work, whatever was done before.
  const next = given.previous && !marked(given.request) ? continued(given, given.previous) : null;
  if (next && given.previous) {
    const { input, kind, demands, limits } = next;
    const same = kind === given.previous.kind && !given.target;
    const out = askedLanguage(given.request) ?? (same ? given.previous.out : outputLanguage({ ...input, request: given.request }, kind));
    return { id, kind, input, out, demands, limits, keep: [...new Set([...given.previous.keep, ...quotedIn(given.request)])], address: addressOf(given.request, given.previous.address), sure: 1, tier: tierOf(kind, input, demands) };
  }
  const { kind, sure } = pickKind(given);
  const input = unpasted({ ...given, previous: undefined }, kind);
  const demands = demandsOf(input.request);
  return { id, kind, input, out: outputLanguage(input, kind), demands, limits: limitsOf(input.request), keep: quotedIn(input.request), address: addressOf(input.request, "vous"), sure, tier: tierOf(kind, input, demands) };
}

const NAMES: Record<TaskKind, { en: string; fr: string }> = {
  rewrite: { en: "change a text", fr: "modifier un texte" },
  shorten: { en: "make a text shorter", fr: "raccourcir un texte" },
  simplify: { en: "make a text simpler", fr: "simplifier un texte" },
  correct: { en: "correct mistakes in a text", fr: "corriger les fautes d’un texte" },
  email: { en: "write an email", fr: "écrire un courriel" },
  reply: { en: "reply to a message", fr: "répondre à un message" },
  summary: { en: "sum up a text", fr: "résumer un texte" },
  docqa: { en: "find an answer in documents", fr: "trouver une réponse dans des documents" },
  translate: { en: "translate a text", fr: "traduire un texte" },
  letter: { en: "write a letter", fr: "écrire une lettre" },
  report: { en: "write a report or a note", fr: "écrire un rapport ou une note" },
  sheet: { en: "put formulas in a sheet", fr: "mettre des formules dans une feuille" },
  slides: { en: "write slides", fr: "écrire des diapositives" },
  ask: { en: "ask a general question", fr: "poser une question générale" },
};

/** One letter from the model, among the two or three kinds code hesitates between. */
export async function decideKind(task: Task, model: LocalModel, signal: AbortSignal): Promise<TaskKind> {
  const material = task.input.sources.length > 0 || task.input.target;
  const fallback: TaskKind[] = material ? [task.kind, "docqa", "rewrite", "summary"] : [task.kind, "ask", "email", "report"];
  const kinds = [...new Set([...rankKinds(task.input).map((r) => r.kind), ...fallback])].slice(0, 4);
  const lang = languageOf(task.input.request, task.input.ui);
  const letters = kinds.map((_, i) => String.fromCharCode(65 + i));
  const list = kinds.map((kind, i) => `${letters[i]}: ${NAMES[kind][lang]}`).join("\n");
  const content = lang === "fr" ? `Demande : ${task.input.request}\n\nQue veut la personne?\n${list}\nÉcrivez une seule lettre.` : `Request: ${task.input.request}\n\nWhat does the person want?\n${list}\nWrite one letter only.`;
  const parse = (text: string): string | undefined => letters.find((letter) => letter === text.trim());
  const answer = await model.generate({ messages: [{ role: "user", content }], kind: "choose", maxTokens: 4, shape: { grammar: `root ::= ${letters.map((l) => `"${l}"`).join(" | ")}`, parse, maxTokens: 4 }, signal });
  return kinds[letters.indexOf(parse(answer.text) ?? "")] ?? task.kind;
}
