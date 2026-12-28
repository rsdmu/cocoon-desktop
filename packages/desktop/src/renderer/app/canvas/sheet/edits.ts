import { parseInput, shiftFormula, toA1, type Cell, type DocOp, type LocaleCode, type Sheet } from "@cocoon/shared";
import { references } from "./draft.js";
import { cellAt, isBlank, isOne, rangeName, type Pos, type Range } from "./range.js";

export type CellEdit = { row: number; col: number; cell: Cell | null };

export const setCells = (sheetId: string, cells: CellEdit[]): DocOp => ({ op: "set_cells", sheetId, cells });

/** What a person typed, with the look the cell already had. */
export function typed(old: Cell | undefined, text: string, locale: LocaleCode): Cell | null {
  if (text === "") return old && (old.format || old.bold || old.fill) ? { value: null, format: old.format, bold: old.bold, ...(old.fill ? { fill: old.fill } : {}), author: "user" } : null;
  const read = parseInput(text, locale);
  const format = read.format && read.format !== "general" ? read.format : old?.format;
  return { ...read, ...(format ? { format } : {}), ...(old?.bold ? { bold: true } : {}), ...(old?.fill ? { fill: old.fill } : {}), author: "user" };
}

/** As `typed`; a formula on amounts of money gives an amount of money. */
export function entered(sheet: Sheet, { row, col }: Pos, text: string, locale: LocaleCode): Cell | null {
  const cell = typed(cellAt(sheet, row, col), text, locale);
  if (!cell?.formula || cell.format) return cell;
  const first = references(cell.formula)[0]?.range;
  return first && cellAt(sheet, first.top, first.left)?.format === "currency" ? { ...cell, format: "currency" } : cell;
}

/** The text a person edits: the formula, or the value as it is, never rounded by its format. */
export function editText(cell: Cell | undefined, locale: LocaleCode): string {
  if (!cell) return "";
  if (cell.formula) return cell.formula;
  const { value } = cell;
  if (value === null) return "";
  if (typeof value === "boolean") return locale === "fr" ? (value ? "VRAI" : "FAUX") : value ? "TRUE" : "FALSE";
  // A text that would be read as a number or a date keeps its mark: « '0123 ».
  if (typeof value === "string") return cell.format !== "date" && parseInput(value, locale).value !== value ? `'${value}` : value;
  const plain = (n: number) => (locale === "fr" ? String(n).replace(".", ",") : String(n));
  return cell.format === "percent" ? `${plain(Number((value * 100).toPrecision(12)))}%` : plain(value);
}

function moved(cell: Cell | undefined, dRow: number, dCol: number): Cell | null {
  if (!cell) return null;
  const { error: _error, ...rest } = cell;
  return cell.formula ? { ...rest, formula: shiftFormula(cell.formula, dRow, dCol), author: "user" } : { ...cell, author: "user" };
}

/** The first row (or column) of `from` is repeated over `to`; two numbers or more go on by their step. */
export function fill(sheet: Sheet, from: Range, to: Range): CellEdit[] {
  const out: CellEdit[] = [];
  const height = from.bottom - from.top + 1;
  const width = from.right - from.left + 1;
  const down = to.bottom > from.bottom || to.top < from.top;
  const mod = (n: number, m: number) => ((n % m) + m) % m;
  const step = (row: number, col: number): { first: number; by: number } | null => {
    const n = down ? height : width;
    if (n < 2) return null;
    const line = Array.from({ length: n }, (_, i) => (down ? cellAt(sheet, from.top + i, col) : cellAt(sheet, row, from.left + i)));
    if (line.some((c) => !c || c.formula || typeof c.value !== "number")) return null;
    const values = line.map((c) => c!.value as number);
    const by = values[1] - values[0];
    return values.every((v, i) => Math.abs(v - values[0] - by * i) < 1e-9) ? { first: values[0], by } : null;
  };
  const series = new Map<number, ReturnType<typeof step>>();
  for (let row = to.top; row <= to.bottom; row++) {
    for (let col = to.left; col <= to.right; col++) {
      if (row >= from.top && row <= from.bottom && col >= from.left && col <= from.right) continue;
      const r = from.top + mod(row - from.top, height);
      const c = from.left + mod(col - from.left, width);
      const key = down ? col : row;
      if (!series.has(key)) series.set(key, step(r, c));
      const line = series.get(key);
      const cell = moved(cellAt(sheet, r, c), row - r, col - c);
      // A number that goes on was read nowhere.
      if (line && cell) {
        cell.value = Number((line.first + line.by * (down ? row - from.top : col - from.left)).toPrecision(12));
        delete cell.from;
      }
      out.push({ row, col, cell });
    }
  }
  return out;
}

export function clear(sheet: Sheet, r: Range): CellEdit[] {
  const out: CellEdit[] = [];
  for (let row = r.top; row <= Math.min(r.bottom, sheet.rows.length - 1); row++) {
    for (let col = r.left; col <= Math.min(r.right, sheet.rows[row].length - 1); col++) {
      if (!isBlank(cellAt(sheet, row, col))) out.push({ row, col, cell: typed(cellAt(sheet, row, col), "", "en") });
    }
  }
  return out;
}

export function restyle(sheet: Sheet, r: Range, values: Pick<Cell, "format" | "bold">): CellEdit[] {
  const out: CellEdit[] = [];
  // A whole column is styled as far as it is filled.
  const whole = r.bottom - r.top > 5000;
  for (let row = r.top; row <= (whole ? Math.min(r.bottom, sheet.rows.length - 1) : r.bottom); row++) {
    for (let col = r.left; col <= r.right; col++) {
      const cell = cellAt(sheet, row, col);
      if (cell || isOne(r)) out.push({ row, col, cell: { ...(cell ?? { value: null }), ...values } });
    }
  }
  return out;
}

export interface Clip { sheetId: string; range: Range; cells: (Cell | undefined)[][]; text: string; cut: boolean }

export function clipOf(sheet: Sheet, range: Range, text: string, cut: boolean): Clip {
  const bottom = Math.min(range.bottom, Math.max(range.top, sheet.rows.length - 1));
  const cells = Array.from({ length: bottom - range.top + 1 }, (_, i) =>
    Array.from({ length: range.right - range.left + 1 }, (_, k) => cellAt(sheet, range.top + i, range.left + k)));
  return { sheetId: sheet.id, range: { ...range, bottom }, cells, text, cut };
}

/** Writes a block of cells; one cell or one block repeated when the target is a multiple of it. */
function lay(target: Range, height: number, width: number, make: (i: number, k: number, row: number, col: number) => Cell | null): { cells: CellEdit[]; range: Range } {
  const rows = target.bottom - target.top + 1;
  const cols = target.right - target.left + 1;
  const h = rows % height === 0 ? rows : height;
  const w = cols % width === 0 ? cols : width;
  const cells: CellEdit[] = [];
  for (let i = 0; i < h; i++) {
    for (let k = 0; k < w; k++) {
      const row = target.top + i, col = target.left + k;
      cells.push({ row, col, cell: make(i % height, k % width, row, col) });
    }
  }
  return { cells, range: { ...target, bottom: target.top + h - 1, right: target.left + w - 1 } };
}

/** Cocoon's own cells keep their formulas: a copy shifts them, a cut keeps what they point to. */
export function pasteClip(clip: Clip, target: Range): { cells: CellEdit[]; range: Range } {
  const one: Range = clip.cut ? { ...target, bottom: target.top, right: target.left } : target;
  return lay(one, clip.cells.length, clip.cells[0].length, (i, k, row, col) => {
    const cell = clip.cells[i][k];
    return clip.cut ? (cell ? { ...cell } : null) : moved(cell, row - clip.range.top - i, col - clip.range.left - k);
  });
}

export function pasteText(sheet: Sheet, rows: string[][], target: Range, locale: LocaleCode): { cells: CellEdit[]; range: Range } {
  const width = Math.max(1, ...rows.map((r) => r.length));
  return lay(target, rows.length, width, (i, k, row, col) => typed(cellAt(sheet, row, col), rows[i][k] ?? "", locale));
}

/** The numbers just above the cell, else those at its left. */
export function sumRange(sheet: Sheet, { row, col }: Pos): string | null {
  const number = (r: number, c: number) => {
    const cell = cellAt(sheet, r, c);
    return !!cell && typeof cell.value === "number" && !cell.error && cell.format !== "date";
  };
  let end = row - 1;
  // One empty line between the numbers and their total is usual.
  if (end > 0 && isBlank(cellAt(sheet, end, col))) end--;
  let from = end;
  while (from >= 0 && number(from, col)) from--;
  if (from < end) return rangeName({ top: from + 1, bottom: end, left: col, right: col });
  let left = col - 1;
  while (left >= 0 && number(row, left)) left--;
  if (left < col - 1) return rangeName({ top: row, bottom: row, left: left + 1, right: col - 1 });
  return null;
}

/** A sum under each column of what is selected, when the line below is free. */
export function sumsBelow(sheet: Sheet, r: Range): CellEdit[] | null {
  const row = Math.min(r.bottom, sheet.rows.length - 1) + 1;
  const cells: CellEdit[] = [];
  for (let col = r.left; col <= r.right; col++) {
    let has = false;
    for (let i = r.top; i < row && !has; i++) has = typeof cellAt(sheet, i, col)?.value === "number";
    if (!has) continue;
    if (!isBlank(cellAt(sheet, row, col))) return null;
    const format = cellAt(sheet, row - 1, col)?.format;
    cells.push({ row, col, cell: { value: null, formula: `=SUM(${toA1(r.top, col)}:${toA1(row - 1, col)})`, ...(format ? { format } : {}), bold: true, author: "user" } });
  }
  return cells.length ? cells : null;
}
