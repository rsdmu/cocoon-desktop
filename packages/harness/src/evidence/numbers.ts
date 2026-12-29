import type { Lang } from "../types.js";
import { fold } from "./text.js";

/** Numbers and dates as both languages write them, turned into one value. */

export const NUMBER = String.raw`\d{1,3}(?:[\u00a0\u202f ]\d{3})+(?!\d)(?:[.,]\d+)?|\d{1,3}(?:,\d{3})+(?!\d)(?:\.\d+)?|\d+(?:[.,]\d+)?`;

export function parseNumber(raw: string, lang: Lang): number {
  let text = raw.replace(/[\s\u00a0\u202f]/g, "").replace(/[−–]/g, "-");
  const thousands = /^-?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(text);
  // « 1,250 » is a thousand in English and one and a quarter in French.
  if (thousands && (lang === "en" || /,\d{3},|\./.test(text))) text = text.replace(/,/g, "");
  return Number(text.replace(",", "."));
}

/** No floating dust: 0.1 + 0.2 is 0.3. */
export const tidy = (n: number): number => Number(n.toFixed(6));

const SCALE: Array<[RegExp, number]> = [
  [/^(?:billions?|milliards?|g|b)$/, 1e9],
  [/^(?:millions?|m)$/, 1e6],
  [/^(?:thousand|mille|k)$/, 1e3],
];
export function scaleOf(word: string | undefined): number {
  if (!word) return 1;
  return SCALE.find(([re]) => re.test(fold(word)))?.[1] ?? 1;
}

export const MONTHS = String.raw`january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec|janvier|février|fevrier|mars|avril|mai|juin|juillet|août|aout|septembre|octobre|novembre|décembre|decembre|janv|févr|avr|juil|déc`;
const MONTH_START = ["jan", "fe", "mar", "a(?:pr|vr)", "ma[iy]", "ju(?:n|in)", "ju(?:l|il)", "a(?:ug|ou)", "sep", "oct", "nov", "dec"];
export const monthOf = (word: string): number => MONTH_START.findIndex((start) => new RegExp(`^${start}`).test(fold(word))) + 1;

export const WEEKDAYS = "mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|saturdays?|sundays?|lundis?|mardis?|mercredis?|jeudis?|vendredis?|samedis?|dimanches?";
const WEEKDAY_START = ["mon|lun", "tue|mar", "wed|mer", "thu|jeu", "fri|ven", "sat|sam", "sun|dim"];
export const weekdayOf = (word: string): number => WEEKDAY_START.findIndex((start) => new RegExp(`^(?:${start})`).test(fold(word))) + 1;

export const pad = (n: number): string => String(n).padStart(2, "0");

const SMALL: Record<string, number> = {};
"zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty".split("|").forEach((w, i) => (SMALL[w] = i));
"zero|un|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|dix-sept|dix-huit|dix-neuf|vingt".split("|").forEach((w, i) => (SMALL[w] = i));
Object.assign(SMALL, { thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, trente: 30, quarante: 40, cinquante: 50, soixante: 60, "soixante-dix": 70, "quatre-vingts": 80, "quatre-vingt": 80, "quatre-vingt-dix": 90 });
const HUNDREDS: Record<string, number> = { hundred: 100, cent: 100, cents: 100, thousand: 1000, mille: 1000 };

/** « twenty-five », « vingt et un », « deux cents »; undefined for « one » and « un », which are articles. */
export function wordNumber(text: string): number | undefined {
  const whole = fold(text).trim().replace(/\s+/g, " ");
  const parts = whole.split(" ");
  const last = HUNDREDS[parts.at(-1) ?? ""];
  if (last) {
    const head = parts.slice(0, -1).join(" ");
    const n = head === "" ? 1 : (SMALL[head] ?? undefined);
    return n === undefined ? undefined : n * last;
  }
  if (whole in SMALL) return SMALL[whole]! > 1 ? SMALL[whole] : undefined;
  const compound = /^(.+?)(?:-| et |-et-)([a-z]+)$/.exec(whole);
  const tens = compound && SMALL[compound[1]!];
  const unit = compound && SMALL[compound[2]!];
  return tens && unit && tens >= 20 && unit < 20 ? tens + unit : undefined;
}
const SPELLED = Object.keys(SMALL).filter((w) => SMALL[w]! > 1).sort((a, b) => b.length - a.length).join("|");
export const WORD_NUMBER = String.raw`(?:${SPELLED})(?:(?:-| et |-et-)(?:one|un|une|${SPELLED}))?(?:\s(?:hundred|thousand|cents?|mille))?`;

const OTHERS: Record<string, number> = {
  first: 1, second: 2, third: 3, fifth: 5, eighth: 8, ninth: 9, twelfth: 12, premier: 1, premiere: 1, une: 1, cinquieme: 5, neuvieme: 9, soixante: 60, septante: 70, nonante: 90,
  noon: 12, midi: 12, midnight: 12, minuit: 12, dozen: 12, douzaine: 12, dizaine: 10, quinzaine: 15, vingtaine: 20, trentaine: 30, cinquantaine: 50, centaine: 100, twice: 2, half: 30, moitie: 30, demi: 30, demie: 30, quarter: 15, quart: 15, vingts: 20,
};
const SCALES: Record<string, number> = { hundred: 100, hundreds: 100, cent: 100, cents: 100, thousand: 1e3, mille: 1e3, million: 1e6, millions: 1e6, billion: 1e9, milliard: 1e9, milliards: 1e9 };
/** « fourteenth », « twentieth », « quatrième »: the number they are made of. */
function valueOf(word: string): number | undefined {
  const root = word.replace(/(?:ieth|ieths)$/, "y").replace(/(?:ths?|iemes?)$/, "");
  return OTHERS[word] ?? SMALL[word] ?? (root === word ? undefined : (SMALL[root] ?? SMALL[`${root}e`]));
}

/** The numbers that stand in words. `parts`: each piece of them too. `runs`: whole, those that follow each other together. */
function inWords(text: string): { parts: Set<number>; runs: number[][] } {
  const out = new Set<number>();
  const runs: number[][] = [];
  let run: number[] = [];
  let [whole, part, before] = [0, 0, 0];
  let open = false;
  const close = (): void => {
    if (open) runs.push([...run, whole + part]);
    [whole, part, before, open, run] = [0, 0, 0, false, []];
  };
  for (const word of fold(text).match(/[a-z]+|\d+/g) ?? []) {
    if (open && /^(?:and|et)$/.test(word)) continue;
    const [scale, value] = [SCALES[word], /^\d/.test(word) ? Number(word) : valueOf(word)];
    if (scale === undefined && value === undefined) {
      close();
      continue;
    }
    if (scale === 100) part = (part || 1) * 100;
    else if (scale) [whole, part] = [whole + (part || 1) * scale, 0];
    else if (value === 20 && part % 100 === 4) part += 76;
    // « vingt et un », « soixante et onze », « dix-sept ».
    else if (!open || part % 100 === 0 || (part % 10 === 0 && value! < (part % 100 === 10 ? 10 : 20))) part += value!;
    // « twenty twenty-seven », « seven thirty »: another number begins.
    else {
      run.push(whole + part);
      [before, whole, part] = [whole + part, 0, value!];
    }
    open = true;
    out.add(whole + part).add(value ?? scale!);
    if (before && whole + part < 100) out.add(before * 100 + part);
  }
  close();
  return { parts: out, runs };
}

/**
 * Every number that a text said aloud may hold, in words: « mille deux cents », « the fifteenth », « half past seven ».
 * Read generously, each part of a number too: it serves to ask whether a figure may have been said, never which one.
 */
export function numbersSaid(text: string): Set<number> {
  const { parts: out } = inWords(text);
  if (/\b(?:quarter to|moins (?:le |un )?quart|trois quarts|three quarters)\b/.test(fold(text))) out.add(45);
  return out;
}

/** Words that count nothing here: « the two of them », « a second quote », « this quarter », « ten per cent », « un tapis neuf ». */
const NO_COUNT = new RegExp([
  String.raw`\b(?:the|these|those|all|other|les|ces|des|aux|nos|vos|leurs|tous|toutes) (?:two|deux)\b(?! (?:hundred|thousand|million|cents?|mille))`,
  String.raw`(?<!\b(?:${MONTHS}) (?:the )?)\b(?:seconde?|deuxieme)\b(?! (?:of )?(?:${MONTHS})\b)`,
  String.raw`\bquarters?\b(?! (?:past|to|after)\b)|(?<!\b(?:et|moins|moins le) )\bquarts?\b`,
  String.raw`\bp(?:er|our) ?cent\b`,
  String.raw`\bneufs?\b(?= *(?:$|[^a-z \d]| (?:et|pour|de|du|dans|au|avant|chez|a)\b))`,
].join("|"), "g");
/**
 * The numbers that a text gives in words, not in figures, to be found in what was said. Those that follow each other come together:
 * « twenty twenty-seven » is 2027, or 20 then 27. One is left out: it is an article as often as a number.
 */
export const numbersGiven = (text: string): number[][] =>
  inWords(fold(text).replace(NO_COUNT, " x ").replace(/\d+/g, " x ")).runs.map((run) => run.filter((n) => n > 1)).filter((run) => run.length);

const DAY = new RegExp(`\\b(?:${WEEKDAYS})\\b`, "gi");
const MONTH = /\b(?:January|February|March|April|May|June|July|August|September|October|November|December|[Jj]anvier|[Ff][ée]vrier|[Mm]ars|[Aa]vril|[Mm]ai|[Jj]uin|[Jj]uillet|[Aa]o[ûu]t|[Ss]eptembre|[Oo]ctobre|[Nn]ovembre|[Dd][ée]cembre)\b/g;
/** The days of the week and the months that a text names, the same in both languages. « may » alone is no month. */
export const daysSaid = (text: string): string[] => [...(text.match(DAY) ?? []).map((word) => `day ${weekdayOf(word)}`), ...(text.normalize("NFC").match(MONTH) ?? []).map((word) => `month ${monthOf(word)}`)];
