import { MAX_COLS, MAX_ROWS, parseA1, toA1, type Cell, type Sheet } from "@cocoon/shared";

export interface Pos { row: number; col: number }
export interface Range { top: number; left: number; bottom: number; right: number }
/** `anchor` stays, `head` moves with Shift or the pointer. The active cell is the anchor. */
export interface Sel { anchor: Pos; head: Pos }

export const at = (row: number, col: number): Sel => ({ anchor: { row, col }, head: { row, col } });

export function rangeOf({ anchor, head }: Sel): Range {
  return {
    top: Math.min(anchor.row, head.row), bottom: Math.max(anchor.row, head.row),
    left: Math.min(anchor.col, head.col), right: Math.max(anchor.col, head.col),
  };
}

export const isOne = (r: Range) => r.top === r.bottom && r.left === r.right;

export function rangeName(r: Range): string {
  const first = toA1(r.top, r.left);
  return isOne(r) ? first : `${first}:${toA1(r.bottom, r.right)}`;
}

/** « B2:D9 », « $B$2 », « Sheet!B2 ». Null when it names no cell. */
export function readRange(text: string): Range | null {
  const found = parseA1(text.trim().replace(/^.*!/, ""));
  return found && { top: found.startRow, bottom: found.endRow, left: found.startCol, right: found.endCol };
}

/** The last cell a sheet of Cocoon can hold. */
export const LAST_CELL = toA1(MAX_ROWS - 1, MAX_COLS - 1);
export const fits = (r: Range) => r.bottom < MAX_ROWS && r.right < MAX_COLS;

export const cellAt = (sheet: Sheet, row: number, col: number): Cell | undefined => sheet.rows[row]?.[col];

export const isBlank = (cell: Cell | null | undefined) => !cell || (!cell.formula && !cell.error && (cell.value === null || cell.value === ""));

export function usedSize(sheet: Sheet): { rows: number; cols: number } {
  let cols = 0;
  for (const row of sheet.rows) if (row.length > cols) cols = row.length;
  return { rows: sheet.rows.length, cols };
}

/** Mod + arrow: to the edge of what is filled, else to the next filled cell, else to the end. */
export function jump(sheet: Sheet, from: Pos, dRow: number, dCol: number, last: Pos): Pos {
  const filled = (p: Pos) => !isBlank(cellAt(sheet, p.row, p.col));
  const inside = (p: Pos) => p.row >= 0 && p.col >= 0 && p.row <= last.row && p.col <= last.col;
  const next = (p: Pos) => ({ row: p.row + dRow, col: p.col + dCol });
  let p = from;
  if (!inside(next(p))) return p;
  if (filled(p) && filled(next(p))) {
    while (inside(next(p)) && filled(next(p))) p = next(p);
    return p;
  }
  p = next(p);
  while (!filled(p) && inside(next(p))) p = next(p);
  return p;
}

export function sums(sheet: Sheet, r: Range): { count: number; numbers: number; sum: number; average: number } {
  let count = 0, numbers = 0, sum = 0;
  for (let row = r.top; row <= Math.min(r.bottom, sheet.rows.length - 1); row++) {
    const cells = sheet.rows[row];
    for (let col = r.left; col <= Math.min(r.right, cells.length - 1); col++) {
      if (isBlank(cells[col])) continue;
      count++;
      const { value, error } = cells[col];
      if (typeof value === "number" && !error) { numbers++; sum += value; }
    }
  }
  return { count, numbers, sum, average: numbers ? sum / numbers : 0 };
}
