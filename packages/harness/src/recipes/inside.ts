import { contentWords, detect, sentences, stem } from "../evidence/text.js";
import { countWords, fold } from "../understand/words.js";
import { LAST } from "./ending.js";

/**
 * One paragraph of an open letter, in other words. A small model asked for it writes a letter of its own around
 * it, or speaks of the text instead of giving it; that would stand in the middle of the letter of the person.
 */

/** « The revised text », « le texte fourni »: about the work, not in it. « The revised version of the contract » is in it. */
const TALKS = /\b(?:(?:original|revised|rewritten|provided|source|corrected) text|text (?:you |that was |was |is )?(?:provided|to (?:revise|rewrite|correct))|texte (?:original|fourni|reecrit|revise|reformule|corrige|demande)|no new information|aucune information ajoutee)\b/;
/** What stands in more than one line cannot be asked for in one. */
const IN_LINES = /\b(?:lists?|bullets?|numbered|steps|tables?|listes?|puces?|etapes|tableaux?|(?:two|three|several|short(?:er)?|deux|trois|plusieurs|courts?) (?:paragraphs?|paragraphes?))\b/;
const HELLO = /^(?:dear|hello|hi|hey|bonjour|bonsoir|madame|monsieur|chere?s?)\b[^,.!?:;]{0,40}[,!] +(?=\S)/;
const GOODBYE = new RegExp(`(?<=[.!?…]) +(?:${LAST})[ ,.!]*(?:\\[[^\\]]*\\][ .]*)?$`);
const ABOUT_THESE = /\b(?:greet\w*|hello|dear|bonjour|salutations?|clos(?:e|ing)|sign\w*|regards|formule)\b/;

/** Whether the new words take one line, as the old ones do. */
export const inOneLine = (text: string, request: string): boolean => !text.trim().includes("\n") && !IN_LINES.test(fold(request));

/** The new paragraph without the letter around it; null when it is no paragraph. */
export function inside(draft: string, text: string, request: string): string | null {
  const line = draft.trim().normalize("NFC");
  const [now, old, asked] = [fold(line), fold(text.trim()), fold(request)];
  const talk = TALKS.exec(now)?.[0];
  const order = asked.replace(/[\s.!]+$/, "");
  // « Madame, rends la lettre plus ferme. »: the order itself, in the place of the paragraph.
  const echo = countWords(order) > 4 && now.includes(order);
  if (!line || line.includes("\n") || echo || (talk && !old.includes(talk) && !asked.includes(talk))) return null;
  if (ABOUT_THESE.test(asked)) return line;
  // The folded text is as long as the other: the same places are cut.
  const from = HELLO.test(old) ? 0 : (HELLO.exec(now)?.[0].length ?? 0);
  const to = GOODBYE.test(old) ? line.length : (GOODBYE.exec(now)?.index ?? line.length);
  const kept = line.slice(from, to).trim();
  return from ? kept.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase()) : kept;
}

const ENDED = /[.!?…:][»"”’')\]\s]*$/;

/**
 * « Thank you for your understanding! » after each paragraph, a complaint of its own, half a sentence: a small model
 * asked for another tone adds them. Of the sentences that are too many, those that speak of nothing in the paragraph go.
 */
export function noMore(draft: string, text: string, request: string): string {
  const all = sentences(draft);
  if (ENDED.test(text)) while (all.length && !ENDED.test(all.at(-1)!)) all.pop();
  const lang = detect(text);
  const about = (words: string): string[] => contentWords(words).map((word) => stem(word, lang));
  const known = new Set([...about(text), ...about(request)]);
  let extra = ABOUT_THESE.test(fold(request)) ? 0 : all.length - sentences(text).length;
  return all.filter((one) => extra <= 0 || about(one).some((word) => known.has(word)) || (extra -= 1) < 0).join(" ");
}
