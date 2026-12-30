import type { LocalModel, Task, TaskInput, TaskKind } from "../types.js";
import { addressOf } from "./address.js";
import { demandsOf } from "./demands.js";
import { continued } from "./followup.js";
import { pickKind, rankKinds } from "./kind.js";
import { askedLanguage, languageOf, outputLanguage, textOfInput } from "./language.js";
import { limitsOf, quotedIn } from "./limits.js";
import { marked, ON_A_TEXT, orderAlone, unpasted } from "./pasted.js";
import { countWords, plain } from "./words.js";

const SMALL: ReadonlySet<TaskKind> = new Set(["rewrite", "shorten", "simplify", "correct", "ask", "docqa", "email"]);

function tierOf(kind: TaskKind, input: TaskInput, demands: Task["demands"]): Task["tier"] {
  const size = countWords(textOfInput(input));
  if (size > 1200 || ((kind === "letter" || kind === "report") && size > 400)) return "careful";
  return SMALL.has(kind) && size < 150 && demands.length <= 3 && !demands.some((d) => d.verb === "compute") ? "fast" : "normal";
}

/** What stands between marks stays as it is, but in « fix the word “recieve” » it is the fault. */
const keptIn = (request: string): string[] =>
  /^(?:correct|fix|proofread|corrige\w*)\b(?!.*\b(?:keep|leave|garde\w*|laisse\w*|conserve\w*)\b)/.test(plain(request)) ? [] : quotedIn(request);

/** « Shorten this: please write a report… »: the order says what is done, and not the text that comes with it. */
function kindOf(given: TaskInput): { kind: TaskKind; sure: number } {
  const order = given.hint || given.target || given.sources.length ? null : orderAlone(given.request);
  const alone = order === null ? null : pickKind({ ...given, request: order });
  return alone && ON_A_TEXT.has(alone.kind) ? alone : pickKind(given);
}

let made = 0;

/** What the person wants, read by code. `sure` says when the model should be asked. */
export function understand(given: TaskInput): Task {
  const id = `task-${++made}`;
  // A text given between marks is new work, whatever was done before.
  const next = given.previous && !marked(given.request, true) ? continued(given, given.previous) : null;
  if (next && given.previous) {
    const { input, kind, demands, limits } = next;
    const same = kind === given.previous.kind && !given.target;
    const out = askedLanguage(given.request) ?? (same ? given.previous.out : outputLanguage({ ...input, request: given.request }, kind));
    return { id, kind, input, out, demands, limits, keep: [...new Set([...given.previous.keep, ...keptIn(given.request)])], address: addressOf(given.request, kind, textOfInput(input), given.previous.address), sure: 1, tier: tierOf(kind, input, demands) };
  }
  const { kind, sure } = kindOf(given);
  const input = unpasted({ ...given, previous: undefined }, kind);
  const demands = demandsOf(input.request);
  return { id, kind, input, out: outputLanguage(input, kind), demands, limits: limitsOf(input.request), keep: keptIn(input.request), address: addressOf(input.request, kind, textOfInput(input), "vous"), sure, tier: tierOf(kind, input, demands) };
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
