import { newId, parseA1, parseInput, recalculate, toA1, type Cell, type LocaleCode, type Sheet } from "@cocoon/shared";
import { isPreamble } from "./draft.js";
import { fold } from "./language.js";
import { blocksOf, stripMarks } from "./markdown.js";
import { saysTotal } from "./sheetRows.js";
import { isEmpty, isNumber, known, numbersIn } from "./sheets.js";
import type { Wrong } from "./sheetWork.js";

/**
 * A new sheet from the table a model writes. A model does not count rows well, so it may name what
 * it adds: `=B*C` for its own row, `=SUM(D)` for the rows above, `=[Subtotal]*5%` for another line.
 */
export interface MadeSheet {
  sheet: Sheet;
  /** Amounts nobody gave, left out. */
  empty: Wrong[];
  /** Formulas that do not calculate, left out. */
  wrong: Wrong[];
}

const COLUMN = "(?<![\\p{L}\\p{N}_$.!'\\]])";
const ABOVE = /\b(SUM|SOMME|AVERAGE|MOYENNE|MIN|MAX|COUNT|NB|COUNTA|NBVAL)\(\s*(?:\$?([A-Z])(?:\s*:\s*\$?\2)?|\[([^\]]+)\])\s*\)/gu;
const NAMES = new RegExp(String.raw`"[^"]*"|\[([^\]]+)\]|${COLUMN}([A-Z])(?::([A-Z]))?(?![\p{L}\p{N}_(!:.])`, "gu");
const words = (text: string): string => fold(stripMarks(text)).replace(/[^\p{L}\p{N}%]+/gu, " ").trim();

class Names {
  private readonly heads: string[];

  constructor(private readonly grid: string[][]) {
    this.heads = grid[0]!.map(words);
  }

  addressed(formula: string, row: number, col: number): string {
    return formula
      .replace(ABOVE, (all, fn: string, letter?: string, name?: string) => {
        const said = letter ? letter.charCodeAt(0) - 65 : this.heads.indexOf(words(name!));
        // A letter past the last column is a miscount: the line adds up its own column.
        const at = said < this.heads.length ? said : col;
        const area = at >= 0 ? this.above(row, at) : "";
        return area ? `${fn}(${area})` : all;
      })
      .replace(NAMES, (all, name?: string, from?: string, to?: string) => {
        if (name) return this.named(words(name), row, col) ?? all;
        return from ? `${from}${row + 1}${to ? `:${to}${row + 1}` : ""}` : all;
      });
  }

  private isSum(r: number, c: number): boolean {
    const written = this.grid[r]![c] ?? "";
    return saysTotal(this.label(r), written.trim().startsWith("=")) || /^=\s*(?:SUM|SOMME)\(/i.test(written);
  }

  private label(r: number): string {
    return this.grid[r]!.find((cell) => cell.trim()) ?? "";
  }

  /** The rows of the same part: up to the title of the part or the total before. */
  private above(row: number, c: number): string {
    const stops = (r: number): boolean => this.isSum(r, c) || this.grid[r]!.slice(1).every((cell) => !cell.trim());
    let end = row - 1;
    while (end > 0 && this.grid[end]!.slice(1).every((cell) => !cell.trim())) end -= 1;
    let start = end + 1;
    while (start > 1 && !stops(start - 1)) start -= 1;
    if (start <= end) return `${toA1(start, c)}:${toA1(end, c)}`;
    // Totals only: the line that adds them.
    return Array.from({ length: Math.max(0, row - 1) }, (_, i) => i + 1).filter((r) => this.isSum(r, c) && this.grid[r]![c]?.trim()).map((r) => toA1(r, c)).join(",");
  }

  private named(name: string, row: number, col: number): string | null {
    const head = this.heads.indexOf(name);
    if (head >= 0 && head !== col) return toA1(row, head);
    const order = [...Array.from({ length: row - 1 }, (_, i) => row - 1 - i), ...Array.from({ length: this.grid.length - row - 1 }, (_, i) => row + 1 + i)].filter((r) => r > 0);
    const found = order.find((r) => words(this.label(r)) === name) ?? order.find((r) => words(this.label(r)).startsWith(name));
    if (found === undefined) return null;
    const line = this.grid[found]!;
    const at = line[col]?.trim() ? col : line.findLastIndex((cell) => cell.trim());
    return at > 0 ? toA1(found, at) : null;
  }
}

function gridOf(text: string): string[][] | null {
  const table = blocksOf(text).find((b) => b.type === "table");
  const separator = /\t/.test(text) ? /\t/ : /;/.test(text) ? /;/ : /\s\|\s|,(?=\S)/;
  const grid = table?.type === "table" ? [table.headers, ...table.rows] : text.split("\n").filter((l) => separator.test(l) && !/^\s*```/.test(l)).map((l) => l.split(separator).map((c) => c.trim()));
  return grid.length < 2 || grid[0]!.length < 2 ? null : grid.slice(0, 500).map((line) => line.slice(0, 50).map((cell) => cell.replace(/^`(.*)`$/, "$1")));
}

/** « their value is =4*35 »: in a sentence, the result. */
function workedOut(note: string, locale: LocaleCode): string {
  return note.replace(/=\s*(\d+(?:\.\d+)?(?:\s*[-+*/]\s*\d+(?:\.\d+)?)+)/g, (all, sum: string) => {
    const [done] = recalculate([{ id: "note", name: "note", charts: [], rows: [[{ value: null, formula: `=${sum}` }]] }]);
    const value = done!.rows[0]![0]!.value;
    return typeof value === "number" ? value.toLocaleString(locale === "fr" ? "fr-CA" : "en-CA", { maximumFractionDigits: 2 }) : all;
  });
}

/** The lines under the table: what the reader must know. One that holds a figure nobody gave is left out. */
function notesOf(text: string, given: Set<number>): string[] {
  const after = text.split("\n").slice(text.split("\n").findLastIndex((l) => /^\s*\|.*\|\s*$/.test(l)) + 1);
  return after.map((l) => stripMarks(l.replace(/^[\s>*•-]+/, "")).trim())
    .filter((l) => l && l.length <= 240 && !/^(?:```|#|\|)/.test(l) && !isPreamble(l) && [...(l.match(/\d+(?:[.,]\d+)?/g) ?? [])].every((n) => [...numbersIn(n)].some((v) => given.has(v))))
    .slice(0, 6);
}

export function sheetFromTable(text: string, name: string, given: Set<number>, locale: LocaleCode): MadeSheet | null {
  const grid = gridOf(text);
  if (!grid) return null;
  const names = new Names(grid);
  const empty: Wrong[] = [];
  const rows: Cell[][] = grid.map((line, r) =>
    line.map((typed, c): Cell => {
      if (r === 0) return { value: stripMarks(typed) || null, bold: true, author: "cocoon" };
      const bold = /^\*\*.*\*\*$/.test(typed.trim()) || saysTotal(line[0] ?? "", line.slice(1).some((one) => one.trim().startsWith("=")));
      const plain = typed.trim().replace(/^\*\*(.*)\*\*$/, "$1").replace(ONE_FIGURE, "$1");
      const cell = parseInput(plain.startsWith("=") ? names.addressed(plain, r, c) : plain, locale);
      const ordinal = c === 0 && typeof cell.value === "number" && Number.isInteger(cell.value);
      const look = { ...(cell.format ? { format: cell.format } : {}), ...(bold ? { bold } : {}) };
      if (PLAIN_TOTAL.test(fold(line[0] ?? "")) && c > 0 && typeof cell.value === "number") return { value: null, author: "cocoon", ...look };
      if (!ordinal && !known(cell, given)) {
        empty.push({ ref: toA1(r, c), formula: plain, error: "" });
        return { value: null, author: "cocoon", ...look };
      }
      return { ...cell, ...look, author: "cocoon" };
    }),
  );
  flatAmounts(rows);
  sumTotals(rows, grid[0]!.length);
  const width = grid[0]!.length;
  const notes = notesOf(text, given).map((note) => workedOut(note, locale));
  if (notes.length) rows.push([], ...notes.map((value): Cell[] => [{ value, author: "cocoon" }]));
  const sheet: Sheet = { id: newId("sh"), name, rows, charts: [] };
  const [tried] = recalculate([sheet]);
  const wrong = tried!.rows.flatMap((row, r) => row.flatMap((cell, c) => (cell.formula && cell.error && c < width ? [{ ref: toA1(r, c), formula: cell.formula, error: cell.error }] : [])));
  const bad = new Set(wrong.map((w) => w.ref));
  sheet.rows = rows.map((row, r) => row.map((cell, c) => (bad.has(toA1(r, c)) ? { value: null, author: "cocoon" } : cell)));
  return { sheet: recalculate([{ ...sheet, rows: moneyAlong(sheet.rows) }])[0]!, empty, wrong };
}

/** « =40 », « =35-0 »: a figure, not a calculation. */
const ONE_FIGURE = /^=\s*(-?\d+(?:\.\d+)?)(?:\s*[-+]\s*0|\s*[*/]\s*1)?$/;
const PLAIN_TOTAL = /^\W*(?:sub-?total|sous-total|grand total|totals?|totaux|total general)\W*$/;

/** Rates and shares are never added up; a price is not, when another column multiplies it. */
const EACH = /(?<![a-z])(?:unit|unite|unitaire|each|chacun|rate|taux|tarif|per|percent|pourcent\w*|marg\w*)(?![a-z])|%/;
const PRICE = /(?<![a-z])(?:prices?|prix|costs?|couts?)(?![a-z])/;
function addsUp(rows: Cell[][], c: number): boolean {
  const title = fold(String(rows[0]?.[c]?.value ?? ""));
  const letter = toA1(0, c).replace(/\d+$/, "");
  const factor = new RegExp(`(?<![A-Z])${letter}\\d+\\s*\\*|\\*\\s*${letter}\\d+`);
  return !EACH.test(title) && !(PRICE.test(title) && rows.some((row) => row.some((cell) => cell?.formula && factor.test(cell.formula))));
}

/** « Tape, a flat 45 »: no quantity, so the amount is the 45 and not zero. */
function flatAmounts(rows: Cell[][]): void {
  const at = (ref: string): Cell | undefined => { const a = parseA1(ref)!; return rows[a.startRow]?.[a.startCol]; };
  rows.forEach((row, r) => row.forEach((cell, c) => {
    const factors = /^=\s*([A-Z]\d+)\s*\*\s*([A-Z]\d+)$/.exec(cell.formula ?? "")?.slice(1);
    if (!factors?.every((ref) => Number(ref.slice(1)) === r + 1)) return;
    const [there, gone] = [factors.filter((ref) => isNumber(at(ref))), factors.filter((ref) => isEmpty(at(ref)))];
    if (there.length === 1 && gone.length === 1) row[c] = { ...cell, formula: `=${there[0]}` };
  }));
}

/** A total row without a formula gets them from code; one with a formula was thought about, and stays as it is. */
function sumTotals(rows: Cell[][], columns: number): void {
  rows.forEach((row, r) => {
    if (r < 2 || !PLAIN_TOTAL.test(fold(String(row[0]?.value ?? ""))) || row.some((cell) => cell.formula)) return;
    for (let c = 1; c < columns; c += 1) {
      if (!addsUp(rows, c)) continue;
      const above = rows.slice(1, r).map((line) => line[c]);
      // An amount left empty on purpose still belongs to the sum: it counts once it is filled in.
      if (above.some((cell) => typeof cell?.value === "string") || !above.some((cell) => isNumber(cell) || cell?.value === null)) continue;
      while (row.length <= c) row.push({ value: null, author: "cocoon" });
      row[c] = { value: null, formula: `=SUM(${toA1(1, c)}:${toA1(r - 1, c)})`, bold: true, author: "cocoon", ...(row[c]?.format ? { format: row[c]!.format } : {}) };
    }
  });
}

/** What is worked out from dollars is in dollars, except one amount divided by another. */
function moneyAlong(rows: Cell[][]): Cell[][] {
  const out = rows.map((row) => [...row]);
  const money = (ref: RegExpMatchArray): boolean => out[Number(ref[2]) - 1]?.[ref[1]!.charCodeAt(0) - 65]?.format === "currency";
  for (let pass = 0; pass < 3; pass += 1) {
    out.forEach((row, r) => row.forEach((cell, c) => {
      if (!cell.formula || cell.format) return;
      const from = [...cell.formula.replace(/"[^"]*"/g, "").matchAll(/\b([A-Z])(\d+)\b/g)].filter(money);
      if (from.length && !(from.length > 1 && cell.formula.includes("/")) && !/\bCOUNT/.test(cell.formula)) out[r]![c] = { ...cell, format: "currency" };
    }));
  }
  return out;
}
