import { fold } from "./text.js";

/** Accents and apostrophes off: « nacceptons » and « n’acceptons » are one word, « dont » and « don’t » too. */
const wordsOf = (text: string): string[] => fold(text).replace(/(?<=\p{L})['’](?=\p{L})/gu, "").match(/\p{L}+/gu) ?? [];

const NOT = /^(?:not|never|no|none|nor|neither|nothing|nobody|nowhere|without|cannot|cant|wont|aint|(?:do|does|did|is|are|was|were|would|could|should|must|has|have|had|need|might)nt|pas|jamais|aucune?s?|rien|sans|ni|non|guere)$/;
/** « Dosent », « dont no him », « mon non est Luc »: a word badly written, and no « not ». */
const MEANT: ReadonlyArray<[RegExp, RegExp]> = [[/^no$/, /^know$/], [/^non$/, /^nom$/], [/^sans$/, /^sen$/], [/^ni$/, /^ny$/]];

/** One letter too many, missing or wrong, or two in the wrong order. */
function near(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let from = 0;
  while (from < a.length && a[from] === b[from]) from += 1;
  let end = 0;
  while (end < a.length - from && end < b.length - from && a.at(-1 - end) === b.at(-1 - end)) end += 1;
  const [x, y] = [a.slice(from, a.length - end), b.slice(from, b.length - end)];
  return Math.max(x.length, y.length) <= 1 || (x.length === 2 && x === [...y].reverse().join(""));
}

/** « Now » and « note » are words of their own: « I can now come » is not « I can not come ». */
const A_WORD = /^(?:now|note|nor|par|pan|rein|son|dans|on|so|do)$/;

/** Whether one text says « not » where the other does not: whatever else was put right, that is no correction. */
export function turnsNot(before: string, after: string): boolean {
  const [a, b] = [wordsOf(before), wordsOf(after)];
  const [inA, inB] = [new Set(a), new Set(b)];
  const meant = a.filter((word) => !(NOT.test(word) && !inB.has(word) && MEANT.some(([wrong, right]) => wrong.test(word) && b.some((one) => right.test(one) && !inA.has(one)))));
  const [had, has] = [meant.filter((word) => NOT.test(word)), b.filter((word) => NOT.test(word))];
  // « He don't know nothing » loses one of two, and still says « not ».
  if (had.length > has.length) return has.length === 0 || had.length - has.length > 1 || !had.some((word) => /nt$|^not$/.test(word));
  if (had.length < has.length) {
    const wrong = a.filter((word) => !inB.has(word) && !NOT.test(word) && !A_WORD.test(word));
    const gained = has.filter((word) => !inA.has(word));
    return gained.filter((word) => !wrong.some((one) => near(one, word) || MEANT.some(([no, other]) => no.test(word) && other.test(one)))).length > 0 || gained.length === 0;
  }
  // « Nous ne voulons plus » without its « ne » asks for more.
  const lost = (inA.has("ne") && !inB.has("ne") && !b.some((word) => word.startsWith("n") && inA.has(word.slice(1)))) || a.some((word) => word.startsWith("n") && !inB.has(word) && inB.has(word.slice(1)) && !inA.has(word.slice(1)));
  return lost && has.length === 0;
}
