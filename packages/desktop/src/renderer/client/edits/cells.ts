import { sameCells, type Block, type CellsOp } from "@cocoon/shared";

export type Table = Extract<Block, { type: "table" }>;

const grid = (table: Table): string[][] => [table.headers, ...table.rows];
const alike = (a: string[], b: string[]): boolean => a.length === b.length && a.every((words, i) => words === b[i]);
const sameSize = (a: Table, b: Table): boolean => alike(grid(a).map((row) => `${row.length}`), grid(b).map((row) => `${row.length}`));

/** A line that is no longer in its place and stands in another one. */
const moved = (was: string[][], now: string[][]): boolean =>
  was.some((line, i) => line.some((words) => words.trim()) && !alike(line, now[i]) && now.some((other, j) => j !== i && alike(line, other) && !alike(was[j], other)));
const turned = (lines: string[][]): string[][] => (lines[0] ?? []).map((_, col) => lines.map((line) => line[col] ?? ""));

/**
 * Letters written in a cell of `was` have the same place in `now`: another cell may have its answer since,
 * but no line and no column changed places.
 */
export function keepsPlace(was: Block | undefined, now: Block | undefined, op: CellsOp): boolean {
  if (was?.type !== "table" || now?.type !== "table") return false;
  if (sameCells(was, now, op)) return true;
  if (!sameSize(was, now)) return false;
  return !moved(grid(was), grid(now)) && !moved(turned(grid(was)), turned(grid(now)));
}

/** What was written in the cells of a table, as one op on them alone. Null when more than words changed. */
export function cellsWritten(was: Table, now: Table): CellsOp | null {
  if (was.id !== now.id || !sameSize(was, now)) return null;
  const cells = grid(now).flatMap((line, row) => line.flatMap((text, col) => (text === grid(was)[row][col] ? [] : [{ row, col, text }])));
  const [one] = cells;
  // The label of the line goes with the words, so that they never land beside another one.
  const beside = cells.length === 1 && one.col > 0 ? grid(now)[one.row][0].trim() : "";
  return { op: "set_table_cells", blockId: now.id, cells, ...(beside ? { beside } : {}) };
}

export function putCells(table: Table, op: CellsOp): Table {
  const [headers, ...rows] = grid(table).map((line, row) => line.map((words, col) => op.cells.findLast((one) => one.row === row && one.col === col)?.text ?? words));
  return { ...table, headers, rows, author: "user" };
}
