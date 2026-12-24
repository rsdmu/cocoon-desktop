import type { LocaleCode } from "@cocoon/shared";

/** Small, fast text helpers shared by the engine. No model here. */

const FR = new Set("le la les un une des du de et est sont ce cette ces mon ma mes votre vos notre nos au aux pour dans avec sur que qui quoi quand comment pourquoi je tu il elle nous vous ils elles pas ne plus moins fais faites peux pouvez resume resumer ecris ecrivez redige redigez courriel lettre s'il merci bonjour ajoute ajoutez traduis traduisez corrige corrigez raccourcis raccourcir diapositives feuille".split(" "));
const EN = new Set("the a an and is are this that these those my your our to for in with on what who when how why i you he she we they not more less do does make can could please write draft summarize summarise email letter thanks hello add translate fix shorten shorter slides sheet of it".split(" "));

export const fold = (text: string): string =>
  text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’‘]/g, "'").toLowerCase();

export function words(text: string): string[] {
  return fold(text).match(/[a-z0-9]+/g) ?? [];
}

/** The language the person writes in; the setting decides when the words do not. */
export function languageOf(text: string, fallback: LocaleCode): LocaleCode {
  let fr = (text.match(/[éèêàùçœ]/gi) ?? []).length;
  let en = 0;
  for (const word of words(text)) {
    if (FR.has(word)) fr += 1;
    if (EN.has(word)) en += 1;
  }
  if (fr === en) return fallback;
  return fr > en ? "fr" : "en";
}

const STOP = new Set([...FR, ...EN, ..."me moi sa son ses leur d l s t n qu c j m y en ou or if si be was were has have from by as at file document fichier".split(" ")]);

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
