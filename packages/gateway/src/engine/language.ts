import { SMALL_WORDS } from "@cocoon/harness";

/** Small, fast text helpers shared by the engine. No model here. */

export const fold = (text: string): string =>
  text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’‘]/g, "'").toLowerCase();

export function words(text: string): string[] {
  return fold(text).match(/[a-z0-9]+/g) ?? [];
}

const STOP = new Set([...SMALL_WORDS.fr, ...SMALL_WORDS.en, ..."son d l s t n qu c j m if ou file document fichier".split(" ")]);

/** A list written by hand, for words and not their stems: « plan » is in it, « plans » too, « plane » is not. */
export const listOf = (list: string): ReadonlySet<string> => new Set(list.split(" ").flatMap((w) => [w, ...(w.length > 3 ? [w + (w.endsWith("au") ? "x" : "s")] : []), ...(w.length > 4 ? [w.replace(/s$/, "")] : [])]));

/** What a search should look for: the words that carry meaning, plurals folded. `besides`: words that say nothing here. */
export function keywords(text: string, ...besides: ReadonlySet<string>[]): string[] {
  return words(text)
    .filter((w) => w.length > 1 && ![STOP, ...besides].some((list) => list.has(w)))
    .map(stem);
}

/** One form for a word and its plural: « factures » and « facture », « boxes » and « box », « policies » and « policy ». */
export function stem(word: string): string {
  if (word.length < 4 || !"sxey".includes(word.at(-1)!)) return word;
  const one = word.replace(/(?<=ss|x|ch|sh)es$|(?<!s)s$|(?<=u)x$/, "").replace(/(?<=x)e$/, "").replace(/(?<=.{3})y$/, "ie");
  return one.length > 4 ? one.replace(/(?<!i)e$/, "") : one;
}
/** How the words of a stem begin: « policies » and « policy » do not hold the same. */
export const startsOf = (one: string): string[] => (one.endsWith("ie") ? [one, `${one.slice(0, -2)}y`] : [one]);
/** The words that may have this stem: a list written by hand holds words. */
export const formsOf = (one: string): string[] => startsOf(one).flatMap((start) => ["", "s", "es", "x", ...(/x$|.{4}/.test(start) ? ["e"] : [])].map((end) => start + end));

/** Tokens of a small model, estimated high on purpose: French costs more than English. */
export const tokens = (text: string): number => Math.ceil(text.length / 3.4);

export function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}
