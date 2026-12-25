/** Addresses of cells: "B2", "$B$2:C9", "B:C", 'My sheet'!A1. Rows and columns are counted from 0. */

export const MAX_ROWS = 50_000;
export const MAX_COLS = 1_000;

/** Counted from 0, both ends included. A single cell has the same start and end. */
export interface A1Range {
  startRow: number;
  startCol: number;
  endRow: number;
  endCol: number;
}

export function columnName(col: number): string {
  let out = "";
  for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
  return out;
}

function columnIndex(name: string): number {
  let n = 0;
  for (const ch of name.toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
}

export function toA1(row: number, col: number): string {
  return `${columnName(col)}${row + 1}`;
}

/** "B2", "$B$2:C9" or "B:C" (whole columns). Null when it is not an address. */
export function parseA1(text: string): A1Range | null {
  const token = readRef(text.trim(), 0);
  if (!token || token.end !== text.trim().length) return null;
  return toRange(token.ref);
}

export interface Point {
  row: number;
  col: number;
  absRow: boolean;
  absCol: boolean;
}

/** `row` is -1 in both ends of a whole-column range. */
export interface Ref {
  sheet: string | null;
  from: Point;
  to: Point | null;
}

const REF =
  /(?:('(?:[^']|'')+'|[\p{L}_][\p{L}\p{N}_.]*)!)?(?:(\$?)([A-Za-z]{1,3})(\$?)([1-9]\d{0,6})(?::(\$?)([A-Za-z]{1,3})(\$?)([1-9]\d{0,6}))?|(\$?)([A-Za-z]{1,3}):(\$?)([A-Za-z]{1,3}))(?![\p{L}\p{N}_.(!])/uy;

export function readRef(text: string, at: number): { ref: Ref; end: number } | null {
  REF.lastIndex = at;
  const m = REF.exec(text);
  if (!m) return null;
  const sheet = m[1] === undefined ? null : m[1].startsWith("'") ? m[1].slice(1, -1).replace(/''/g, "'") : m[1];
  const end = REF.lastIndex;
  const point = (absCol: string | undefined, col: string, absRow: string | undefined, row: string | null): Point => ({
    row: row === null ? -1 : Number(row) - 1,
    col: columnIndex(col),
    absRow: absRow === "$",
    absCol: absCol === "$",
  });
  if (m[3] !== undefined) {
    const to = m[7] === undefined ? null : point(m[6], m[7], m[8], m[9]!);
    return { ref: { sheet, from: point(m[2], m[3], m[4], m[5]!), to }, end };
  }
  return { ref: { sheet, from: point(m[10], m[11]!, "", null), to: point(m[12], m[13]!, "", null) }, end };
}

export function toRange(ref: Ref): A1Range {
  const to = ref.to ?? ref.from;
  const whole = ref.from.row < 0;
  return {
    startRow: whole ? 0 : Math.min(ref.from.row, to.row),
    endRow: whole ? MAX_ROWS - 1 : Math.max(ref.from.row, to.row),
    startCol: Math.min(ref.from.col, to.col),
    endCol: Math.max(ref.from.col, to.col),
  };
}

export function writeRef(ref: Ref): string {
  const point = (p: Point) => `${p.absCol ? "$" : ""}${columnName(p.col)}${p.row < 0 ? "" : `${p.absRow ? "$" : ""}${p.row + 1}`}`;
  return `${sheetPrefix(ref.sheet)}${point(ref.from)}${ref.to ? `:${point(ref.to)}` : ""}`;
}

/** The name of a sheet as a formula writes it: « Budget! », « 'Sheet 1'! ». */
export function sheetPrefix(sheet: string | null): string {
  if (sheet === null) return "";
  const plain = /^[\p{L}_][\p{L}\p{N}_]*$/u.test(sheet) && !/^[A-Za-z]{1,3}\d+$/.test(sheet);
  return plain ? `${sheet}!` : `'${sheet.replace(/'/g, "''")}'!`;
}
