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
