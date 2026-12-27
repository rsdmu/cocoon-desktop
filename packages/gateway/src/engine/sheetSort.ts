import { areasRead, moveRow, parseA1, toA1, type Cell, type Sheet } from "@cocoon/shared";
import type { Table } from "./sheetRows.js";
import type { Placed } from "./sheets.js";

/** The rows of one table in a new order: `order[i]` goes to the place of `rows[i]`. */
export interface NewOrder { sheet: Sheet; table: Table; rows: number[]; order: number[] }

const cellsOf = function* (sheet: Sheet): Generator<{ row: number; col: number; formula: string }> {
  for (const [row, line] of sheet.rows.entries()) for (const [col, cell] of line.entries()) if (cell?.formula) yield { row, col, formula: cell.formula };
};

/** Whether a formula reads some of the rows, and not the whole table: `own` is the row it stands in, which it may read. */
function readsSome(formula: string, home: string, { sheet, table, rows }: NewOrder, own: number | null): boolean {
  const [first, last] = [rows[0]!, rows.at(-1)!];
  return areasRead(formula, home).some(({ sheet: name, range }) =>
    name.toLowerCase() === sheet.name.toLowerCase()
    && range.startCol <= table.to && range.endCol >= table.from && range.startRow <= last && range.endRow >= first
    && !(range.startRow === own && range.endRow === own) && !(range.startRow <= first && range.endRow >= last));
}

/** A balance that reads the row above, a growth since last year: in another order they say something else. The first such cell, or null. */
export function heldByOrder(sorted: NewOrder): string | null {
  const { sheet, table } = sorted;
  const rows = new Set(sorted.rows);
  for (const { row, col, formula } of cellsOf(sheet)) if (rows.has(row) && col >= table.from && col <= table.to && readsSome(formula, sheet.name, sorted, row)) return toA1(row, col);
  return null;
}

export const inOrder = ({ sheet, table, rows, order }: NewOrder): Placed[] =>
  rows.flatMap((to, i) => Array.from({ length: table.to - table.from + 1 }, (_, n): Placed => {
    const cell = sheet.rows[order[i]!]?.[table.from + n];
    return { row: to, col: table.from + n, cell: cell?.formula ? { ...cell, formula: moveRow(cell.formula, sheet.name, order[i]!, to, table) } : (cell ?? null) };
  }));

const near = (a: Cell | undefined, b: Cell | undefined): boolean =>
  a?.error === b?.error && (a?.value === b?.value || (typeof a?.value === "number" && typeof b?.value === "number" && Math.abs(a.value - b.value) <= 1e-9 * Math.max(1, Math.abs(a.value))));

/** A row that moves keeps its figures, whatever its formulas are: the first cell that does not, or null. A row that counts itself starts again. */
export function changedBy({ sheet, table, rows, order }: NewOrder, after: Sheet): string | null {
  for (const [i, to] of rows.entries()) for (let col = table.from; col <= table.to; col += 1) {
    const was = sheet.rows[order[i]!]?.[col];
    if (was?.formula && !/\b(?:ROW|LIGNE)\(/i.test(was.formula) && !near(was, after.rows[to]?.[col])) return toA1(order[i]!, col);
  }
  return null;
}

/** Outside of the table, « =B2 » named the row of somebody: another one stands there now. */
export function readingMoved(sheets: Sheet[], sorted: NewOrder): string[] {
  const { sheet, table } = sorted;
  const rows = new Set(sorted.rows);
  return sheets.flatMap((one) => [...cellsOf(one)]
    .filter(({ row, col, formula }) => !(one.id === sheet.id && rows.has(row) && col >= table.from && col <= table.to) && readsSome(formula, one.name, sorted, null))
    .map(({ row, col }) => `${one.id === sheet.id ? "" : `${one.name}!`}${toA1(row, col)}`));
}

/** Where a cell stands once the rows are in order. */
export function placeAfter({ table, rows, order }: NewOrder, ref: string): string {
  const { startRow, startCol } = parseA1(ref)!;
  const at = order.indexOf(startRow);
  return at < 0 || startCol < table.from || startCol > table.to ? ref : toA1(rows[at]!, startCol);
}
