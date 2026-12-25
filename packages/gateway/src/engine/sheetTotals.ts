import { recalculate, toA1, type Cell, type LocaleCode, type Sheet } from "@cocoon/shared";
import { fold } from "./language.js";
import { rowsOf, tableAt, type Table } from "./sheetRows.js";
import { isEmpty, isNumber, width, type Edit, type Placed } from "./sheets.js";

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
  const named = sheet.rows.findIndex((row) => own(row).some((c) => typeof c?.value === "string" && /^(?:grand )?(?:totals?|totaux|total general|average|moyennes?)\s*:?$/.test(fold(c.value).trim())));
  const target = named > 0 && own(sheet.rows[named]!).some((c) => fold(String(c?.value ?? "")).startsWith(fold(label).slice(0, 5))) ? named : named > 0 ? Math.max(last + 1, named + 1) : last + 1;
  const end = named > 0 ? Math.min(named, target) - 1 : last;
  const cells: Placed[] = [];
  for (let col = 0; col < width(sheet); col += 1) {
    if (only?.columns.length && !only.columns.includes(col)) continue;
    let first = -1;
    let bottom = -1;
    let count = 0;
    for (let row = 0; row <= end; row += 1) {
      if (!isNumber(sheet.rows[row]?.[col])) continue;
      if (first < 0) first = row;
      bottom = row;
      count += 1;
    }
    // An amount that is not there yet belongs to the sum: it counts once it is filled in.
    while (bottom >= 0 && bottom < Math.min(end, last) && isEmpty(sheet.rows[bottom + 1]?.[col]) && own(sheet.rows[bottom + 1]!).filter((c) => !isEmpty(c)).length > 1) bottom += 1;
    const title = fold(String(sheet.rows[Math.max(0, first - 1)]?.[col]?.value ?? ""));
    if (count < (only?.columns.length ? 1 : 2) || (!only?.columns.length && /^(?:year|annee|date|id|no|numero|#|code|month|mois)\b/.test(title)) || !isEmpty(sheet.rows[target]?.[col])) continue;
    const format = sheet.rows[bottom]?.[col]?.format;
    cells.push({ row: target, col, cell: { value: null, formula: `=${fn}(${toA1(first, col)}:${toA1(bottom, col)})`, bold: true, author: "cocoon", ...(format ? { format } : {}) } });
  }
  if (!cells.length) return [];
  const free = cells[0]!.col - 1;
  if (target !== named && free >= 0 && isEmpty(sheet.rows[target]?.[free])) cells.unshift({ row: target, col: free, cell: { value: label, bold: true, author: "cocoon" } });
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
