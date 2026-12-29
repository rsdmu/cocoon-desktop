import { columnName, recalculate, toA1, type Cell, type LocaleCode, type Sheet } from "@cocoon/shared";
import { fold } from "./language.js";
import { isTotal, rowsOf, tableAt, titlesOver, type Table } from "./sheetRows.js";
import { isEmpty, isNumber, width, type Edit, type Placed } from "./sheets.js";

/** « Category | Purchases | Total » names columns: it is no line of totals. */
const isTitles = (row: Cell[], r: number): boolean => r === 0 || (row.filter((c) => typeof c?.value === "string" && !isEmpty(c) && !c.formula).length > 2 && !row.some(isNumber));

/** The total that is asked for stands there already. */
export const isSummed = (sheet: Sheet, columns: number[]): boolean => sheet.rows.some((row) => columns.some((col) => SUM_CELL.test(row[col]?.formula ?? "")));
const SUM_CELL = /^=\s*(?:SUM|SOMME)\(/i;

const MOST_NAMES = 60;
/** « <18 », « A* »: SUMIF would read a sign and not a name. */
const SIGN = /[<>=*?~]/;
/** The small table, the rows it adds up, and each column with the one it comes from. */
export interface ByName { cells: Placed[]; rows: number[]; columns: Array<{ from: number; to: number }> }

/** What the small table gives in all, against the rows it is made of: a name that a spreadsheet reads in another way would lack its figures. */
export function missedBy(sheet: Sheet, { cells, rows, columns }: ByName): boolean {
  const sum = (values: Array<Cell | undefined>): number => values.reduce((all, cell) => all + (isNumber(cell) ? cell!.value as number : 0), 0);
  return columns.some(({ from, to }) => {
    const [given, made] = [sum(rows.map((r) => sheet.rows[r]?.[from])), sum(cells.filter((p) => p.col === to && p.cell?.formula).map((p) => sheet.rows[p.row]?.[to]))];
    return Math.abs(given - made) > 1e-6 * Math.max(1, Math.abs(given));
  });
}

/** A small table beside the sheet: each name of a column once, with the sum of its rows. Rows without a name have their own line. */
export function sumsBy(sheet: Sheet, columns: number[], by: number, locale: LocaleCode): ByName | null {
  const table = tableAt(sheet, { startRow: 0, endRow: sheet.rows.length - 1, startCol: Math.min(by, ...columns), endCol: Math.max(by, ...columns) });
  const rows = rowsOf(sheet, { startRow: 0, endRow: 0, startCol: table.from, endCol: table.to }, table);
  const [first, last] = [rows[0], rows.at(-1)];
  const sums = columns.filter((col) => col !== by && rows.some((r) => isNumber(sheet.rows[r]![col])));
  if (first === undefined || last === undefined || !sums.length) return null;
  const names = new Map<string, Cell | undefined>();
  // SUMIF does not see capitals, and sees accents and spaces: a name is the same here when it is the same there.
  for (const r of rows) {
    const cell = sheet.rows[r]![by];
    const name = String(cell?.value ?? "").toLowerCase();
    if (!names.has(name) && (name || sums.some((col) => isNumber(sheet.rows[r]![col])))) names.set(name, cell);
  }
  // A subtotal between the rows has no name either, and would be added to those without one.
  const mixed = names.has("") && sheet.rows.some((row, r) => r > first && r < last && !rows.includes(r) && isEmpty(row[by]) && sums.some((col) => isNumber(row[col])));
  if (mixed || names.size > MOST_NAMES || ![...names.keys()].some(Boolean)) return null;
  const free = width(sheet) + 1;
  const titles = titlesOver(sheet, first, table);
  const author = "cocoon" as const;
  const heads = titles === null ? [] : [by, ...sums].map((col, i): Placed => ({ row: titles, col: free + i, cell: { value: sheet.rows[titles]![col]?.value ?? null, bold: true, author } }));
  const area = (col: number, fixed: string): string => `${fixed}${columnName(col)}$${first + 1}:${fixed}${columnName(col)}$${last + 1}`;
  const signs = [...names.keys()].some((name) => SIGN.test(name));
  const cells = [...heads, ...[...names].flatMap(([name, cell], i): Placed[] => {
    const row = first + i;
    const label: Cell = name ? { value: cell!.value, author, ...(cell!.format ? { format: cell!.format } : {}) } : { value: locale === "fr" ? "(vide)" : "(blank)", author };
    const test = name ? `$${columnName(free)}${row + 1}` : '""';
    return [{ row, col: free, cell: label }, ...sums.map((col, n): Placed => {
      const format = rows.map((r) => sheet.rows[r]![col]?.format).find(Boolean);
      return { row, col: free + 1 + n, cell: { value: null, formula: signs ? `=SUMPRODUCT((${area(by, "$")}=${test})*1,${area(col, "")})` : `=SUMIF(${area(by, "$")},${test},${area(col, "")})`, author, ...(format ? { format } : {}) } };
    })];
  })];
  return { cells, rows, columns: sums.map((from, n) => ({ from, to: free + 1 + n })) };
}

/**
 * Totals written by code: under each column of numbers (or those named), or in the « Total » row
 * that is there and empty. No model is trusted with the addresses.
 */
export function sumsFor(sheet: Sheet, fn: "SUM" | "AVERAGE", locale: LocaleCode, only?: { columns: number[]; end: number | null; table?: Table }): Placed[] {
  const table = only?.table ?? (only?.columns.length ? tableAt(sheet, { startRow: 0, endRow: sheet.rows.length - 1, startCol: Math.min(...only.columns), endCol: Math.max(...only.columns) }) : { from: 0, to: width(sheet) });
  const own = (row: Cell[]): Cell[] => row.slice(table.from, table.to + 1);
  // Named columns are those of one table: its total stands under it, and not under the notes or a longer table beside.
  const room = only && only.end !== null && own(sheet.rows[only.end + 1] ?? []).every(isEmpty) ? only.end : undefined;
  const last = room ?? (only ? rowsOf(sheet, { startRow: 0, endRow: 0, startCol: table.from, endCol: table.to }, table).at(-1) : undefined) ?? sheet.rows.findLastIndex((row) => row.some((c) => !isEmpty(c)));
  if (last < 1) return [];
  const label = fn === "SUM" ? "Total" : locale === "fr" ? "Moyenne" : "Average";
  const named = sheet.rows.findIndex((row, r) => !isTitles(own(row), r) && own(row).some((c) => typeof c?.value === "string" && /^(?:grand )?(?:totals?|totaux|total general|average|moyennes?)\s*:?$/.test(fold(c.value).trim())));
  const target = named > 0 && own(sheet.rows[named]!).some((c) => fold(String(c?.value ?? "")).startsWith(fold(label).slice(0, 5))) ? named : named > 0 ? Math.max(last + 1, named + 1) : last + 1;
  const end = named > 0 ? Math.min(named, target) - 1 : last;
  const data = new Set(rowsOf(sheet, { startRow: 0, endRow: 0, startCol: table.from, endCol: table.to }, table));
  const cells: Placed[] = [];
  for (let col = 0; col < width(sheet); col += 1) {
    if (only?.columns.length && !only.columns.includes(col)) continue;
    let first = -1;
    let bottom = -1;
    let count = 0;
    for (let row = 0; row <= end; row += 1) {
      const cell = sheet.rows[row]?.[col];
      // A formula of this answer that does not work yet is put right, or taken out, after its total is written.
      if (!isNumber(cell) && !(cell?.error && cell.author === "cocoon")) continue;
      if (first < 0) first = row;
      bottom = row;
      if (isNumber(cell)) count += 1;
    }
    const format = sheet.rows[bottom]?.[col]?.format;
    // « environ 80 » under the last number is in the sum's range, so that it is told as not counted.
    for (let row = bottom + 1; bottom >= 0 && row <= Math.min(end, last) && !isTotal(sheet, row, table); row += 1) if (data.has(row) && !isEmpty(sheet.rows[row]![col])) bottom = row;
    // An amount that is not there yet belongs to the sum: it counts once it is filled in.
    while (bottom >= 0 && bottom < Math.min(end, last) && isEmpty(sheet.rows[bottom + 1]?.[col]) && own(sheet.rows[bottom + 1]!).filter((c) => !isEmpty(c)).length > 1) bottom += 1;
    const title = fold(String(sheet.rows[Math.max(0, first - 1)]?.[col]?.value ?? ""));
    if (count < (only?.columns.length ? 1 : 2) || (!only?.columns.length && /^(?:year|annee|date|id|no|numero|#|code|month|mois)\b/.test(title)) || !isEmpty(sheet.rows[target]?.[col])) continue;
    cells.push({ row: target, col, cell: { value: null, formula: `=${fn}(${toA1(first, col)}:${toA1(bottom, col)})`, bold: true, author: "cocoon", ...(format ? { format } : {}) } });
  }
  if (!cells.length) return [];
  const free = cells[0]!.col - 1;
  // « Total sales » is written there already, further to the left.
  const said = sheet.rows[target]?.slice(only ? table.from : 0, Math.max(free, 0)).some((c) => typeof c?.value === "string" && !isEmpty(c));
  if (target !== named && !said && free >= 0 && isEmpty(sheet.rows[target]?.[free])) cells.unshift({ row: target, col: free, cell: { value: label, bold: true, author: "cocoon" } });
  return cells;
}

/** Each total as one proposal; one that ends in an error is not proposed. */
export function totalsFor(sheet: Sheet, fn: "SUM" | "AVERAGE", locale: LocaleCode): Edit[] {
  const wanted = sumsFor(sheet, fn, locale);
  const rows = sheet.rows.map((row) => [...row]);
  for (const { row, col, cell } of wanted) {
    while (rows.length <= row) rows.push([]);
    while (rows[row]!.length <= col) rows[row]!.push({ value: null });
    rows[row]![col] = cell!;
  }
  const [done] = recalculate([{ ...sheet, rows }]);
  return wanted.map((one) => ({ ...one, cell: done!.rows[one.row]![one.col]! })).filter(({ cell }) => !cell.error).map((one) => ({ op: { op: "set_cells", sheetId: sheet.id, cells: [one] } }));
}
