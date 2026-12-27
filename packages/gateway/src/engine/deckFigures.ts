import { recalculate, type LocaleCode, type Slide } from "@cocoon/shared";
import { fold } from "./language.js";
import { numbersIn } from "./sheets.js";

/** The figures of a slide: what a model wrote as a calculation is worked out by code, and written as people write it. */

/** Figures of the calendar, of percentages and of rounding: a calculation may use them without being told. */
const COMMON = new Set([...Array.from({ length: 13 }, (_, i) => i), 0.5, 24, 30, 31, 52, 60, 100, 365, 1000, 1440, 3600]);

/** A calculation whose figures were all given: « 1394.90 » alone is a result in disguise. « /16 » is a number of shares, « *1.15 » adds 15 %. */
export function ofGiven(formula: string, given: Set<number>): boolean {
  const gave = (n: number): boolean => given.has(n) || given.has(Math.round(n * 1e6) / 1e4);
  return [...formula.matchAll(/(\/\s*)?(?<![\w.])(\d+(?:\.\d+)?)/g)].every(([, by, written]) => {
    const n = Number(written);
    return COMMON.has(n) || (Boolean(by) && Number.isInteger(n) && n <= 100) || gave(n) || gave(Math.round((n - 1) * 1e6) / 1e6);
  });
}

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

/** « {=175+90} = $265 », « {=212*85} 18 020 $ »: the model wrote its own result too. Only one is kept, the one that is worked out. */
const SAID_TWICE = /(\{\s*=([^{}]+)\})\s*(=?)\s*[-−–]?(\$?)\s*(\d(?:[\d.,]*\d)?(?:[\s\u00a0\u202f]\d{3}(?!\d))*(?:[.,]\d+)?)(\s*[%$])?/g;

/** Two results of one calculation: said to be so with « = », or the same number. « {=3*4} 2 L bottles » is twelve bottles. */
function onlyOnce(all: string, sum: string, formula: string, equals: string, before: string, shown: string, after = ""): string {
  const value = worked(bare(formula));
  const other = worked(bare(shown));
  const step = 10 ** -(/[.,](\d{1,2})$/.exec(shown)?.[1]!.length ?? 0) / 2 + 1e-9;
  return value === null || other === null || (!equals && Math.abs(Math.abs(value) - other) > step) ? all : `${before}${sum}${after}`;
}

/** « 20 more people {=12+8} »: the calculation behind a number that was said. After « = » or « : » it is the number itself. */
const SAID_BEFORE = /(?:(?<![^|{}\n])|(?<=\}\)))([^|{}\n]*[^|{}\s=:~≈(])\s*\(?\{\s*=([^{}]+)\}\)?(?=\s*(?:\||$|[.;]))/gm;

/** « 895*60 »: one amount in dollars, so many times. One amount over another is a share. */
export function inDollars(formula: string, dollars: ReadonlySet<number>): boolean {
  return formula.slice(1).split(/[-+]/).every((term) => {
    const amounts = [...term.matchAll(/(^|[*/])\s*([\d.]+)/g)].filter((m) => dollars.has(Number(m[2])));
    return amounts.length === 1 && amounts[0]![1] !== "/";
  });
}

/** « {=3/4-1}*100% » and « {=3/4}% »: a share is said out of a hundred. */
const shares = (text: string): string => text.replace(/\{\s*=([^{}]+)\}\s*[*×]\s*100(?=\s*%)/g, "{=($1)*100}")
  .replace(/\{\s*=([^{}]*\/[^{}]*)\}(?=\s*%)/g, (all, formula: string) => (/(?<!\d)100(?!\d)/.test(formula) ? all : `{=(${formula})*100}`));

/** « $38148 » and « 38148 $ » as people write them. */
const grouped = (text: string): string => text.replace(/\$(\d{4,})/g, (_, n: string) => `$${Number(n).toLocaleString("en-CA")}`)
  .replace(/(?<![\d.,$])(\d{4,})(?=([.,]\d{1,2})?\s?\$)/g, (_, n: string) => Number(n).toLocaleString("fr-CA"));

/** « 12,5 $ » and « $12.5 » are written with their cents; « $1.5 million » has none. */
const cents = (text: string): string => text.replace(/(?<=\d,\d)(?=[\s\u00a0\u202f]\$)|(?<=\$\d[\d,]*\.\d)(?!\d|\s?(?:[KkMB]\b|[mb]illion|thousand))/g, "0");
/** « 2 468.50 $ », « 12.5 % » on a slide in French: the mark is a comma. */
export const commas = (text: string, locale: LocaleCode): string => (locale === "fr" ? text.replace(/(?<![\d.,])(\d+(?:[\s\u00a0\u202f]\d{3})*)\.(\d{1,2})(?=[\s\u00a0\u202f]?[$%€])/g, "$1,$2") : text);
/** « 11 400 $ », « 24,4 % », « 7 h 30 », « 9 p.m. »: a line does not end in the middle of them, nor before a colon in French. */
const TIED = {
  fr: /(?<=\d) (?=\d{3}(?!\d)|[$€%]|h(?!\p{L}))|(?<=\d[ \u00a0\u202f]?h) (?=\d\d(?!\d))|(?<=«) | (?=[»:;!?])/gu,
  en: /(?<=\d) (?=[ap]\.?m(?!\p{L}))/giu,
};
export const tied = (text: string, locale: LocaleCode): string => text.replace(TIED[locale], "\u00a0");
/** The same with ordinary spaces, as a model reads and writes them. */
export const untied = (text: string): string => text.replace(/[\u00a0\u202f]/g, " ");
/** A figure alone, as it is written in this language. */
export const written = (value: number, locale: LocaleCode): string => new Intl.NumberFormat(locale === "fr" ? "fr-CA" : "en-CA", { maximumFractionDigits: 2 }).format(value);

/** « Fair = 180 » when the line of the fair says 300 and 120: worked out from its own line. */
export function ofItsLine(label: string, value: number, words: string): boolean {
  const name = fold(label).trim();
  if (name.length < 3) return false;
  const same = (n: number): boolean => Math.abs(n - value) < 0.005;
  return fold(words).split("\n").some((line) => {
    if (!line.includes(name)) return false;
    const all = [...numbersIn(line)];
    return all.some((a, i) => all.some((b, k) => (k > i && (same(a + b) || same(a * b))) || same(a - b)));
  });
}

/** Twelve months of an amount that is known; once one of them is, twelve months and one amount more. */
export function yearly(values: number[], given: ReadonlySet<number>): boolean[] {
  const month = (n: number): boolean => given.has(Math.round((n / 12) * 100) / 100);
  const months = values.map((value) => value !== 0 && month(value));
  return values.map((value, i) => months[i]! || (months.includes(true) && [...given].some((more) => more > 0 && more < value && month(value - more))));
}

/** « 39.5% → 39.5% »: the guess of the model, and the same again worked out. */
const SAME_AGAIN = /(?<![^\s|])([^\s|→][^|→]*?)\s*→\s*\1(?=\s*(?:\||$))/g;

/** `{=…}` → its result, written as people write it: cents for money, one decimal at most for a share. */
export function workedOut(text: string, locale: LocaleCode, dollars: ReadonlySet<number> = new Set()): string {
  const once = shares(text.replace(/\{\s*=\s*\{+([^{}]+)\}+/g, "{=$1}")).replace(SAID_TWICE, onlyOnce)
    .replace(SAID_BEFORE, (all, words: string, formula: string) => (numbersIn(words).has(worked(bare(formula)) ?? NaN) ? words : all));
  const shown = cents(grouped(once).replace(/(\$\s*)?\{\s*=\s*([^{}]+?)\s*\}(\s*[%$])?/g, (all, before: string | undefined, formula: string, after: string | undefined) => {
    const value = worked(bare(formula));
    if (value === null) return all.replace(/[{}=]/g, "");
    const unsaid = !/[$€]|dollar|\bCAD\b/i.test(once) && !after && inDollars(bare(formula), dollars);
    const money = unsaid || Boolean(before) || /\$/.test(after ?? "");
    // « 12 300 $ » is French and « $12,300 » English, whatever the language of the rest.
    const speaks = after?.includes("$") ? "fr" : before ? "en" : locale;
    const digits = money ? (Math.abs(value - Math.round(value)) < 0.005 && !/\.\d/.test(bare(formula)) ? 0 : 2) : /%/.test(after ?? "") ? 1 : 2;
    const shown = new Intl.NumberFormat(speaks === "fr" ? "fr-CA" : "en-CA", { maximumFractionDigits: digits, minimumFractionDigits: money ? digits : 0 }).format(value);
    if (unsaid) return locale === "fr" ? `${shown}\u00a0$` : `$${shown}`;
    return `${before ?? ""}${shown}${after ?? ""}`;
  }));
  return once.includes("{") ? shown.replace(SAME_AGAIN, "$1") : shown;
}

/** An order, a part, a year or a telephone is no amount. */
const NAMES = /\b(?:no|n°|id|parts?|pieces?|skus?|serials?|series?|models?|modeles?|accounts?|comptes?|dossiers?|files?|members?|membres?|zip|postal\w*|ref\w*|codes?|num(?:ber|ero)?|order|commande|years?|annees?|tel\w*|phone|poste|room|local|unit)\b|#/;
const isAmount = (cell: string): boolean => /[.,]/.test(cell) || (Math.abs(Number(cell)) >= 1000 && !/^(?:19|20)\d\d$/.test(cell));

/** « 3127 » over « 2468.5 »: the figures of a column are written alike, as people write them in that language. */
export function alike(table: NonNullable<Slide["table"]>, locale: LocaleCode, stays: (cell: string) => boolean): NonNullable<Slide["table"]> {
  const rows = table.rows.map((row) => [...row]);
  for (const c of table.headers.keys()) {
    const numbers = rows.filter((row) => /\d/.test(row[c] ?? ""));
    if (NAMES.test(fold(table.headers[c]!)) || numbers.some((row) => stays(row[c]!)) || !numbers.every((row) => /^-?\d+(?:[.,]\d{1,2})?$/.test(row[c]!)) || !numbers.some((row) => isAmount(row[c]!))) continue;
    const digits = Math.max(...numbers.map((row) => /[.,](\d+)$/.exec(row[c]!)?.[1]!.length ?? 0));
    const shown = new Intl.NumberFormat(locale === "fr" ? "fr-CA" : "en-CA", { minimumFractionDigits: digits && /\$/.test(table.headers[c]!) ? 2 : digits, maximumFractionDigits: 2 });
    for (const row of numbers) row[c] = shown.format(Number(row[c]!.replace(",", ".")));
  }
  return { ...table, rows };
}
