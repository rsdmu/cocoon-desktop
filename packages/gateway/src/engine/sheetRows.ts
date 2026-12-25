import { parseA1, shiftFormula, toA1, type A1Range, type Cell, type Sheet } from "@cocoon/shared";
import { fold } from "./language.js";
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

const AFTER = "(?:[ :]*$|[ ]*[(:-]|[ ]+(?:before|after|with|without|incl|excl|avant|apres|avec|sans|ht|ttc|general|due?|owing|\\d{4})\\b)";
const PLAIN_TOTAL = new RegExp(`^\\W*(?:sub-?total|sous-total|grand total|totals?|totaux)${AFTER}`);
const TOTAL_LABEL = /^(?:sub-?total|sous-total|grand total|totals?|totaux)\b/;
const SUMS = /\b(?:SUM|SOMME|SUBTOTAL|SOUS\.TOTAL)\(/i;

/** « Total », « Total before tax », and « Total sales » only when it adds up: « Total Energies » is a client. */
export function saysTotal(label: string, adds: boolean): boolean {
  const words = fold(label).trim();
  return PLAIN_TOTAL.test(words) || (adds && TOTAL_LABEL.test(words));
}

function isTotal(sheet: Sheet, r: number, table: Table): boolean {
  const row = sheet.rows[r]!;
  const cells = filled(row, table);
  const label = cells[0]?.value;
  if (typeof label !== "string") return false;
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

/** Titles stand at the top of their table, in words: in bold, on the first line, or over figures. */
function isHead(sheet: Sheet, r: number, table: Table): boolean {
  const cells = filled(sheet.rows[r], table);
  if (!cells.length || !cells.every(isText) || (r > 0 && filled(sheet.rows[r - 1], table).length > 1)) return false;
  const under = sheet.rows.slice(r + 1, r + 6);
  return r === 0 || cells.some((c) => c.bold) || sheet.rows[r]!.some((cell, col) => col >= table.from && col <= table.to && isText(cell) && under.filter((row) => typeof row[col]?.value === "number").length * 2 > under.length);
}

/** The rows of data of a range: not the titles, the totals, the notes under the table or the table that follows. */
export function rowsOf(sheet: Sheet, at: A1Range, table: Table): number[] {
  const end = Math.min(at.endRow > at.startRow ? at.endRow : Infinity, sheet.rows.length - 1);
  const rows: number[] = [];
  let gap = false;
  for (let r = at.startRow; r <= end; r += 1) {
    const count = filled(sheet.rows[r], table).length;
    if (!count) gap ||= rows.length > 0;
    else if (isHead(sheet, r, table)) {
      if (rows.length) break;
    } else if (!isTotal(sheet, r, table) && !(gap && count < 2)) rows.push(r);
  }
  return rows;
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

/** Written for one row and given to all: « $B$2 » is the cell of that row, « $F$1 » beside the table is not. */
export function forEachRow(formula: string, rows: number[], table: Table): string {
  return formula.replace(/"[^"]*"|('[^']*'!|[\p{L}\w.]+!)?(\$?)([A-Z]{1,2})\$(\d{1,5})(?![\w(:])/gu, (all, sheet: string | undefined, dollar: string | undefined, letters: string | undefined, row: string | undefined) => {
    if (!letters || sheet) return all;
    const { startCol: col } = parseA1(`${letters}1`)!;
    return col >= table.from && col <= table.to && rows.includes(Number(row) - 1) ? `${dollar}${letters}${row}` : all;
  });
}

/** The row a formula speaks of: the first one it names without « $ ». None: it says the same of every row. */
export function rowNamed(formula: string): number | null {
  const found = /(?<![\w$!.])\$?[A-Z]{1,2}(\d{1,5})(?![\w(])/.exec(bare(formula));
  return found ? Number(found[1]) - 1 : null;
}

export const forRow = (formula: string, written: number, row: number): string => shiftFormula(formula, row - written, 0);

const told = (sheet: Sheet, row: number, col: number): string => `${toA1(row, col)} (${String(sheet.rows[row]![col]!.value).slice(0, 40)})`;

/** « About 30 » where a figure is needed: the calculation goes on without it, so the person must know. */
export function unreadIn(sheet: Sheet, formula: string, failed: boolean): string[] {
  const areas = failed ? [formula] : [...formula.matchAll(/\b(?:SUM|SOMME|AVERAGE|MOYENNE|MIN|MAX)\(([^()]*)\)/gi)].map((m) => m[1]!);
  const found = areas.flatMap(cellsIn).filter(({ row, col }) => isText(sheet.rows[row]?.[col]));
  // A sum starts at the first number: the words with a figure just above it were left out.
  if (!failed) for (const { row, col } of areas.flatMap((area) => cellsIn(area).slice(0, 1))) {
    for (let up = row - 1; up > 0 && isText(sheet.rows[up]?.[col]) && /\d/.test(String(sheet.rows[up]![col]!.value)) && !isEmpty(sheet.rows[up - 1]?.[col]); up -= 1) found.push({ row: up, col });
  }
  return [...new Set(found.map(({ row, col }) => told(sheet, row, col)))];
}

/** Rows whose words are held against a number, « =C2>15 »: a spreadsheet finds words larger than any number. */
export function unreadBeside(sheet: Sheet, test: string): string[] {
  return [...bare(test).matchAll(/(?<![\w$!.])(\$?[A-Z]{1,2}\$?\d{1,5})\s*[<>]=?\s*-?[\d$A-Z]/g)].flatMap((m) => cellsIn(m[1]!)).filter(({ row, col }) => isText(sheet.rows[row]?.[col])).map(({ row, col }) => told(sheet, row, col));
}
