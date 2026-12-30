import type { Fact, FactKind, Lang, Quantity } from "../types.js";
import { dottedHours } from "./hours.js";
import { statements } from "./statements.js";
import { MONTHS, NUMBER, WEEKDAYS, WORD_NUMBER, monthOf, pad, parseNumber, scaleOf, tidy, weekdayOf, wordNumber } from "./numbers.js";
import { contentWords, fold, sentences } from "./text.js";

interface Found { kind: FactKind; key: string; value?: Quantity; certain?: boolean }
interface Rule { re: RegExp; read(m: RegExpExecArray, lang: Lang, before: string): Found | Found[] | null }

const L = String.raw`(?<![\p{L}\d])`;
const R = String.raw`(?![\p{L}\d])`;
const S = String.raw`[\s\u00a0\u202f]`;
const rx = (source: string): RegExp => new RegExp(source, "giu");

/* ───────── Dates and times ───────── */

const dateKey = (month: number, day?: string, year?: string): string | null => {
  const d = day ? Number(day) : undefined;
  if (!month || (d !== undefined && (d < 1 || d > 31))) return null;
  return `date:${year ?? "-"}-${pad(month)}${d ? `-${pad(d)}` : ""}`;
};
const date = (month: number, day?: string, year?: string): Found | null => {
  const key = dateKey(month, day, year);
  return key ? { kind: "date", key } : null;
};

function slashDate(m: RegExpExecArray): Found | null {
  const [a, b] = [Number(m[1]), Number(m[2])];
  const year = m[3]!.length === 2 ? `20${m[3]}` : m[3]!;
  if (a > 12 && b <= 12) return date(b, m[1], year);
  if (b > 12 && a <= 12) return date(a, m[2], year);
  if (a === b) return date(a, m[1], year);
  // 03/04/2026 may be March or April: kept as written, never guessed.
  return a <= 12 && b <= 12 ? { kind: "date", key: `date:?${a}/${b}/${year}`, certain: false } : null;
}

function clock(hour: string, minute = "00", half = ""): Found | null {
  let h = Number(hour);
  if (h > 24 || Number(minute) > 59) return null;
  if (/^p/i.test(half) && h < 12) h += 12;
  if (/^a/i.test(half) && h === 12) h = 0;
  return { kind: "time", key: `time:${pad(h % 24)}:${minute}` };
}

const HALF = String.raw`(a\.?m\.?|p\.?m\.?)(?![\p{L}\d])`;
const YEAR = String.raw`((?:19|20)\d\d)(?!\d)`;
const dates: Rule[] = [
  { re: rx(`${L}${YEAR}-(\\d\\d)-(\\d\\d)${R}`), read: (m) => date(Number(m[2]), m[3], m[1]) },
  { re: rx(`${L}(\\d{1,2})[/.-](\\d{1,2})[/.-](\\d{4}|\\d{2})${R}`), read: slashDate },
  { re: rx(`${L}(${MONTHS})\\.?${S}+(\\d{1,2})(?:st|nd|rd|th)?(?!\\d|[.,]\\d|:)(?:,?${S}+${YEAR})?`), read: (m) => date(monthOf(m[1]!), m[2], m[3]) },
  { re: rx(`${L}(\\d{1,2})(?:er|st|nd|rd|th)?${S}+(?:of${S}+)?(${MONTHS})${R}\\.?(?:,?${S}+${YEAR})?`), read: (m) => date(monthOf(m[2]!), m[1], m[3]) },
  { re: rx(`${L}(${MONTHS})${R}\\.?${S}+${YEAR}`), read: (m) => date(monthOf(m[1]!), undefined, m[2]) },
  { re: rx(`${L}(${WEEKDAYS})${R}`), read: (m) => ({ kind: "date", key: `date:day${weekdayOf(m[1]!)}` }) },
];
/** A number beside the hour that it may be: neither reading blocks the other. */
const maybe = (time: Found | null, n: number): Found[] | null => time && [{ ...time, certain: false }, { kind: "number", key: `number:${n}`, value: { n }, certain: false }];
const times: Rule[] = [
  // « 4 in the afternoon » is an hour, or four people.
  { re: rx(`${L}(1[0-2]|[1-9])(?:[.:]([0-5]\\d))?(?:${S}+o['’]clock)?${S}+(?:in${S}+the|at)${S}+(morning|afternoon|evening|night)${R}`), read: (m) => maybe(clock(m[1]!, m[2], /^m/i.test(m[3]!) ? "a" : "p"), Number(m[2] ? `${m[1]}.${m[2]}` : m[1])) },
  { re: rx(`${L}(1[0-2]|[1-9])${S}?h(?:${S}?([0-5]\\d))?${S}+(?:du${S}+(matin|soir)|de${S}+l['’](après-midi|apres-midi))${R}`), read: (m) => clock(m[1]!, m[2], m[3]?.toLowerCase() === "matin" ? "a" : "p") },
  { re: rx(`${L}(\\d{1,2})\\.([0-5]\\d)(?![\\d.,]*\\d)`), read: (m, lang) => (lang === "en" && dottedHours(m.input).some(({ index }) => index === m.index) ? maybe(clock(m[1]!, m[2]), Number(m[0])) : null) },
  { re: rx(`${L}(\\d{1,2}):(\\d\\d)(?:${S}*${HALF})?(?!\\d|:)`), read: (m) => clock(m[1]!, m[2], m[3]) },
  { re: rx(`${L}(\\d{1,2})${S}*${HALF}`), read: (m) => clock(m[1]!, "00", m[2]) },
  { re: rx(`${L}(\\d{1,2})(?=${S}*(?:-|–|to|and)${S}*\\d{1,2}(?::\\d\\d)?${S}*${HALF})`), read: (m) => clock(m[1]!, "00", m[2]) },
  { re: rx(`${L}(\\d{1,2})${S}?h${S}?(\\d\\d)${R}`), read: (m) => clock(m[1]!, m[2]) },
  {
    // « à 9 h » is a time, « 9 h de travail » a length.
    re: rx(`${L}(\\d{1,2})${S}?(?:h|heures?)${R}`),
    read: (m, _lang, before) => {
      const n = Number(m[1]);
      const lasts: Found = { kind: "quantity", key: `quantity:h:${n}`, value: { n, unit: "h" } };
      const time = clock(m[1]!);
      if (!time || /^[\s\u00a0\u202f]*(?:de|par|d['’])[\s\u00a0\u202f]?\p{L}/u.test(m.input.slice(m.index + m[0].length))) return lasts;
      if (/(?:^|[\s'(])(?:a|des|vers|avant|apres|jusqu'a)[\s*_]*$/.test(fold(before))) return time;
      // « 9 h » alone may be either: both readings stand, and neither blocks.
      return [{ ...time, certain: false }, { ...lasts, certain: false }];
    },
  },
  { re: rx(`${L}(noon|midi|midnight|minuit)${R}`), read: (m) => clock(/^(?:noon|midi)$/i.test(m[1]!) ? "12" : "0") },
];

/* ───────── Contacts, codes, places ───────── */

const STREET = "street|st|avenue|ave|road|rd|boulevard|blvd|drive|lane|court|way|highway";
const contacts: Rule[] = [
  { re: /(?<![\w.+-])[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){1,6}/gu, read: (m) => ({ kind: "email", key: `email:${m[0].toLowerCase()}` }) },
  { re: /(?:https?:\/\/|www\.)[^\s<>"»)\]]+[^\s<>"»)\].,;:!?]/giu, read: (m) => ({ kind: "url", key: `url:${m[0].toLowerCase().replace(/^https?:\/\/|\/$/g, "")}` }) },
  { re: /(?<![\d-])(?:\+?1[\s\u00a0.-]?)?\(?\d{3}\)?[\s\u00a0.-]\d{3}[\s\u00a0.-]\d{4}(?!\d)/gu, read: (m) => ({ kind: "phone", key: `phone:${m[0].replace(/\D/g, "").slice(-10)}` }) },
  { re: /(?<![\p{L}\d])[A-Za-z]\d[A-Za-z][\s\u00a0]?\d[A-Za-z]\d(?![\p{L}\d])/gu, read: (m) => ({ kind: "code", key: `code:${m[0].replace(/\s/g, "").toUpperCase()}` }) },
  { re: rx(`${L}(\\d{1,5}),?${S}+(?:rue|avenue|av\\.|boulevard|boul\\.|chemin|ch\\.|place|côte|rang|route)${S}+(?:(?:de|du|des|la|le|les)${S}+|de${S}+la${S}+|d['’]|l['’])*([\\p{L}'’-]+)`), read: (m) => ({ kind: "address", key: `address:${m[1]}:${fold(m[2]!)}` }) },
  { re: new RegExp(`${L}(\\d{1,5})${S}+(\\p{Lu}[\\p{L}'’-]+)(?:${S}+\\p{Lu}[\\p{L}'’-]+){0,2}?${S}+(?:${STREET.replace(/(^|\|)(\w)/g, (_, bar: string, c: string) => `${bar}[${c}${c.toUpperCase()}]`)})${R}`, "gu"), read: (m) => ({ kind: "address", key: `address:${m[1]}:${fold(m[2]!)}` }) },
  { re: /(?<![\p{L}\d-])(?:\p{Lu}+[-–/]?\d[\p{Lu}\d]*(?:[-–/][\p{Lu}\d]+)*|\d+[-–]?\p{Lu}{1,}[\p{Lu}\d-]*\d+|\d+[-–]\p{Lu}+)(?![\p{L}\d])/gu, read: (m) => (/^(?:CAD|USD|EUR|CA|US)\d/.test(m[0]) ? null : { kind: "code", key: `code:${m[0].replace(/–/g, "-").toUpperCase()}` }) },
  { re: /#\s?(\d+)(?!\d)/gu, read: (m) => ({ kind: "number", key: `number:${Number(m[1])}` }) },
];

/* ───────── Amounts ───────── */

const N = `((?:(?<=^|[\\s(\\u00a0\\u202f$€£])[-−])?(?:${NUMBER}))`;
const SCALE = `(?:${S}?(millions?|billions?|milliards?|thousand|mille|[kKMG](?=${S}?[$€£])|[kKMB]${R}))?`;
const SIGN: Record<string, string> = { $: "$", "€": "EUR", "£": "GBP", cad: "CAD", usd: "USD", eur: "EUR", euro: "EUR", dollar: "$" };
const currency = (word: string): string => SIGN[fold(word).replace(/s$/, "")] ?? word.toUpperCase();
const country = (word: string | undefined): string | undefined => (word ? (/^(?:ca|can)/i.test(word) ? "CAD" : "USD") : undefined);
const amount = (raw: string, scale: string | undefined, lang: Lang): number => tidy(parseNumber(raw, lang) * scaleOf(scale));

function money(n: number, unit: string): Found {
  return { kind: "money", key: `money:${unit}:${n}`, value: { n, currency: unit } };
}

const UNITS: Array<[string, string]> = [
  ["km/h", "km/h"], ["mph", "mph"], ["kg|kilos?|kilograms?|kilogrammes?", "kg"], ["g|grams?|grammes?", "g"], ["lbs?|pounds?|livres?", "lb"],
  ["km|kilomet(?:er|re)s?|kilomètres?", "km"], ["cm|centimet(?:er|re)s?|centimètres?", "cm"], ["mm|millimet(?:er|re)s?|millimètres?", "mm"], ["m²|m2|square met(?:er|re)s?|mètres? carrés?", "m2"], ["m|met(?:er|re)s?|mètres?", "m"],
  ["ft|feet|foot|pieds?", "ft"], ["miles?|milles?", "mi"], ["ml|millilit(?:er|re)s?", "ml"], ["l|lit(?:er|re)s?", "l"], ["tonnes?|tons?", "t"],
  ["°\\s?c|degrees? celsius|degrés? celsius", "C"], ["°\\s?f|degrees? fahrenheit", "F"], ["degrees?|degrés?", "deg"], ["kwh", "kWh"], ["go|gb", "GB"], ["mo|mb", "MB"],
  ["minutes?|mins?", "min"], ["hours?|hrs?|heures?|h", "h"], ["days?|jours?", "day"], ["weeks?|semaines?", "week"], ["months?|mois", "month"], ["years?|ans?|années?", "year"],
];
const UNIT = UNITS.map(([re]) => re).join("|");
const unitOf = (word: string): string => UNITS.find(([re]) => new RegExp(`^(?:${re})$`, "iu").test(word))?.[1] ?? fold(word);

const amounts: Rule[] = [
  { re: rx(`(?:${L}(CA|CAD|US|USD|C))?${S}?([$€£])${S}?${N}${SCALE}(?:${S}(CAD|USD|CA|US)${R})?`), read: (m, lang) => money(amount(m[3]!, m[4], lang), (m[2] === "$" && country(m[1] ?? m[5])) || currency(m[2]!)) },
  { re: rx(`${L}(CAD|USD|EUR)${S}${N}${SCALE}`), read: (m, lang) => money(amount(m[2]!, m[3], lang), currency(m[1]!)) },
  { re: rx(`(?<![\\p{L}\\d.,])${N}${SCALE}${S}?(?:de${S})?([$€£]|(?:CAD|USD|EUR|dollars?|euros?)${R})(?:${S}?(CAD|CA|USD|US|canadiens?|américains?)${R})?`), read: (m, lang) => money(amount(m[1]!, m[2], lang), (currency(m[3]!) === "$" && country(m[4])) || currency(m[3]!)) },
  { re: rx(`(?<![\\p{L}\\d.,])${N}${S}?(?:¢|cents${R})`), read: (m, lang) => money(tidy(parseNumber(m[1]!, lang) / 100), "$") },
  { re: rx(`(?<![\\p{L}\\d.,])${N}${S}?(?:%|(?:percent|per cent|pour cent|p\\.${S}?100)${R})`), read: (m, lang) => { const n = parseNumber(m[1]!, lang); return { kind: "percent", key: `percent:${n}`, value: { n, unit: "%" } }; } },
  { re: rx(`(?<![\\p{L}\\d.,])${N}[\\s\\u00a0\\u202f-]?(${UNIT})(?![\\p{L}\\d²])`), read: (m, lang) => { const n = parseNumber(m[1]!, lang); const unit = unitOf(m[2]!); return { kind: "quantity", key: `quantity:${unit}:${n}`, value: { n, unit } }; } },
  { re: rx(`${L}(${WORD_NUMBER})[\\s\\u00a0-](${UNIT})(?![\\p{L}\\d])`), read: (m) => { const n = wordNumber(m[1]!); const unit = unitOf(m[2]!); return n === undefined || unit.length < 2 ? null : { kind: "quantity", key: `quantity:${unit}:${n}`, value: { n, unit } }; } },
  { re: rx(`(?<![\\p{L}\\d.,])${N}${SCALE}(?:st|nd|rd|th|er|re|e|ème)?${R}`), read: (m, lang) => { const n = amount(m[1]!, m[2], lang); return { kind: "number", key: `number:${n}`, value: { n } }; } },
  { re: rx(`${L}(${WORD_NUMBER})${R}`), read: (m) => { const n = wordNumber(m[1]!); return n === undefined ? null : { kind: "number", key: `number:${n}`, value: { n }, certain: false }; } },
];

const RULES: Rule[] = [...contacts, ...dates, ...times, ...amounts];
const NOT_FACTS = [/\[\d+(?:\s?[,;–-]\s?\d+)*\]/g, /^[^\S\n]*(?:\d+[.)]|#+)\s/gm];

function sentenceIndex(text: string): (at: number) => string {
  let from = 0;
  const all = sentences(text).map((s) => { const start = text.indexOf(s, from); from = start + s.length; return { s, end: from }; });
  return (at) => all.find((one) => at < one.end)?.s ?? "";
}

/** The two words of meaning after a number in the same clause: « 38 reserved seats ». */
function labelAfter(text: string, at: number): string | undefined {
  const clause = /^[^.,;:!?()\n\d]*/.exec(text.slice(at, at + 60))![0];
  return contentWords(clause).slice(0, 2).join(" ") || undefined;
}

/** Everything in a text that a careful person would check, with one key for both languages. */
export function facts(text: string, lang: Lang, from: Fact["from"]): Fact[] {
  const taken = new Uint8Array(text.length);
  const free = (start: number, end: number): boolean => { for (let i = start; i < end; i += 1) if (taken[i]) return false; return true; };
  for (const re of NOT_FACTS) for (const m of text.matchAll(re)) taken.fill(1, m.index, m.index + m[0].length);
  const sentenceAt = sentenceIndex(text);
  const found: Array<Omit<Fact, "id"> & { span: { start: number; end: number } }> = [];
  for (const rule of RULES) {
    rule.re.lastIndex = 0;
    for (let m = rule.re.exec(text); m; m = rule.re.exec(text)) {
      if (!m[0]) { rule.re.lastIndex += 1; continue; }
      const start = m.index + (m[0].length - m[0].trimStart().length);
      const end = m.index + m[0].trimEnd().length;
      if (!free(start, end)) continue;
      const read = rule.read(m, lang, text.slice(Math.max(0, m.index - 12), m.index));
      if (!read) continue;
      taken.fill(1, start, end);
      for (const one of [read].flat()) {
        const label = one.kind === "number" ? labelAfter(text, end) : undefined;
        found.push({ kind: one.kind, raw: text.slice(start, end), key: one.key, ...(one.value ? { value: one.value } : {}), from, sentence: sentenceAt(start), ...(label ? { label } : {}), certain: one.certain ?? true, span: { start, end } });
      }
    }
  }
  found.sort((a, b) => a.span.start - b.span.start);
  const all = [...found, ...statements(text, found, from, (start, end) => free(start, end))];
  return all.map((fact, i) => ({ id: `f${i + 1}`, ...fact }));
}
