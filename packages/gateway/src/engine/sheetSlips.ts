import { toA1, type Cell } from "@cocoon/shared";
import { fold } from "./language.js";
import { LESS, MORE, SUB } from "./sheetProof.js";
import { saysTotal } from "./sheetRows.js";
import { isEmpty, numbersIn } from "./sheets.js";

/** Addresses that a model counted wrong in a new sheet. Each is put right only where one reading is left. */

const labelOf = (rows: Cell[][], r: number): string => fold(String(rows[r]?.[0]?.value ?? "")).trim();
/** What a sheet shares out between its lines. */
export const SHARES = /\b(?:split\w*|divid\w*|shar(?:e|es|ed|ing)|partag\w*|repart\w*|divis\w*)\b/;
const ADDRESS = /"[^"]*"|(?<![\w$!.])(\$?)([A-Z])(\$?)(\d{1,3})(?![\w(])/g;
const FIGURE = /^(?:=|[\s$€-]*\d[\d\s.,]*[%$€]?$)/;

interface Read { col: number; row: number }
/** The cells that a formula names, counted from 0. */
const readBy = (formula: string): Read[] => [...formula.matchAll(ADDRESS)].flatMap((m) => (m[2] ? [{ col: m[2].charCodeAt(0) - 65, row: Number(m[4]) - 1 }] : []));
const down = (formula: string, by: number): string => formula.replace(ADDRESS, (all, a?: string, letter?: string, b?: string, row?: string) => (letter ? `${a}${letter}${b}${Number(row) + by}` : all));

/**
 * « =SUM(B2:B4) » and « =B1-B5 » of a model that counts from the first line under the titles: one formula takes
 * a title for a figure. When each of them, one row further, reads figures that stand above it or beside it, all go there.
 */
export function underTitles(grid: string[][]): string[][] {
  const written = grid.flatMap((line, row) => line.flatMap((cell, col) => (row && cell.trim().startsWith("=") ? [{ row, col, reads: readBy(cell) }] : []))).filter(({ reads }) => reads.length);
  const isWords = (cell = ""): boolean => Boolean(cell.trim()) && !FIGURE.test(cell.trim());
  if (!written.some(({ reads }) => reads.some(({ row, col }) => row === 0 && col > 0 && isWords(grid[0]![col])))) return grid;
  const fits = written.every(({ row, col, reads }) => reads.every((at) => at.col > 0 && FIGURE.test((grid[at.row + 1]?.[at.col] ?? "").trim()) && (at.row + 1 < row || (at.row + 1 === row && at.col !== col))));
  return fits ? grid.map((line, row) => line.map((cell) => (row && cell.trim().startsWith("=") ? down(cell, 1) : cell))) : grid;
}

/** « =B3*C3 », « =B4*C4 » in rows 2 and 3: every line of the column reads the one after it, or the one before. Each has its own figures. */
export function onTheirOwnRow(grid: string[][]): string[][] {
  const out = grid.map((line) => [...line]);
  grid[0]!.forEach((_, col) => {
    const lines = grid.flatMap((line, row) => {
      const cell = (line[col] ?? "").trim();
      const reads = row && cell.startsWith("=") && cell.includes("*") && !/[:"!$]/.test(cell) ? readBy(cell) : [];
      return reads.length > 1 && reads.every((at) => at.row === reads[0]!.row && at.col !== col && at.col > 0) ? [{ row, reads, off: row - reads[0]!.row }] : [];
    });
    const [first] = lines;
    if (!first?.off || lines.length < 2 || lines.some(({ row, reads, off }) => off !== first.off || !reads.every((at) => FIGURE.test((grid[row]![at.col] ?? "").trim())))) return;
    for (const { row, off } of lines) out[row]![col] = down(grid[row]![col]!, off);
  });
  return out;
}

const endOf = (rows: Cell[][]): number => rows.findIndex((_, r) => r > 0 && saysTotal(labelOf(rows, r), true));
/** The lines that share something: those over the first total. */
function peopleOf(rows: Cell[][]): number[] {
  const end = endOf(rows);
  return rows.map((_, r) => r).slice(1, end < 0 ? undefined : end).filter((r) => rows[r]!.some((cell) => !isEmpty(cell)));
}

const OVER = /\/\s*\$?([A-Z])\$?(\d{1,3})(?![\w(:])/g;
/** « =1950*B2/$B$4 » where row 4 is the last person and row 5 the total: each has a share of all of them, and not of the last one. */
export function ofAllOfThem(rows: Cell[][], columns: number, words: string): void {
  const [end, people] = [endOf(rows), peopleOf(rows)];
  if (!SHARES.test(fold(words)) || people.length < 2 || end !== people.length + 1) return;
  for (let c = 1; c < columns; c += 1) {
    const over = people.map((r) => [...(rows[r]![c]?.formula ?? "").matchAll(OVER)]);
    const letter = over[0]![0]?.[1];
    const from = letter ? letter.charCodeAt(0) - 65 : c;
    if (from === c || over.some((found) => found.length !== 1 || found[0]![1] !== letter || Number(found[0]![2]) !== end)) continue;
    // The rest is one's own figure, times an amount.
    const own = (r: number): boolean => new RegExp(`^=\\s*(?:[\\d.]+\\s*\\*\\s*)?\\$?${letter}${r + 1}(?:\\s*\\*\\s*[\\d.]+)?$`).test(rows[r]![c]!.formula!.replace(OVER, ""));
    const total = rows[end]![from]?.formula?.replaceAll("$", "");
    if (!people.every(own) || (total && total !== `=SUM(${letter}2:${letter}${end})`)) continue;
    const all = total ? `$${letter}$${end + 1}` : `SUM($${letter}$2:$${letter}$${end})`;
    for (const r of people) rows[r]![c] = { ...rows[r]![c]!, formula: rows[r]![c]!.formula!.replace(OVER, () => `/${all}`) };
  }
}

const UNKNOWN = /^=\s*([A-Z])\d{1,3}(?:\s*([-+])\s*(\d+(?:\.\d+)?))?$/;
/**
 * « =X-8 » for one and « =X » for the others, where the sheet has no column X: the unknown of a sum that was not worked out.
 * With one amount in the request, and one difference, there is one way to share it.
 */
export function unknownShare(rows: Cell[][], columns: number, words: string): void {
  const [people, said] = [peopleOf(rows), fold(words)];
  if (!SHARES.test(said) || people.length < 2) return;
  for (let c = 1; c < columns; c += 1) {
    const read = people.map((r) => UNKNOWN.exec(rows[r]![c]?.formula ?? ""));
    const letter = read[0]?.[1];
    if (!letter || letter.charCodeAt(0) - 65 < columns || read.some((m) => m?.[1] !== letter)) continue;
    const odd = read.filter((m) => m![2]);
    const [, , sign = "", gap = ""] = odd[0] ?? [];
    const given = [...numbersIn(words)];
    const wholes = given.filter((n) => n > 1 && n !== Number(gap) && n !== people.length);
    if (!odd.length || odd.length === people.length || odd.some((m) => m![2] !== sign || m![3] !== gap) || !given.includes(Number(gap)) || wholes.length !== 1 || !(sign === "-" ? LESS : MORE).test(said)) continue;
    const usual = `(${wholes[0]}${sign === "-" ? "+" : "-"}${odd.length > 1 ? `${odd.length}*` : ""}${gap})/${people.length}`;
    people.forEach((r, i) => { rows[r]![c] = { ...rows[r]![c]!, formula: `=${usual}${read[i]![2] ? `${sign}${gap}` : ""}` }; });
    // Its total was written with the same unknown.
    const total = rows[endOf(rows)]?.[c];
    if (total?.formula && outside(rows, columns, total.formula)) rows[endOf(rows)]![c] = { ...total, value: null, formula: `=SUM(${toA1(people[0]!, c)}:${toA1(people.at(-1)!, c)})` };
  }
}

/** A formula that reads past the last column or the last line of the table: nothing stands there. An area that goes on past the last line still holds the lines. */
const outside = (rows: Cell[][], columns: number, formula: string): boolean =>
  readBy(formula.replace(/(\$?[A-Z]\$?\d{1,3}):\$?[A-Z]\$?\d{1,3}/g, "$1")).some(({ row, col }) => col >= columns || row >= rows.length);
export const readsNothing = (table: Cell[][], columns: number): string[] =>
  table.flatMap((row, r) => row.slice(0, columns).flatMap((cell, c) => (cell.formula && outside(table, columns, cell.formula) ? [toA1(r, c)] : [])));

const RUN = /^=\s*SUM\(([A-Z])(\d{1,3}):\1(\d{1,3})\)$/;
const TOTAL = /^\W*(?:grand total|totals?|totaux|total general)\W*$/;
const ASIDE = /\b(?:left|rest|remain\w*|balance|paid|deposit|refund|change|before|after|reste\w*|solde|acompte|depot|paye\w*|verse\w*|rembours\w*|avant|apres|dont|including|of which)\b|%/;
/** « Total =SUM(B2:B3) » under three lines of figures: the last of them was not counted. */
export function lastLineToo(rows: Cell[][]): void {
  rows.forEach((row, r) => row.forEach((cell, c) => {
    const [, col, first, last] = RUN.exec(cell.formula ?? "") ?? [];
    if (!c || !col || col !== toA1(0, c)[0] || Number(first) !== 2 || Number(last) !== r - 1 || !TOTAL.test(labelOf(rows, r))) return;
    const lines = rows.slice(1, r);
    const plain = lines.every((line, i) => typeof line[c]?.value === "number" && !line[c]!.formula && line[c]!.format === lines[0]![c]!.format && !SUB.test(labelOf(rows, i + 1)) && !saysTotal(labelOf(rows, i + 1), true) && !ASIDE.test(labelOf(rows, i + 1)));
    if (plain) rows[r]![c] = { ...cell, formula: `=SUM(${col}2:${col}${r})` };
  }));
}
