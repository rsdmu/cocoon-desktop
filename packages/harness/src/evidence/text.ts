import type { Lang } from "../types.js";

/** Words of both languages, made comparable: accents, elisions, plurals and endings folded. */

const FR = new Set("le la les un une des du de et est sont ce cette ces mon ma mes votre vos notre nos au aux pour dans avec sur que qui quoi quand comment pourquoi je tu il elle nous vous ils elles pas ne plus moins ou par chez sans sous leur leurs son sa ses été être sera seront doit doivent peut peuvent merci bonjour courriel".split(" ").map((w) => fold(w)));
const EN = new Set("the a an and is are this that these those my your our to for in with on what who when how why i you he she we they not more less do does of it its by from at be been will must can should have has was were or if please thanks hello email".split(" "));
const OTHER_STOP = "me moi d l s t n qu c j m y en si as quel quelle quels quelles which there any some all tout tous toute toutes combien many much".split(" ");
const STOP = new Set([...FR, ...EN, ...OTHER_STOP]);

/** Accents, ligatures, curly apostrophes and capitals folded; offsets do not survive « œ ». */
export function fold(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’‘]/g, "'").replace(/œ/gi, "oe").toLowerCase();
}

export const words = (text: string): string[] => fold(text).match(/[a-z0-9]+/g) ?? [];

export function detect(text: string): Lang {
  let fr = (text.match(/[éèêàùçœ«]/gi) ?? []).length * 0.5;
  let en = 0;
  for (const word of words(text)) {
    if (FR.has(word)) fr += 1;
    if (EN.has(word)) en += 1;
  }
  return fr > en ? "fr" : "en";
}

const ENDINGS: Record<Lang, RegExp> = {
  en: /(?:ations?|ingly|edly|ings?|ments?|ness|ies|ied|ers?|ed|es|ly|s|e|y)$/,
  fr: /(?:issements?|issantes?|ations?|atrices?|ateurs?|ements?|euses?|eurs?|antes?|ants?|ees?|ives?|ifs?|aux|ales?|als?|ions?|ites?|ers?|ez|es|s|x|e|r)$/,
};

/** Light on purpose: five letters or fewer lose only their plural. */
export function stem(word: string, lang: Lang): string {
  if (/\d/.test(word) || word.length < 4) return word;
  if (word.length <= 5) return word.replace(/[sx]$/, "");
  const cut = word.replace(ENDINGS[lang], "");
  return (cut.length >= 4 ? cut : word.replace(/[sx]$/, "")).replace(/([b-df-hj-np-tv-z])\1$/, "$1");
}

/** The words that carry meaning, in the order written. */
export function contentWords(text: string): string[] {
  return words(text).filter((w) => (w.length > 1 || /\d/.test(w)) && !STOP.has(w));
}

const ABBREVIATION = /(?:^|[\s(«"])(?:M|MM|Mme|Mmes|Mlle|Mr|Mrs|Ms|Dr|Dre|Me|St|Ste|Prof|Jr|Sr|no|nos|No|p|pp|art|vs|env|tél|tel|ext|poste|approx|dept|Inc|Ltd|Ltée|Corp|cf|ex|e\.g|i\.e|[A-Z])\.$/;

/** Exact slices of the text, trimmed: a line break always ends a sentence. */
export function sentences(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    let start = 0;
    for (const match of line.matchAll(/(?<![.!?…])[.!?…]+(?:\s?»|["”’)\]])*(?:\s?\[\d+\])*(?=\s+(?!\[\d)["“«([\-–—]*\s?[\p{Lu}\d])/gu)) {
      const end = match.index + match[0].length;
      if (match[0] === "." && ABBREVIATION.test(line.slice(start, end))) continue;
      const piece = line.slice(start, end).trim();
      if (piece) out.push(piece);
      start = end;
    }
    const rest = line.slice(start).trim();
    if (rest) out.push(rest);
  }
  return out;
}

/** Tokens of a small model, estimated high on purpose: French costs more than English. */
export const tokens = (text: string): number => Math.ceil(text.length / 3.4);
