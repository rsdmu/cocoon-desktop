import { recalculate } from "@cocoon/shared";

/** Calculations of a slide that a model wrote badly, and a result that it wrote twice. */

/** « 1 845,50 + 620 » and « 1,845.50+620 » as a formula: the marks of people are not those of a sheet. */
export const bare = (formula: string): string => {
  const tight = formula.replace(/[$€]/g, "").replace(/(\d)[\s\u00a0\u202f](?=\d{3}(?!\d))/g, "$1").replace(/[×✕]/g, "*").replace(/÷/g, "/").replace(/[−–]/g, "-");
  return `=${tight.replace(/(\d),(?=\d{3}(?!\d))/g, "$1").replace(/(\d),(?=\d)/g, "$1.")}`;
};

/** A calculation of numbers, or null when it holds anything else or does not work out. */
export function worked(formula: string): number | null {
  if (!/^=[\d\s.()+*/%-]+$/.test(formula)) return null;
  const [sheet] = recalculate([{ id: "x", name: "x", charts: [], rows: [[{ value: null, formula }]] }]);
  const value = sheet!.rows[0]![0]!.value;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

const NUMBER = String.raw`\d(?:[\d.,]*\d)?(?:[\s\u00a0\u202f]\d{3}(?!\d))*(?:[.,]\d+)?`;
const TERM = String.raw`\(*(?:${NUMBER})\)*`;
/** « 0.15*100}% »: the first brace was forgotten. */
const NOT_OPENED = new RegExp(String.raw`^((?:[^{}]|\{[^{}]*\})*?)(?<![\d.,)\s]\s?[-+*×/÷]\s?)(?<![\d.,(])(${TERM}(?:\s?[-+*×/÷]\s?${TERM})+)\s?\}`);
/** « {0.15*100}% »: the sign was. */
const NOT_SAID = new RegExp(String.raw`\{\s?(?=(${TERM}\s?[-+*×/÷][^{}=\p{L}]*)\})`, "gu");
/** « Ages {6-12} », « 24/12} », « {10×15} cm »: without « = », only a star says that there is something to work out. */
const isSum = (words: string): boolean => words.includes("*");
/** « $9,875, or {=9875/38148* »: the last one was. */
const NOT_CLOSED = /([,;:(]?\s?(?:\b(?:or|ou|soit)\s)?)\{\s?=([^{}|]*)$/;
/** « 0.15*100% » is 15 %. « 0.25 × 100% = 25% » shows how it is done. */
const SHARE = /(?<![\d.,*×/÷{=(+-]\s?)(0?\.\d+)\s?[*×]\s?100(?=\s?%(?!\s?[=≈]))/g;

/** Braces that are missing are put back; what cannot be worked out goes. */
export function mended(text: string): string {
  return text
    .replace(NOT_SAID, (all, sum: string) => (isSum(sum) ? "{=" : all))
    .replace(NOT_OPENED, (all, before: string, sum: string) => (isSum(sum) ? `${before}{=${sum}}` : all))
    .replace(NOT_CLOSED, (_, before: string, formula: string) => {
      const sum = formula.replace(/[\s%]+$/, "");
      return worked(bare(sum)) === null ? "" : `${before}{=${sum}}${formula.slice(sum.length)}`;
    })
    .replace(SHARE, "{=$1*100}");
}

const RATIO = /\{\s?=\s?\(?([\d.]+)\s?\/\s?([\d.]+)\)?\s?\*\s?100\s?(-\s?1\s?)?\}(?=\s?%)/g;
const GREW_BY = /(?<!\p{L})(?:growth|increase|rise|up|hausse|augmentation|croissance|progression)(?:\s(?:of|by|de))?\s?:?\s?$/iu;
/** « Augmentation du loyer : ». « Increase: 115% of last year » is a level. */
const WHAT_GREW = /(?<!\p{L})(?:growth|increase|rise|hausse|augmentation|croissance|progression)\s(?:(?:of|in|de|du|des)\s|d[’'])[^\d:;,.{}|\n]{1,30}:\s?$/iu;
const LEVEL = /^\s?%\s(?:(?:of|de|du|des)\s|d[’'])/iu;
const MORE = /^\s?%\s(?:growth|more|increase|higher|de plus|de hausse|de croissance|d[’']augmentation)(?!\p{L})/iu;

/** « Growth of {=214/186*100}% »: what it grew by is 15 %, and what it grew to is 115 %. « *100-1 » takes the 1 from the wrong place. */
export function grown(text: string): string {
  return text.replace(RATIO, (all, now: string, then: string, less: string | undefined, at: number) => {
    const [before, after] = [text.slice(Math.max(0, at - 60), at), text.slice(at + all.length, at + all.length + 30)];
    const isGrowth = MORE.test(after) || (/:\s?$/.test(before) && LEVEL.test(after) ? false : GREW_BY.test(before) || WHAT_GREW.test(before));
    const [a, b] = [Number(now), Number(then)];
    return less || (isGrowth && a > b && a < 2 * b) ? `{=(${now}/${then}-1)*100}` : all;
  });
}

/** « {=30/200}={=0.15*100}% »: a share and its hundredths, worked out both. */
const SAME_SHARE = new RegExp(String.raw`(?:(?<![\d.,]|[-+*×/÷=≈]\s?)(${NUMBER})|(?<![=≈]\s?)\{\s?=([^{}]+)\})\s?[=≈]\s?(\{\s?=([^{}]+)\}(?=\s?%))`, "g");
/** « 0.25 = 25% » is a lesson when a person could have written it, and one figure when a calculation gave it. */
export const oneShare = (text: string): string => text.replace(SAME_SHARE, (all, figure: string | undefined, sum: string, kept: string, hundredths: string) => {
  const [share, whole] = [worked(bare(figure ?? sum)), worked(bare(hundredths))];
  return share !== null && whole !== null && Math.abs(share * 100 - whole) < 0.5 ? kept : all;
});

const FIGURE = String.raw`\$?${NUMBER}(?:[\s\u00a0\u202f]?[%$])?`;
const PAIR = new RegExp(String.raw`(?<![\d.,]|[-+*×/÷]\s?\$?)(${FIGURE})\s?[=≈]\s?(${FIGURE})(?![\d%$]|[.,]\d|\s?[-+*×/÷=])`, "g");
/** « Total 265 = $265 »; « Zone 3 = $3 » is a price. */
const ALONE = /(?:^|[|\n]|(?<!\p{L})(?:totale?|sum|somme|cost|co[uû]t|amount|montant)\s?:?)\s*$/iu;

/** « 61.2%=61.2% », « 265 = $265 »: one figure, and it is written once. */
export function writtenOnce(text: string): string {
  return text.replace(PAIR, (all, one: string, other: string, at: number) => {
    const [mark, otherMark] = [one, other].map((figure) => /[%$]/.exec(figure)?.[0]);
    const [a, b] = [one, other].map((figure) => worked(bare(figure.replace("%", ""))));
    if (a == null || b == null || Math.abs(a - b) > 1e-9 || (!mark && !otherMark)) return all;
    if (mark === otherMark) return one;
    // A count and the same share are two things: « 40 = 40% ».
    if ((mark ?? otherMark) !== "$" || (mark && otherMark) || !ALONE.test(text.slice(Math.max(0, at - 30), at))) return all;
    // « $20 = 20 tickets »
    if (!otherMark && /^\s?\p{L}/u.test(text.slice(at + all.length, at + all.length + 2))) return all;
    return mark ? one : other;
  });
}
