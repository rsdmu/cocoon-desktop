import { SMALL_WORDS } from "@cocoon/harness";

/** Small, fast text helpers shared by the engine. No model here. */

export const fold = (text: string): string =>
  text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’‘]/g, "'").toLowerCase();

export function words(text: string): string[] {
  return fold(text).match(/[a-z0-9]+/g) ?? [];
}

/** Words that Spanish, Portuguese, Italian or German have as well: they do not tell. */
const SHARED = new Set("a as de des en es et he in is la le les me mais mes no on or par per que qui sa se si so son sur te tu un use va we y do die war was hat man also".split(" "));
const tells = (word: string): boolean => !SHARED.has(word) && (SMALL_WORDS.fr.has(word) || SMALL_WORDS.en.has(word));

/** Whether a text of some length has almost none of the small words of English and French: it is in a third language, or a list of names. */
export function isElsewhere(text: string): boolean {
  const all = words(text);
  return all.length > 4 && all.filter(tells).length < all.length * 0.12;
}

const STOP = new Set([...SMALL_WORDS.fr, ...SMALL_WORDS.en, ..."son d l s t n qu c j m if ou file document fichier".split(" ")]);

/** What a search should look for: the words that carry meaning, plurals folded. */
export function keywords(text: string): string[] {
  return words(text)
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map(stem);
}

export const stem = (word: string): string => (word.length > 4 ? word.replace(/(es|s|x)$/, "") : word);

/** Tokens of a small model, estimated high on purpose: French costs more than English. */
export const tokens = (text: string): number => Math.ceil(text.length / 3.4);

export function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}
