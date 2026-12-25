import type { Demand, Limit, Task, TaskInput, TaskKind } from "../types.js";
import { demandsOf } from "./demands.js";
import { rankKinds } from "./kind.js";
import { askedLanguage, textOfInput } from "./language.js";
import { limitsOf } from "./limits.js";
import { countWords, plain } from "./words.js";

const NEW_WORK = /^(?:write|draft|compose|create|prepare|redige\w*|ecris|ecrivez|prepare\w*|cree\w*)\b.{0,30}\b(?:new|another|e-?mail|letter|report|slides|courriel|lettre|rapport|diapos?|nouve\w+|autre)\b/;
const SHORTER = /\b(?:shorter|shorten|too long|plus court\w*|raccourci\w*|trop long\w*)\b/;

export interface Continued { input: TaskInput; kind: TaskKind; demands: Demand[]; limits: Limit[] }

/**
 * « Shorter », « now in French », « add the date ». What was asked before still holds, and the
 * first facts stay the reference, so that errors do not pile up from turn to turn.
 */
export function continued(input: TaskInput, previous: Task): Continued | null {
  if (input.hint && input.hint !== previous.kind) return null;
  const text = plain(input.request);
  if (NEW_WORK.test(text) || countWords(text) > 80) return null;
  // Other files with a new act: this is another task.
  const sources = input.sources.length ? input.sources : previous.input.sources;
  const merged: TaskInput = { ...input, sources, terms: input.terms ?? previous.input.terms, tone: input.tone ?? previous.input.tone, previous: undefined };
  const best = rankKinds({ ...merged, target: undefined })[0];
  const fresh = demandsOf(input.request, previous.demands.length + 1);
  const limits = limitsOf(input.request);
  const asksDocuments = best?.kind === "docqa" || best?.kind === "ask";
  if (asksDocuments) return { input: merged, kind: sources.length ? "docqa" : "ask", demands: demandsOf(input.request), limits };

  if (input.target) {
    const kind: TaskKind = SHORTER.test(text) ? "shorten" : best?.kind === "translate" || askedLanguage(input.request) ? "translate" : best && ["simplify", "correct"].includes(best.kind) ? best.kind : "rewrite";
    if (kind === "shorten" && !limits.some((l) => l.of === "words")) limits.push({ of: "words", max: Math.max(12, Math.round(countWords(textOfInput(input)) * 0.6)) });
    // « Shorter » is about the open text alone: with a file of before beside it, words of that file end up in the letter.
    return { input: kind === "rewrite" ? merged : { ...merged, sources: input.sources }, kind, demands: demandsOf(input.request), limits };
  }
  // Without the text itself, the same work is done again with one more demand. A layout asked anew replaces the old one.
  const kept = previous.limits.filter((old) => old.of === "subject" || !limits.some((l) => l.of !== "subject"));
  return { input: { ...merged, request: `${previous.input.request}\n${input.request}` }, kind: previous.kind, demands: [...previous.demands, ...fresh], limits: [...kept, ...limits] };
}
