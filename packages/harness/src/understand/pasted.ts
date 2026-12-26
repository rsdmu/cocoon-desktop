import type { SourceInput, TaskInput, TaskKind } from "../types.js";
import { countWords, plain } from "./words.js";

const ON_A_TEXT: ReadonlySet<TaskKind> = new Set(["rewrite", "shorten", "simplify", "correct", "translate", "summary", "reply"]);

/** « Translate “see you soon” into French »: one text between marks, soon after the verb. */
const MARKED = /^([^«“"\n]{3,60})(?:«([^«»]{2,640})»|“([^“”]{2,600})”|"([^"\n]{2,600})")([^«“"\n]*)$/;
export const ON_IT = /^(?:translat\w*|correct|proofread|fix|simplify|shorten|rephrase|reword|rewrite|summari[sz]e|make this|tradu\w*|corrige\w*|simplifi\w*|raccourci\w*|reformul\w*|reecri\w*|resume\w*|rend(?:s|ez) ce\w*)\b/;
/** « Rewrite it for “Maison Rouge” », « change the title to “Notice” »: these marks hold a name or a detail. */
const A_DETAIL = /\b(?:for|with|to|by|as|in|from|about|say|include|mention|add|pour|avec|par|a|comme|dans|sur|dire|inclu\w*|mentionn\w*|ajout\w*)$/;
/** « Fix the word “…” »: one word of a text that is somewhere else, when there is one. */
const ONE_WORD = /^(?:correct|fix|proofread|corrige\w*)\b.*\b(?:words?|mots?)$/;
/** « The book “…” », « le fichier « … » »: a title. */
const A_WORK = /\b(?:books?|novel|story|article|poem|play|film|movie|song|file|document|report|livre|roman|conte|article|poeme|piece|film|chanson|fichier|document|rapport)$/;
const SUMS_UP = /^(?:summari[sz]e|resume\w*)\b/;

/** A sentence, or eight words and more: not a title or an expression. */
const isText = (text: string): boolean => countWords(text) >= 8 || (countWords(text) >= 4 && /[.!?…]$/.test(text));

export function marked(request: string, again: boolean): { order: string; text: string } | null {
  const found = request.trim().match(MARKED);
  if (!found) return null;
  const order = found[1]!.replace(/[\s:]+$/, "");
  const text = (found[2]?.trim() ?? found[3] ?? found[4])!;
  const said = plain(order);
  if (!ON_IT.test(said) || A_DETAIL.test(said) || (again && ONE_WORD.test(said))) return null;
  // « … in my letter: I recieve your parcel »: the text comes after.
  if (/:\s/.test(found[5]!)) return null;
  if (/\.\w{2,5}$/.test(text) || ((SUMS_UP.test(said) || A_WORK.test(said)) && !isText(text))) return null;
  return { order: `${order}${found[5]}`, text };
}

const UNFILLED = /^([^«“"\n]{3,60})(?:«[\s.…]*»|“[\s.…]*”|"[\s.…]*")([^«“"\n]*)$/;

/** « Translate “ ” into French »: the text was to come between the marks, and nothing is there. */
export function leftUnfilled(request: string): boolean {
  const found = request.trim().match(UNFILLED);
  if (!found) return false;
  const said = plain(found[1]!.replace(/[\s:]+$/, ""));
  return ON_IT.test(said) && !A_DETAIL.test(said) && !/:\s/.test(found[2]!) && countWords(found[2]!) <= 8;
}

/** « Correct this: … »: the pasted text is material, not part of the order. */
export function unpasted(input: TaskInput, kind: TaskKind): TaskInput {
  if (input.sources.length || input.target || !ON_A_TEXT.has(kind)) return input;
  const given = (order: string, text: string): TaskInput => {
    const paragraphs = text.split(/\n+/).map((p) => p.trim()).filter(Boolean);
    const pasted: SourceInput = { id: "pasted", name: "", kind: "text", paragraphs };
    return { ...input, request: order, sources: [pasted] };
  };
  const quote = marked(input.request, false);
  if (quote) return given(quote.order, quote.text);
  const cut = input.request.match(/^([^\n]{3,240}?)(?::\s+|:?\s*\n+)([\s\S]+)$/);
  return cut?.[1] && cut[2] && countWords(cut[2]) >= 5 ? given(cut[1].trim(), cut[2]) : input;
}
