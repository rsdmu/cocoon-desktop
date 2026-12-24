import type { Block } from "@cocoon/shared";

export type Table = Extract<Block, { type: "table" }>;

/** Rows and columns. A row -1 is the one of the headings. */
const put = <T,>(list: T[], at: number, item: T): T[] => [...list.slice(0, at), item, ...list.slice(at)];
const cut = <T,>(list: T[], at: number): T[] => list.filter((_, i) => i !== at);
const mine = (table: Table, values: Partial<Table>): Table => ({ ...table, ...values, author: "user" });

export const cellAt = (table: Table, row: number, col: number): string => (row < 0 ? table.headers[col] : table.rows[row]?.[col]) ?? "";
export const widthOf = (table: Table): number => Math.max(table.headers.length, ...table.rows.map((r) => r.length), 1);

export function setCell(table: Table, row: number, col: number, text: string): Table {
  const line = Array.from({ length: Math.max(widthOf(table), col + 1) }, (_, i) => (i === col ? text : cellAt(table, row, i)));
  return row < 0 ? mine(table, { headers: line }) : mine(table, { rows: table.rows.map((r, i) => (i === row ? line : r)) });
}

export const addRow = (table: Table, at: number): Table => mine(table, { rows: put(table.rows, at, Array<string>(widthOf(table)).fill("")) });
export const removeRow = (table: Table, at: number): Table => mine(table, { rows: cut(table.rows, at) });
export const addCol = (table: Table, at: number): Table =>
  mine(table, { headers: put(table.headers, at, ""), rows: table.rows.map((r) => put(r, at, "")) });
export const removeCol = (table: Table, at: number): Table =>
  mine(table, { headers: cut(table.headers, at), rows: table.rows.map((r) => cut(r, at)) });

/** Cells copied from a sheet: they fill the table from here and make the room they need. */
export function pasteCells(table: Table, row: number, col: number, text: string): Table {
  const lines = text.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n").map((line) => line.split("\t"));
  let next = table;
  while (widthOf(next) < col + Math.max(...lines.map((l) => l.length))) next = addCol(next, widthOf(next));
  while (next.rows.length < row + lines.length) next = addRow(next, next.rows.length);
  lines.forEach((line, i) => line.forEach((value, j) => { next = setCell(next, row + i, col + j, value); }));
  return next;
}

const FIGURE = /^[-−(]?\s*[$€£]?\s*\d[\d\s.,\u00a0\u202f]*[%$€£]?\)?$/;

/** The columns that hold only amounts: they line up at the right, as on a printed page. */
export const figures = (table: Table): boolean[] => Array.from({ length: widthOf(table) }, (_, col) => {
  const cells = table.rows.map((_row, row) => cellAt(table, row, col).trim()).filter(Boolean);
  return cells.length > 0 && cells.every((text) => FIGURE.test(text));
});
