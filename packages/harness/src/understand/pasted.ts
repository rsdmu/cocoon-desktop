import type { SourceInput, TaskInput, TaskKind } from "../types.js";
import { countWords, fold, plain } from "./words.js";

export const ON_A_TEXT: ReadonlySet<TaskKind> = new Set(["rewrite", "shorten", "simplify", "correct", "translate", "summary", "reply"]);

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

const UNFILLED = /^([^«“"\n]{3,60}?)(?:«[\s.…]*»|[“"][\s.…]*[”"]|['‘][\s.…]*['’])([^«“"\n]*)$/;
/** « Translate », « corrige ce texte »: the verb, then the place of the text. Anything else may speak of the marks. */
const ITS_PLACE = new RegExp(
  `(?:${ON_IT.source}|^sum up\\b)(?:[ -]moi| for me)?(?: (?:this|these|the following|ceci|ce qui suit|cela|ca))?(?: (?:(?:ce|cet|cette|le|la) )?(?:text|sentence|paragraph|passage|message|email|note|texte|phrase|paragraphe|courriel)(?: suivante?)?)?$` +
    String.raw`|^(?:translat\w*|tradu\w*)(?: (?:this|ceci))? (?:into|to|in|en) \S+$`,
);
/** « Shorten it to: », « corrige ta réponse : »: the text is named, it is not the one between the marks. */
const NAMED = /\b(?:it|them|your|above|last|previous|ta|ton|tes|votre|vos|precedente?)\b|-l(?:e|a|es)\b|\b(?:ci-dessus|plus haut)\b/;
/** « … into French », « … en trois lignes, please »: how to do it, and no word of another text. */
const HOW = /^(?:[\s,]*(?:(?:into|to|in|en|as|for|pour|vers)(?: (?!(?:it|this|that|these|those|the|my|your|our|l[ea]s?|ce|cet|cette|mon|ma|mes|ton|ta|tes|votre|vos|notre|nos)\b)[^\s:]+){1,5}?|please|svp|stp|s'il (?:te|vous) plait))*\s*[.!?]*$/;

/** « Translate “ ” into French »: the text was to come between the marks, and nothing is there. */
export function leftUnfilled(request: string): boolean {
  const found = request.trim().match(UNFILLED);
  if (!found || found[2]!.length > 80) return false;
  const order = found[1]!.trim();
  const said = plain(order.replace(/[\s:]+$/, ""));
  const here = ITS_PLACE.test(said) || (order.endsWith(":") && ON_IT.test(said) && !A_DETAIL.test(said) && !NAMED.test(said));
  return here && HOW.test(fold(found[2]!));
}

const AFTER_ORDER = /^([^\n]{3,240}?)(?::\s+|:?\s*\n+)([\s\S]+)$/;

/** « Translate « make a table of the costs » into French »: the order alone, when the text to work on comes with it. */
export function orderAlone(request: string): string | null {
  const quote = marked(request, true);
  if (quote) return quote.order;
  const cut = request.trim().match(AFTER_ORDER);
  return cut?.[1] && cut[2] && ON_IT.test(plain(cut[1])) && countWords(cut[2]) >= 5 ? cut[1].trim() : null;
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
  const cut = input.request.match(AFTER_ORDER);
  if (cut?.[1] && cut[2] && countWords(cut[2]) >= 5) return given(cut[1].trim(), cut[2]);
  // « Is this sentence correct? « … » »: there is no other text to work on.
  const only = kind === "correct" && !ON_IT.test(plain(input.request)) ? [...input.request.matchAll(/[«“"]([^«»“”"]{2,640})[»”"]/g)] : [];
  return only.length === 1 && countWords(only[0]![1]!) >= 4 ? given(input.request.replace(only[0]![0], " ").trim(), only[0]![1]!.trim()) : input;
}
