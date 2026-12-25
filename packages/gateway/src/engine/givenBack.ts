import { fold, keywords, words } from "./language.js";

/**
 * « Add that dogs stay out »: a small model likes to give the whole letter back with the line in it, and a word on
 * what it did. Put in the letter as it is, that would be the letter twice.
 */

const ENDED = /[.!?…][»"”)*_\s]*$/;
/** « This addition is placed near the start », « (Remarque : l’ajout a été intégré.) »: for nobody, unless the request says it too. */
const OF_THE_WORK = /\b(?:additions?|insertions?|inserted|integrated|requested|updated|original|text|ajouts?|integree?s?|inseree?s?|consignes?|remarque|texte)\b/;

const sentencesOf = (text: string): string[] =>
  text.split("\n").flatMap((line) => line.split(/(?<=[.!?…][»"”)*_]*)\s+(?=[\p{Lu}\d«“"*(])/u)).map((one) => one.replace(/^[\s>*_•-]+|[\s*_]+$/g, "")).filter(Boolean);
const keyOf = (sentence: string): string => words(sentence).join(" ");

/** What is new in a text given back whole, and the line of the old one it came after; null when it is not that text. */
export function onlyNew(old: string[], answer: string, request: string): { text: string; after: number | null } | null {
  const known = new Map(old.flatMap((line, i) => sentencesOf(line).map((one) => [keyOf(one), i] as const)));
  const parts = sentencesOf(answer).map((text) => ({ text, key: keyOf(text) }));
  const again = new Set(parts.filter(({ key }) => known.has(key)).map(({ key }) => key));
  if (!again.size || again.size < Math.min(2, known.size)) return null;
  let after: number | null = null;
  const fresh = parts.flatMap(({ text, key }) => {
    after = known.get(key) ?? after;
    const talk = OF_THE_WORK.exec(fold(text))?.[0];
    return known.has(key) || /:$/.test(text) || (talk && !fold(request).includes(talk)) ? [] : [{ text, key, after }];
  });
  const asked = new Set(keywords(request));
  const first = (...ways: Array<(text: string) => boolean>): typeof fresh => ways.map((way) => fresh.filter(({ text }) => way(text))).find((some) => some.length) ?? fresh;
  // What speaks of the request, then a sentence, and a title only when there is nothing else.
  const near = (text: string): boolean => keywords(text).some((word) => asked.has(word));
  const kept = first((text) => near(text) && ENDED.test(text), (text) => ENDED.test(text)).filter(({ key }, i, all) => !all.slice(0, i).some((one) => one.key.includes(key) || key.includes(one.key)));
  return { text: kept.map(({ text }) => text).join(" "), after: kept[0]?.after ?? null };
}
