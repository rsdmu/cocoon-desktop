import type { LocaleCode } from "@cocoon/shared";
import { fold } from "./language.js";
import { numbersIn } from "./sheets.js";

/** What a model types in a cell and a calculation cannot read: « $35 each », « - », « =1 790/8 ». The figure stays the same. */

const TIME = /^(?:h|j|d|n|w|s)/;
const UNIT = "(?:h|hrs?|hours?|heures?|days?|jours?|nights?|nuits?|weeks?|semaines?|m2|m²|km|kg|each|ea|chacune?|ch|units?|unites?|people|personnes?|persons?|pieces?|pcs)";
const WITH_UNIT = new RegExp(String.raw`^((?:ca)?\$?\s?\d(?:[\d\s.,]*\d)?\s?\$?)\s?(\/\s?|per |an? |par |l'|de l')?(${UNIT})\.?$`);
/** « 2 tickets » under « Quantity »: the line says of what. Half of something, or many in one, is another number. */
const COUNTED = /^(\d+(?:[.,]\d+)?)()\s([a-z]{2,14})$/;
const NOT_COUNTED = /^(?:min\w*|sec\w*|dozens?|douzaines?|pairs?|paires?|ml|cl|cm|mm|mg|half|demi\w*|percent|pour|st|nd|rd|th|er|million\w*)$/;
const QUANTITY = /\b(?:qty|qte|quantit\w*|number|nombre|nb|count)\b/;
const NUMBER = /^(?:=.*|[\s$-]*\d[\d\s.,]*\s?[%$]?)$/;
const NOTHING = /^(?:[-–—]+|n\/?a|s\.?o\.?|none|nil|aucune?)$/;

const cellsOf = (grid: string[][], c: number): string[] => grid.slice(1).map((line) => fold(line[c] ?? "").replace(/\*\*/g, "").trim()).filter(Boolean);

/** The columns that a formula of the table names by their letter. */
function lettersRead(grid: string[][]): Set<number> {
  const formulas = grid.slice(1).flat().filter((cell) => cell.trim().startsWith("=")).join(" ").replace(/"[^"]*"|\[[^\]]*\]/g, " ");
  return new Set([...formulas.matchAll(/(?<![\p{L}\p{N}_])\$?([A-Z])\$?\d{0,3}(?![\p{L}\p{N}_(])/gu)].map((m) => m[1]!.charCodeAt(0) - 65));
}

/** « 22 h | 48 $/h | 1056 »: nothing is a formula yet, and the third is the first two multiplied. */
function multiplied(grid: string[][]): boolean {
  return grid.slice(1).some((line) => {
    const cells = line.map((cell) => [...numbersIn(cell)].filter((n) => n > 1));
    const gives = (a: number[], b: number[], of: number[]): boolean => a.some((x) => b.some((y) => of.some((z) => Math.abs(x * y - z) < 0.0105)));
    return cells.some((a, i) => cells.some((b, j) => j > i && cells.some((of, k) => k > j && gives(a, b, of))));
  });
}

/** « 35 h » and « 21,50 $/h » where a formula multiplies them: the figures alone. « 3 days » at « $20/h » is left as it is written. */
export function figuresAlone(grid: string[][]): string[][] {
  const all = !grid.slice(1).flat().some((cell) => cell.trim().startsWith("=")) && multiplied(grid);
  const read = lettersRead(grid);
  const columns = grid[0]!.map((_, c) => {
    const cells = c > 0 && (all || read.has(c)) ? cellsOf(grid, c) : [];
    const counts = QUANTITY.test(fold(grid[0]![c]!));
    const unitOf = (cell: string): RegExpExecArray | null => {
      const m = WITH_UNIT.exec(cell) ?? (counts ? COUNTED.exec(cell) : null);
      return m && NOT_COUNTED.test(m[3]!) ? null : m;
    };
    const units = cells.flatMap((cell) => { const m = unitOf(cell); return m ? [{ per: Boolean(m[2]), unit: m[3]!.replace(/s$/, "") }] : []; });
    return { units, unitOf, one: counts || new Set(units.map(({ unit }) => unit[0])).size === 1, numbers: cells.length > 0 && cells.every((cell) => unitOf(cell) || NUMBER.test(cell) || NOTHING.test(cell)) };
  });
  const times = (per: boolean): string[] => columns.flatMap(({ units }) => units.filter((one) => one.per === per && TIME.test(one.unit)).map(({ unit }) => unit[0]!));
  const fits = times(true).every((unit) => times(false).every((other) => other === unit));
  return grid.map((line, r) => line.map((cell, c) => {
    const column = columns[c];
    if (!r || !column?.numbers) return cell;
    const bare = cell.replace(/\*\*/g, "").trim();
    if (NOTHING.test(fold(bare))) return "";
    const figure = column.unitOf(fold(bare))?.[1];
    return figure && fits && column.one ? figure : cell;
  }));
}

/** « =1 790/8 », « =1,790/8 », « =$35×12 »: the figures of a formula as a spreadsheet writes them. */
export function plainFormula(typed: string, locale: LocaleCode): string {
  if (!typed.startsWith("=") || /["']/.test(typed)) return typed;
  const plain = typed.replace(/[×✕]/g, "*").replace(/÷/g, "/").replace(/−/g, "-")
    .replace(/(?<![A-Z$\d])\$\s?(?=\d)/g, "").replace(/(\d)\s?\$(?!\s?[A-Z\d])/g, "$1")
    .replace(/(?<![\p{L}\d.,$])\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?!\d)/gu, (n) => n.replace(/\D/g, ""));
  // Between the arguments of a function a comma parts two numbers, and in French it is a decimal.
  return locale === "fr" || /[\p{L}]\(/u.test(plain) ? plain : plain.replace(/(?<![\p{L}\d.,$])[1-9]\d{0,2}(?:,\d{3})+(?![\d,])/gu, (n) => n.replace(/,/g, ""));
}

/** « 4,75 | $ »: the sign of the amount, in a cell of its own, goes back to it. */
export function signsBack(line: string[], columns: number): string[] {
  const at = line.length > columns ? line.findIndex((cell, c) => c > 0 && /^[$%]$/.test(cell.trim()) && /\d\s*$/.test(line[c - 1]!)) : -1;
  return at < 0 ? line : line.flatMap((cell, c) => (c === at ? [] : [c === at - 1 ? `${cell.trim()} ${line[at]!.trim()}` : cell]));
}
