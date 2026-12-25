import {
  columnName,
  recalculate,
  toA1,
  type Cell,
  type DocOp,
  type LocaleCode,
  type Selection,
  type Sheet,
} from "@cocoon/shared";
import { clip, fold, tokens } from "./language.js";
import { choose, type Passage } from "./context.js";

export interface Edit {
  op: DocOp;
  reason?: string;
}

export const isNumber = (cell: Cell | undefined): boolean => typeof cell?.value === "number" || (Boolean(cell?.formula) && !cell?.error);
export const isEmpty = (cell: Cell | undefined): boolean => !cell || (!cell.formula && (cell.value === null || cell.value === ""));
export const width = (sheet: Sheet): number => sheet.rows.reduce((w, row) => Math.max(w, row.length), 0);

function show(cell: Cell | undefined): string {
  if (!cell) return "";
  const value = cell.value === null ? "" : String(cell.value);
  return clip((cell.formula ? `${value} (${cell.formula})` : value).replace(/[|\n\r]/g, " "), 60);
}

/** The filled part of a sheet as numbered lines: a small model reads « row 4 | Rent | 1200 » well. */
export function sheetText(sheet: Sheet, query: string, budget: number): { text: string; cut: boolean } {
  const columns = Math.min(width(sheet), 26);
  const lines = sheet.rows
    .map((row, i) => ({ i, row }))
    .filter(({ row }) => row.some((c) => !isEmpty(c)))
    .map(({ i, row }) => `row ${i + 1} | ${Array.from({ length: columns }, (_, c) => show(row[c])).join(" | ")}`);
  const head = `Sheet ${sheet.name}\nrow | ${Array.from({ length: columns }, (_, c) => columnName(c)).join(" | ")}`;
  const { keep, cut } = choose(lines, query, budget - tokens(head), new Set([0, 1, lines.length - 1]));
  return { text: `${head}\n${keep.map((i) => lines[i]).join("\n")}`, cut: cut || width(sheet) > columns };
}

/** Rows as passages, to answer a question about a sheet with the place of each number. */
export function sheetPassages(sheets: Sheet[], base: { sourcePath: string; fileName: string }): Passage[] {
  const out: Passage[] = [];
  for (const sheet of sheets) {
    const head = sheet.rows.find((row) => row.some((c) => !isEmpty(c))) ?? [];
    sheet.rows.slice(0, 2000).forEach((row, r) => {
      if (!row.some((c) => !isEmpty(c))) return;
      const text = row
        .map((cell, c) => {
          const value = cell?.value === null || cell?.value === undefined ? "" : String(cell.value);
          const title = row === head ? "" : head[c]?.value;
          return value && title ? `${title}: ${value}` : value;
        })
        .filter(Boolean)
        .join(" | ");
      const first = Math.max(0, row.findIndex((c) => !isEmpty(c)));
      out.push({ text: clip(text, 600), citation: { ...base, location: `${sheet.name}!${toA1(r, first)}`, excerpt: clip(text, 280) } });
    });
  }
  return out;
}

export function sheetFor(sheets: Sheet[], selection: Selection | undefined, text: string): Sheet {
  const t = fold(text);
  return (
    sheets.find((s) => s.id === selection?.range?.sheetId) ??
    sheets.find((s) => s.name.length > 2 && t.includes(fold(s.name))) ??
    sheets[0]!
  );
}

/**
 * Totals written by code: under each column of numbers (or those named), or in the « Total » row
 * that is there and empty. No model is trusted with the addresses.
 */
export function sumsFor(sheet: Sheet, fn: "SUM" | "AVERAGE", locale: LocaleCode, only?: number[]): Placed[] {
  const last = sheet.rows.findLastIndex((row) => row.some((c) => !isEmpty(c)));
  if (last < 1) return [];
  const label = fn === "SUM" ? "Total" : locale === "fr" ? "Moyenne" : "Average";
  const named = sheet.rows.findIndex((row) => row.some((c) => typeof c?.value === "string" && /^(?:grand )?(?:totals?|totaux|total general|average|moyennes?)\s*:?$/.test(fold(c.value).trim())));
  const target = named > 0 && sheet.rows[named]!.some((c) => fold(String(c?.value ?? "")).startsWith(fold(label).slice(0, 5))) ? named : named > 0 ? Math.max(last + 1, named + 1) : last + 1;
  const end = named > 0 ? Math.min(named, target) - 1 : last;
  const cells: Placed[] = [];
  for (let col = 0; col < width(sheet); col += 1) {
    if (only && !only.includes(col)) continue;
    let first = -1;
    let bottom = -1;
    let count = 0;
    for (let row = 0; row <= end; row += 1) {
      if (!isNumber(sheet.rows[row]?.[col])) continue;
      if (first < 0) first = row;
      bottom = row;
      count += 1;
    }
    const title = fold(String(sheet.rows[Math.max(0, first - 1)]?.[col]?.value ?? ""));
    if (count < 2 || (!only && /^(?:year|annee|date|id|no|numero|#|code|month|mois)\b/.test(title)) || !isEmpty(sheet.rows[target]?.[col])) continue;
    const format = sheet.rows[bottom]?.[col]?.format;
    cells.push({ row: target, col, cell: { value: null, formula: `=${fn}(${toA1(first, col)}:${toA1(bottom, col)})`, bold: true, author: "cocoon", ...(format ? { format } : {}) } });
  }
  if (!cells.length) return [];
  const free = cells[0]!.col - 1;
  if (target !== named && free >= 0 && isEmpty(sheet.rows[target]?.[free])) cells.unshift({ row: target, col: free, cell: { value: label, bold: true, author: "cocoon" } });
  return cells;
}

export function totalsFor(sheet: Sheet, fn: "SUM" | "AVERAGE", locale: LocaleCode): Edit[] {
  return checkCells([sheet], sheet, sumsFor(sheet, fn, locale)).cells.map((c) => ({ op: { op: "set_cells", sheetId: sheet.id, cells: [c] } }));
}

export type Placed = { row: number; col: number; cell: Cell | null };

/** Keeps the formulas that calculate; one that ends in an error of its own is refused. */
function checkCells(sheets: Sheet[], sheet: Sheet, wanted: Placed[]): { cells: Placed[]; refused: number } {
  const rows = sheet.rows.map((row) => [...row]);
  for (const { row, col, cell } of wanted) {
    while (rows.length <= row) rows.push([]);
    const line = rows[row]!;
    while (line.length <= col) line.push({ value: null });
    line[col] = cell ?? { value: null };
  }
  const done = recalculate(sheets.map((s) => (s.id === sheet.id ? { ...sheet, rows } : s))).find((s) => s.id === sheet.id)!;
  const cells: Placed[] = [];
  let refused = 0;
  for (const placed of wanted) {
    const result = done.rows[placed.row]?.[placed.col];
    if (placed.cell?.formula && (!result || result.error)) refused += 1;
    else cells.push(placed.cell?.formula && result ? { ...placed, cell: result } : placed);
  }
  return { cells, refused };
}

/** Every number the person or a file gave, written the same way: « 1 200,50 $ » is 1200.5. */
export function numbersIn(text: string): Set<number> {
  const out = new Set<number>();
  for (const raw of text.match(/\d(?:[\d\s\u00a0\u202f.,]*\d)?/g) ?? []) {
    const packed = raw.replace(/[\s\u00a0\u202f]/g, "");
    for (const one of [packed.replace(/,/g, ""), packed.replace(/\./g, "").replace(",", "."), packed.replace(",", ".")]) if (Number.isFinite(Number(one))) out.add(Number(one));
    // « 15.50, 6 cans »: two numbers, and the comma belongs to the sentence.
    for (const part of raw.split(/[\s\u00a0\u202f]+/).map((one) => one.replace(/[.,]+$/, ""))) if (part && Number.isFinite(Number(part.replace(",", ".")))) out.add(Number(part.replace(",", ".")));
  }
  return out;
}

/** Figures of the calendar, of percentages and of rounding: a formula may use them without being told. */
const COMMON = new Set([...Array.from({ length: 13 }, (_, i) => i), 0.5, 24, 30, 31, 52, 60, 100, 365, 1000, 1440, 3600]);

/** A figure somebody gave. In a formula, each figure written in it: « =1394.90 » is a result in disguise. */
export function known(cell: Cell, given: Set<number>): boolean {
  const gave = (n: number): boolean => given.has(n) || given.has(Math.round(n * 1e6) / 1e4);
  if (cell.formula) {
    const bare = cell.formula.replace(/"[^"]*"|'[^']*'!|\$?[A-Za-z]{1,3}\$?\d+/g, " ");
    return (bare.match(/(?<![\w.])\d+(?:\.\d+)?/g) ?? []).map(Number).every((n) => COMMON.has(n) || gave(n) || gave(Math.round((n - 1) * 1e6) / 1e6));
  }
  return typeof cell.value !== "number" || gave(cell.value);
}

export const TOTAL_LABEL = /^(?:sub-?total|sous-total|grand total|totals?|totaux)\b/;
export const isTotal = (row: Cell[]): boolean => TOTAL_LABEL.test(fold(String(row.find((c) => !isEmpty(c))?.value ?? "")));
