import { columnName, parseA1, shiftFormula, toA1, type A1Range, type Cell, type Sheet } from "@cocoon/shared";
import { amountIn } from "./invoices/amounts.js";
import { fold, keywords } from "./language.js";
import { isEmpty, width } from "./sheets.js";

/** What belongs together in a sheet: the columns of one table, its rows of data, its totals. */
export interface Table { from: number; to: number }

const filled = (row: Cell[] | undefined, { from, to }: Table): Cell[] => (row ?? []).slice(from, to + 1).filter((c) => !isEmpty(c));
const isText = (cell: Cell | undefined): boolean => typeof cell?.value === "string" && !cell.formula && cell.format !== "date" && cell.value !== "";

/** The columns of a range, widened to the whole table: up to an empty column on each side. */
export function tableAt(sheet: Sheet, at: A1Range): Table {
  const end = at.endRow > at.startRow ? at.endRow : sheet.rows.length - 1;
  const lines = sheet.rows.slice(Math.max(0, at.startRow - 1), end + 1);
  const used = (col: number): boolean => lines.some((row) => !isEmpty(row[col]));
  let { startCol: from, endCol: to } = at;
  while (from > 0 && used(from - 1)) from -= 1;
  while (to + 1 < width(sheet) && used(to + 1)) to += 1;
  return { from, to };
}

/**
 * A small table right beside a long one, « F2:H6 » where A to E go on for twenty rows: its own columns.
 * The amounts under a table (tax, total) are fewer than its rows, and are no reason to part them.
 */
export function smallTable(sheet: Sheet, at: A1Range): Table | null {
  const own = { from: at.startCol, to: at.endCol };
  // One column that is not full yet is a part of the table.
  if (own.from === own.to) return null;
  const under = sheet.rows.map((_, r) => r).slice(at.endRow + 1);
  const beside = under.filter((r) => sheet.rows[r]!.some((cell, col) => (col < own.from || col > own.to) && !isEmpty(cell)));
  return beside.length > at.endRow - at.startRow + 2 && under.every((r) => !filled(sheet.rows[r], own).length || isTotal(sheet, r, own)) ? own : null;
}

const AFTER = "(?:[ :]*$|[ ]*[(:-]|[ ]+(?:before|after|with|without|incl|excl|avant|apres|avec|sans|ht|ttc|general|due?|owing|\\d{4})\\b)";
const PLAIN_TOTAL = new RegExp(`^\\W*(?:sub-?total|sous-total|grand total|totals?|totaux)${AFTER}`);
const TOTAL_LABEL = /^(?:sub-?total|sous-total|grand total|totals?|totaux)\b/;
const SUMS = /\b(?:SUM|SOMME|SUBTOTAL|SOUS\.TOTAL)\(/i;

/** « Total », « Total before tax », and « Total sales » only when it adds up: « Total Energies » is a client. */
export function saysTotal(label: string, adds: boolean): boolean {
  const words = fold(label).trim();
  return PLAIN_TOTAL.test(words) || (adds && TOTAL_LABEL.test(words));
}

export function isTotal(sheet: Sheet, r: number, table: Table): boolean {
  const row = sheet.rows[r] ?? [];
  const cells = filled(row, table);
  const label = cells[0]?.value;
  if (typeof label !== "string" || !saysTotal(label, true)) return false;
  const others = cells.slice(1);
  const adds = (!others.length && table.to > table.from) || others.some((c) => SUMS.test(c.formula ?? "")) || row.some((cell, col) => {
    if (typeof cell.value !== "number" || col < table.from || col > table.to) return false;
    let sum = 0;
    let count = 0;
    for (let up = r - 1; up >= 0 && typeof sheet.rows[up]?.[col]?.value === "number"; up -= 1, count += 1) sum += sheet.rows[up]![col]!.value as number;
    return count > 1 && Math.abs(sum - cell.value) < 0.005;
  });
  return saysTotal(label, adds);
}

/**
 * Titles stand at the top of their table, in words: in bold or over figures, and that is sure. Over words
 * alone, the first line is only « maybe » a line of titles, as is one after an empty line.
 */
function heads(sheet: Sheet, r: number, table: Table): "yes" | "maybe" | "no" {
  const cells = filled(sheet.rows[r], table);
  if (!cells.length || !cells.every(isText) || (r > 0 && filled(sheet.rows[r - 1], table).length > 1)) return "no";
  const under = sheet.rows.slice(r + 1, r + 6);
  if (cells.some((c) => c.bold) || sheet.rows[r]!.some((cell, col) => col >= table.from && col <= table.to && isText(cell) && under.filter((row) => typeof row[col]?.value === "number").length * 2 > under.length)) return "yes";
  if (r === 0) return "maybe";
  if (filled(sheet.rows[r - 1], table).length) return "no";
  // Titles, an empty line, then the data: what stands above has as many words and is the line of titles.
  const above = titlesOver(sheet, r, table);
  return above !== null && filled(sheet.rows[above], table).length >= cells.length ? "no" : "maybe";
}

/** The line of titles over a row, also when empty lines stand between them. */
export function titlesOver(sheet: Sheet, r: number, table: Table): number | null {
  const above = sheet.rows.slice(0, r).findLastIndex((row) => filled(row, table).length > 0);
  return above >= 0 && heads(sheet, above, table) !== "no" ? above : null;
}

/** The rows of data of a range: not the titles, the totals, the notes under the table or the table that follows. */
export function rowsOf(sheet: Sheet, at: A1Range, table: Table): number[] {
  const end = Math.min(at.endRow > at.startRow ? at.endRow : Infinity, sheet.rows.length - 1);
  const rows: number[] = [];
  let gap = false;
  for (let r = at.startRow; r <= end; r += 1) {
    const count = filled(sheet.rows[r], table).length;
    const head = count ? heads(sheet, r, table) : "no";
    if (!count) gap ||= rows.length > 0;
    else if (head === "yes" && rows.length) break;
    else if (head !== "no" && !rows.length) continue;
    else if (!isTotal(sheet, r, table) && !(gap && count < 2)) rows.push(r);
  }
  return rows;
}

/** Words stand in this cell, and in most of its column under the titles. */
export function mostlyWords(sheet: Sheet, row: number, col: number): boolean {
  if (row === 0 || !isText(sheet.rows[row]?.[col])) return false;
  const others = sheet.rows.slice(1).filter((_, r) => r + 1 !== row).map((line) => line[col]).filter((c) => !isEmpty(c));
  return others.length > 1 && others.filter(isText).length * 2 > others.length;
}

/** « - », « n/a », « to calculate »: the place of a figure, and nothing to lose. */
const TO_COME = /^(?:[^\p{L}\d]*|\W*(?:n\/?a|n\.a\.?|tbd|tba|s\/?o|to (?:calculate|come|fill in|do)|a (?:calculer|venir|remplir|completer|faire|determiner)|none|aucune?|unknown|inconnue?|pending)\W*)$/u;
/** The first thing typed by a person, words or a day, in the cells that a formula would go down over. « 28 $ » is an amount. */
export const typedUnder = (sheet: Sheet, rows: readonly number[], col: number): Cell | undefined =>
  rows.map((r) => sheet.rows[r]?.[col]).find((c) => !isEmpty(c) && !c!.formula && (c!.format === "date" || (typeof c!.value === "string" && !TO_COME.test(fold(c!.value)) && amountIn(c!.value.trim(), true) === null)));
/** « Put the names in capitals », « fill column C »: the request says which column it is about. */
export function namesColumn(request: string, sheet: Sheet, row: number, col: number): boolean {
  const said = new Set(keywords(request));
  const title = sheet.rows.slice(0, row).findLast((line) => isText(line[col]))?.[col]?.value ?? "";
  return keywords(String(title)).some((word) => said.has(word)) || new RegExp(`\\b(?:column|colonne) ${columnName(col)}\\b`, "i").test(request);
}

/** « A2="x" AND B2>5 »: said between two tests, in a formula it goes before them. */
export function joined(test: string): string {
  for (const [word, name] of [["OR|OU", "OR"], ["AND|ET", "AND"]] as const) {
    const parts = [""];
    let depth = 0;
    for (const piece of test.match(new RegExp(`"[^"]*"|[()]|\\s(?:${word})\\s+|[^"()\\s]+|\\s+|"`, "gi")) ?? []) {
      depth += piece === "(" ? 1 : piece === ")" ? -1 : 0;
      if (depth === 0 && new RegExp(`^\\s(?:${word})\\s+$`, "i").test(piece)) parts.push("");
      else parts[parts.length - 1] += piece;
    }
    if (parts.length > 1 && parts.every((part) => part.trim())) return `${name}(${parts.map((part) => joined(part.trim())).join(",")})`;
  }
  return test;
}

/** What was taken for the table was a guess: something stands beside it, in it or under it, or its titles are not sure. */
export function guessed(sheet: Sheet, at: A1Range, table: Table, rows: number[]): boolean {
  const [first] = rows;
  if (first === undefined) return false;
  const above = first > 0 ? heads(sheet, first - 1, table) : "yes";
  return rows.some((r, i) => i > 0 && r !== rows[i - 1]! + 1)
    || rows.some((r) => sheet.rows[r]!.some((cell, col) => (col < table.from || col > table.to) && !isEmpty(cell)))
    || above === "no" || (above === "maybe" && at.startRow < first)
    || rowsOf(sheet, { ...at, endRow: at.startRow }, table).length > rows.length;
}

const REFS = /\$?[A-Z]{1,2}\$?\d{1,5}(?::\$?[A-Z]{1,2}\$?\d{1,5})?(?![\w(])/g;
const bare = (formula: string): string => formula.replace(/"[^"]*"/g, '""');
/** The cells of this sheet that a formula names. */
export function cellsIn(formula: string): Array<{ row: number; col: number }> {
  return (bare(formula).replace(/(?:'[^']*'|[\p{L}\w.]+)!\$?[A-Z]+\$?\d+(?::\$?[A-Z]+\$?\d+)?/gu, "").match(REFS) ?? []).flatMap((ref) => {
    const at = parseA1(ref.replace(/\$/g, ""));
    if (!at) return [];
    return Array.from({ length: Math.min(5000, at.endRow - at.startRow + 1) }, (_, r) => Array.from({ length: at.endCol - at.startCol + 1 }, (__, c) => ({ row: at.startRow + r, col: at.startCol + c }))).flat();
  });
}

/** « =E9+SUM(E8:E9) »: the cell that a sum adds twice. */
export function countedTwice(formula: string): string | null {
  const term = String.raw`(?:(?:SUM|SOMME)\([^()]*\)|\$?[A-Z]{1,2}\$?\d{1,5})`;
  if (!new RegExp(String.raw`^=\s*${term}(?:\s*[-+]\s*${term})+$`, "i").test(formula)) return null;
  const added = [...formula.replace("=", "+").matchAll(new RegExp(String.raw`\+\s*(${term})`, "gi"))].flatMap((m) => cellsIn(m[1]!)).map(({ row, col }) => toA1(row, col));
  return added.find((ref, i) => added.indexOf(ref) !== i) ?? null;
}

/** Written for one row and given to all: « $B$2 » is the cell of that row, « $F$1 » beside the table and « $B$2:$B$9 » are not. */
export function forEachRow(formula: string, rows: number[], table: Table): string {
  return formula.replace(/"[^"]*"|(?<![:\w$])('[^']*'!|[\p{L}\w.]+!)?(\$?)([A-Z]{1,2})\$(\d{1,5})(?![\w(:])/gu, (all, sheet: string | undefined, dollar: string | undefined, letters: string | undefined, row: string | undefined) => {
    if (!letters || sheet) return all;
    const { startCol: col } = parseA1(`${letters}1`)!;
    return col >= table.from && col <= table.to && rows.includes(Number(row) - 1) ? `${dollar}${letters}${row}` : all;
  });
}

/** The rows a formula speaks of, those it names without « $ ». None: it says the same of every row. */
export const rowsNamed = (formula: string): number[] =>
  [...bare(formula).matchAll(/(?<![\w$!.])\$?[A-Z]{1,2}(\d{1,5})(?![\w(])/g)].map((m) => Number(m[1]) - 1);

export const forRow = (formula: string, written: number, row: number): string => shiftFormula(formula, row - written, 0);

/** « SUMIF($C$2:$C$16,C2,D2) »: a spreadsheet adds as many cells as were looked at, and copied down it would start lower each time. */
export const wholeSums = (formula: string): string =>
  formula.replace(/\b((?:SUM|AVERAGE)IF\(\s*\$?[A-Z]{1,2}\$?(\d{1,5}):\$?[A-Z]{1,2}\$?(\d{1,5})\s*,[^,()]*,\s*)\$?([A-Z]{1,2})\$?(\d{1,5})(?=\s*\))/g,
    (_all, start: string, first: string, last: string, col: string, row: string) => `${start}$${col}$${row}:$${col}$${Number(row) + Number(last) - Number(first)}`);

const told = (sheet: Sheet, row: number, col: number): string => `${toA1(row, col)} (${String(sheet.rows[row]![col]!.value).slice(0, 40)})`;

/** « About 30 » where a figure is needed: the calculation goes on without it, so the person must know. */
export function unreadIn(sheet: Sheet, formula: string, failed: boolean): string[] {
  const areas = failed ? [formula] : [...formula.matchAll(/\b(?:SUM|SOMME|AVERAGE|MOYENNE|MIN|MAX)\(([^()]*)\)/gi)].map((m) => m[1]!);
  // « 08:00 » and « 2026-03-12 » are read as they are.
  const found = areas.flatMap(cellsIn).filter(({ row, col }) => isText(sheet.rows[row]?.[col]) && !/^\s*(?:\d{1,2}:\d\d(?::\d\d)?|\d{4}-\d\d-\d\d)\s*$/.test(String(sheet.rows[row]![col]!.value)));
  // A sum starts at the first number: the words with a figure just above it were left out.
  if (!failed) for (const { row, col } of areas.flatMap((area) => cellsIn(area).slice(0, 1))) {
    for (let up = row - 1; up > 0 && isText(sheet.rows[up]?.[col]) && /\d/.test(String(sheet.rows[up]![col]!.value)) && !isEmpty(sheet.rows[up - 1]?.[col]); up -= 1) found.push({ row: up, col });
  }
  return [...new Set(found.map(({ row, col }) => told(sheet, row, col)))];
}

/** « H4>10% » where the formula in H4 shows nothing yet: a spreadsheet finds that larger than any number, and nobody means it. */
export const nothingYet = (sheet: Sheet, test: string): string =>
  test.replace(/(?<![\w$!.:])(\$?[A-Z]{1,2}\$?\d{1,5})\s*>=?\s*-?[\d.]+%?/g, (all, ref: string) => {
    const at = parseA1(ref.replace(/\$/g, ""));
    const cell = at ? sheet.rows[at.startRow]?.[at.startCol] : undefined;
    return cell?.value === "" ? "FALSE" : all;
  });

/** « =D5-D6 » where D6 is « =-D5*10% »: what is taken away already is added, or it would come back. */
export const takenOnce = (rows: Cell[][], formula: string): string =>
  formula.includes('"') ? formula : formula.replace(/(?<=[\w)%]\s*)-(?=\s*(\$?[A-Z]{1,2}\$?\d{1,5})(?![\w(:!]))/g, (minus, ref: string) => {
    const at = parseA1(ref.replace(/\$/g, ""))!;
    const taken = rows[at.startRow]?.[at.startCol];
    return /^=\s*-(?:[^-+()]|\([^()]*\))+$/.test(taken?.formula ?? "") && !(Number(taken!.value) > 0) ? "+" : minus;
  });

/**
 * « =F2+G2-H2 » where G2 shows nothing, since no tax is due there: a spreadsheet cannot add that, and SUM can.
 * A row that lacks a figure shows nothing still. Null when the formulas are no such sums, or need no change.
 */
export function sumsOfCells(sheet: Sheet, formulas: string[]): string[] | null {
  const cell = (ref: string): Cell | undefined => { const { row, col } = cellsIn(ref)[0]!; return sheet.rows[row]?.[col]; };
  const figures = (col: number): boolean => sheet.rows.some((row) => typeof row[col]?.value === "number");
  const nothing = (ref: string): boolean => cell(ref)?.value === "" && Boolean(cell(ref)!.formula);
  // Empty under a title of figures is a figure to come; empty among words is an answer.
  const waits = (ref: string): boolean => nothing(ref) && cellsIn(cell(ref)!.formula!).some(({ row, col }) => ["", null, undefined].includes(sheet.rows[row]?.[col]?.value as string | null | undefined) && figures(col));
  const lines = formulas.map((formula) => (/^=\s*\$?[A-Z]{1,2}\$?\d{1,5}(?:\s*[-+]\s*\$?[A-Z]{1,2}\$?\d{1,5})+$/.test(formula) ? formula.replace("=", "+").replace(/\s/g, "").match(/[-+][^-+]+/g)! : []));
  if (lines.some((line) => !line.length || line.some((one) => isText(cell(one.slice(1)))))) return null;
  const holds = lines.map((line) => line.map((one) => (waits(one.slice(1)) ? "waits" : nothing(one.slice(1)) ? "nothing" : "figure")));
  if (!holds.some((line) => line.includes("nothing"))) return null;
  // The first cell that is empty in each row that waits, and in no other, says so.
  const sign = holds.some((line) => line.includes("waits")) ? holds[0]!.findIndex((_, i) => holds.every((line) => (line[i] === "waits") === line.includes("waits") && line[i] !== "nothing")) : null;
  if (sign === -1) return null;
  return lines.map((line) => {
    const [plus, minus] = ["+", "-"].map((mark) => line.filter((one) => one.startsWith(mark)).map((one) => one.slice(1)).join(","));
    const sum = `SUM(${plus})${minus ? `-SUM(${minus})` : ""}`;
    return sign === null ? `=${sum}` : `=IF(${line[sign]!.slice(1)}="","",${sum})`;
  });
}

/** Rows whose words are held against a number, « =C2>15 »: a spreadsheet finds words larger than any number. */
export function unreadBeside(sheet: Sheet, test: string): string[] {
  return [...bare(test).matchAll(/(?<![\w$!.])(\$?[A-Z]{1,2}\$?\d{1,5})\s*[<>]=?\s*-?[\d$A-Z]/g)].flatMap((m) => cellsIn(m[1]!)).filter(({ row, col }) => isText(sheet.rows[row]?.[col])).map(({ row, col }) => told(sheet, row, col));
}
