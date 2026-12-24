import type { Cell } from "../workspace.js";
import type { LocaleCode } from "../types.js";
import { normalizeFormula } from "./references.js";
import { LITERALS, clean, daysToDate, isRealDate } from "./values.js";

/** What a person reads in a cell, and what they type. */

const formats = new Map<string, Intl.NumberFormat>();
function format(locale: LocaleCode, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `${locale}${JSON.stringify(options)}`;
  let f = formats.get(key);
  if (!f) formats.set(key, (f = new Intl.NumberFormat(locale === "fr" ? "fr-CA" : "en-CA", options)));
  return f;
}

/** The words shown in a cell: "1 234,50 $" or "$1,234.50". */
export function cellText(cell: Cell | null | undefined, locale: LocaleCode): string {
  if (!cell) return "";
  if (cell.error) return cell.error;
  const v = cell.value;
  if (v === null) return "";
  if (typeof v === "boolean") return locale === "fr" ? (v ? "VRAI" : "FAUX") : v ? "TRUE" : "FALSE";
  if (typeof v === "string") return v;
  switch (cell.format) {
    case "currency": return format(locale, { style: "currency", currency: "CAD", currencyDisplay: "narrowSymbol" }).format(v);
    case "percent": return format(locale, { style: "percent", maximumFractionDigits: 2 }).format(v);
    case "number": return format(locale, { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 }).format(v);
    case "date": return daysToDate(v) ?? String(v);
    default: return format(locale, { useGrouping: false, maximumFractionDigits: 10 }).format(v);
  }
}

const SPACES = /[\s\u00a0\u202f\u2009]/g;

/** « 1 234,50 » or "1,234.50". In French a comma is always a decimal; in English only when it cannot group thousands. */
function readNumber(raw: string, locale: LocaleCode): number | null {
  let t = raw.replace(SPACES, " ");
  if (/ /.test(t)) {
    if (!/^\d{1,3}( \d{3})+([.,]\d+)?$/.test(t)) return null;
    t = t.replace(/ /g, "");
  }
  if (/^0\d/.test(t)) return null; // 0123 is a number of a file, not a quantity.
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t) && (locale === "en" || t.includes(".") || /,.*,/.test(t))) t = t.replace(/,/g, "");
  else if (/^\d*,\d+$/.test(t)) t = t.replace(",", ".");
  if (!/^(\d+\.?\d*|\.\d+)$/.test(t) || t.replace(/\D/g, "").length > 15) return null;
  return Number(t);
}

const MONTHS: Record<string, number | undefined> = {
  jan: 1, fev: 2, feb: 2, mar: 3, avr: 4, apr: 4, mai: 5, may: 5, juin: 6, jun: 6, juil: 7, jul: 7,
  aou: 8, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

function readDate(t: string, locale: LocaleCode): string | null {
  const iso = (y: number, m: number, d: number) =>
    isRealDate(y, m, d) ? `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` : null;
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(t);
  if (m) return iso(+m[1]!, +m[2]!, +m[3]!);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(t);
  if (m) {
    const dayFirst = iso(+m[3]!, +m[2]!, +m[1]!);
    const monthFirst = iso(+m[3]!, +m[1]!, +m[2]!);
    return locale === "fr" ? dayFirst ?? monthFirst : monthFirst ?? dayFirst;
  }
  const plain = t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const words = /^(\d{1,2})(?:er|st|nd|rd|th)? ([a-z]+)\.?,? (\d{4})$/.exec(plain);
  const english = /^([a-z]+)\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})$/.exec(plain);
  const name = words?.[2] ?? english?.[1];
  if (!name || !/^(jan(vier|uary)?|fevr?(ier)?|feb(ruary)?|mar(s|ch)?|avr(il)?|apr(il)?|mai|may|juin|june?|juil(let)?|july?|aout?|aug(ust)?|sept?(embre|ember)?|oct(obre|ober)?|nov(embre|ember)?|dec(embre|ember)?)$/.test(name)) return null;
  const month = MONTHS[name.slice(0, 4)] ?? MONTHS[name.slice(0, 3)];
  return month ? iso(Number(words?.[3] ?? english![3]), month, Number(words?.[1] ?? english![2])) : null;
}

/** In French, « =A1*1,15 » and « =ARRONDI(A1*1,15;2) » have a decimal comma; « =SOMME(1,2) » has two arguments. */
function readFormula(t: string, locale: LocaleCode): string {
  let formula = t;
  if (locale === "fr") {
    const outside = t.replace(/"(?:[^"]|"")*"/g, "");
    if (outside.includes(";") || !/[\p{L}\p{N}]\(/u.test(outside)) {
      formula = t.replace(/"(?:[^"]|"")*"|'(?:[^']|'')*'|(?<![\p{L}\p{N}$])(\d+),(\d+)/gu, (all, a?: string, b?: string) => (a === undefined ? all : `${a}.${b}`));
    }
  }
  return normalizeFormula(formula);
}

/** What a person types in a cell. A formula has no value until `recalculate`. A leading « ' » keeps the text as it is. */
export function parseInput(input: string, locale: LocaleCode): Cell {
  const t = input.trim();
  if (t === "") return { value: null };
  if (t.startsWith("'")) return { value: t.slice(1) };
  if (t.startsWith("=") && t.length > 1) return { value: null, formula: readFormula(t, locale) };
  const literal = LITERALS[t.toUpperCase()];
  if (literal !== undefined) return { value: literal };
  const date = readDate(t.replace(SPACES, " "), locale);
  if (date) return { value: date, format: "date" };

  const accounting = /^\((.+)\)$/.exec(t);
  let body = (accounting ? accounting[1]! : t).trim();
  let sign = accounting ? -1 : 1;
  const takeSign = () => {
    const m = /^([-−+])\s*/.exec(body);
    if (!m) return;
    if (m[1] !== "+") sign *= -1;
    body = body.slice(m[0].length);
  };
  takeSign();
  const currency = /^(?:CA)?\$\s*|\s*\$(?:\s?CA)?$/i;
  const money = currency.test(body);
  if (money) {
    body = body.replace(currency, "");
    takeSign();
  }
  const percent = !money && /\s*%$/.test(body);
  if (percent) body = body.replace(/\s*%$/, "");
  const n = readNumber(body, locale);
  // A bare "(12)" stays text: it is more often a note than a loss.
  if (n === null || (accounting && !money)) return { value: input };
  if (money) return { value: sign * n, format: "currency" };
  if (percent) return { value: clean((sign * n) / 100), format: "percent" };
  return /[\s\u00a0\u202f]|,\d{3}/.test(body) && n >= 1000 ? { value: sign * n, format: "number" } : { value: sign * n };
}
