/** What a cell can hold while it is calculated, and the rules of Excel to add, compare and join it. */

const MAX_TEXT = 32_767;

export const LITERALS: Record<string, boolean | undefined> = { TRUE: true, FALSE: false, VRAI: true, FAUX: false };

export class FormulaError {
  constructor(readonly code: string) {}
}
export type Value = number | string | boolean | null | FormulaError;


/** Sums of cents fall right: what the binary fraction adds past the 12th digit is dropped. */
export function clean(n: number): number {
  if (!Number.isFinite(n) || Number.isInteger(n)) return n;
  return Number(n.toPrecision(Math.abs(n) >= 1e9 ? 15 : 12));
}

/** After a subtraction, digits below the precision of the larger operand mean nothing: 10000.3 - 10000.2 is 0.1. */
export function settle(n: number, largest: number): number {
  const decimals = 14 - Math.floor(Math.log10(largest || 1));
  return decimals >= 0 && decimals <= 100 && Number.isFinite(n) ? Number(n.toFixed(decimals)) : n;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY = 86_400_000;
const EPOCH = Date.UTC(1899, 11, 30);

export function dateToDays(text: string): number | null {
  const m = ISO_DATE.exec(text);
  return m && isRealDate(Number(m[1]), Number(m[2]), Number(m[3])) ? (Date.parse(text) - EPOCH) / DAY : null;
}

export function daysToDate(days: number): string | null {
  const date = new Date(EPOCH + Math.floor(days) * DAY);
  const year = date.getUTCFullYear();
  return year >= 1900 && year <= 9999 ? date.toISOString().slice(0, 10) : null;
}

export function isRealDate(y: number, m: number, d: number): boolean {
  const date = new Date(Date.UTC(y, m - 1, d));
  return y >= 1900 && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export function isDate(v: Value): v is string {
  return typeof v === "string" && v.length === 10 && dateToDays(v) !== null;
}

const TIME = /^\s*(\d{1,4}):([0-5]\d)(?::([0-5]\d))?\s*$/;

/** « 08:30 » as a part of a day, as in Excel: 17:00 less 08:30 is 0.354166…, times 24 is 8.5 hours. */
export function timeToDays(text: string): number | null {
  const m = TIME.exec(text);
  return m ? (Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3] ?? 0)) / 86_400 : null;
}

export function daysToTime(days: number): string {
  const seconds = Math.round(days * 86_400);
  const two = (n: number): string => String(n).padStart(2, "0");
  return `${two(Math.floor(seconds / 3600))}:${two(Math.floor(seconds / 60) % 60)}${seconds % 60 ? `:${two(seconds % 60)}` : ""}`;
}

export function isTime(v: Value): boolean {
  return typeof v === "string" && TIME.test(v);
}

export function asNumber(v: Value): number {
  if (v instanceof FormulaError) throw v;
  if (typeof v === "number") return v;
  if (v === null) return 0;
  if (typeof v === "boolean") return v ? 1 : 0;
  const n = dateToDays(v) ?? timeToDays(v) ?? (v.trim() === "" ? NaN : Number(v));
  if (!Number.isFinite(n)) throw new FormulaError("#VALUE!");
  return n;
}

export function asText(v: Value): string {
  if (v instanceof FormulaError) throw v;
  if (v === null) return "";
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  return typeof v === "number" ? String(clean(v)) : v;
}

export function asBoolean(v: Value): boolean {
  if (typeof v === "string") {
    const literal = LITERALS[v.toUpperCase()];
    if (literal === undefined) throw new FormulaError("#VALUE!");
    return literal;
  }
  return asNumber(v) !== 0;
}

export function compare(a: Value, b: Value): number {
  if (a instanceof FormulaError) throw a;
  if (b instanceof FormulaError) throw b;
  const blank = (other: Value): Value => (typeof other === "string" ? "" : typeof other === "boolean" ? false : 0);
  let x = a ?? blank(b);
  let y = b ?? blank(a);
  if (typeof x === "number" && isDate(y)) y = dateToDays(y)!;
  if (typeof y === "number" && isDate(x)) x = dateToDays(x)!;
  // As words, 9:00 would come after 10:00.
  if (isTime(x) && (typeof y === "number" || isTime(y))) x = timeToDays(String(x))!;
  if (isTime(y) && typeof x === "number") y = timeToDays(String(y))!;
  if (typeof x === "number" && typeof y === "number") return Math.sign(clean(x) - clean(y));
  const rank = (v: Value) => (typeof v === "number" ? 0 : typeof v === "string" ? 1 : 2);
  if (rank(x) !== rank(y)) return rank(x) - rank(y);
  if (typeof x === "string") return compareText(x, y as string);
  return Number(x) - Number(y);
}

const collator = new Intl.Collator("en", { sensitivity: "accent" });
function compareText(a: string, b: string): number {
  return a === b ? 0 : isDate(a) && isDate(b) ? (a < b ? -1 : 1) : collator.compare(a, b);
}

export function binary(op: string, a: Value, b: Value): Value {
  switch (op) {
    case "=": return compare(a, b) === 0;
    case "<>": return compare(a, b) !== 0;
    case "<": return compare(a, b) < 0;
    case ">": return compare(a, b) > 0;
    case "<=": return compare(a, b) <= 0;
    case ">=": return compare(a, b) >= 0;
    case "&": return limitText(asText(a) + asText(b));
  }
  const x = asNumber(a);
  const y = asNumber(b);
  if (op === "+" || op === "-") {
    const sum = settle(op === "+" ? x + y : x - y, Math.max(Math.abs(x), Math.abs(y)));
    // A date and a number of days make a date; two dates make a number of days.
    if (isDate(a) !== isDate(b) && (op === "+" || isDate(a))) return daysToDate(sum) ?? fail("#NUM!");
    return finite(sum);
  }
  if (op === "*") return finite(x * y);
  if (op === "/") return y === 0 ? fail("#DIV/0!") : finite(x / y);
  return finite(x ** y);
}

export function fail(code: string): never {
  throw new FormulaError(code);
}
export function finite(n: number): number {
  return Number.isFinite(n) ? n : fail("#NUM!");
}
export function limitText(text: string): string {
  return text.length > MAX_TEXT ? fail("#VALUE!") : text;
}

/** Half away from zero on the decimal digits a person sees: 1.005 to two places is 1.01. */
export function roundTo(n: number, places: number, how: "round" | "ceil" | "floor"): number {
  const p = Math.trunc(places);
  if (Math.abs(p) > 20) return n;
  const scale = (x: number, by: number) => {
    const [digits, power = "0"] = String(x).split("e");
    return Number(`${digits}e${Number(power) + by}`);
  };
  return Math.sign(n) * scale(Math[how](scale(Math.abs(clean(n)), p)), -p);
}
