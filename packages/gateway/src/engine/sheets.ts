import {
  columnName,
  newId,
  normalizeFormula,
  parseA1,
  parseInput,
  recalculate,
  toA1,
  type Cell,
  type Citation,
  type DocOp,
  type LocaleCode,
  type Selection,
  type Sheet,
} from "@cocoon/shared";
import { clip, fold, tokens } from "./language.js";
import { choose, type Passage } from "./context.js";
import { blocksOf } from "./markdown.js";
import type { Directive } from "./protocol.js";

export interface Edit {
  op: DocOp;
  reason?: string;
  /** Where its words were read. */
  sources?: Citation[];
}

const isNumber = (cell: Cell | undefined): boolean => typeof cell?.value === "number" || (Boolean(cell?.formula) && !cell?.error);
export const isEmpty = (cell: Cell | undefined): boolean => !cell || (!cell.formula && (cell.value === null || cell.value === ""));
const width = (sheet: Sheet): number => sheet.rows.reduce((w, row) => Math.max(w, row.length), 0);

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
 * Totals written by code: under each column of numbers, or in the « Total » row that is there
 * and empty. No model is trusted with the addresses.
 */
export function totalsFor(sheet: Sheet, fn: "SUM" | "AVERAGE", locale: LocaleCode): Edit[] {
  const last = sheet.rows.reduce((n, row, i) => (row.some((c) => !isEmpty(c)) ? i : n), -1);
  if (last < 1) return [];
  const label = fn === "SUM" ? "Total" : locale === "fr" ? "Moyenne" : "Average";
  const named = sheet.rows.findIndex((row) => row.some((c) => typeof c?.value === "string" && /^(?:grand )?(?:totals?|totaux|total general|average|moyennes?)\s*:?$/.test(fold(c.value).trim())));
  const target = named > 0 && sheet.rows[named]!.some((c) => fold(String(c?.value ?? "")).startsWith(fold(label).slice(0, 5))) ? named : named > 0 ? Math.max(last + 1, named + 1) : last + 1;
  const end = named > 0 ? Math.min(named, target) - 1 : last;
  const cells: Array<{ row: number; col: number; cell: Cell | null }> = [];
  for (let col = 0; col < width(sheet); col += 1) {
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
    if (count < 2 || /^(?:year|annee|date|id|no|numero|#|code|month|mois)\b/.test(title) || !isEmpty(sheet.rows[target]?.[col])) continue;
    const format = sheet.rows[bottom]?.[col]?.format;
    cells.push({ row: target, col, cell: { value: null, formula: `=${fn}(${toA1(first, col)}:${toA1(bottom, col)})`, bold: true, author: "cocoon", ...(format ? { format } : {}) } });
  }
  if (!cells.length) return [];
  const free = cells[0]!.col - 1;
  if (target !== named && free >= 0 && isEmpty(sheet.rows[target]?.[free])) cells.unshift({ row: target, col: free, cell: { value: label, bold: true, author: "cocoon" } });
  return checkCells([sheet], sheet, cells).cells.map((c) => ({ op: { op: "set_cells", sheetId: sheet.id, cells: [c] } }));
}

type Placed = { row: number; col: number; cell: Cell | null };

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

const AMOUNT = "\\d{1,3}(?:[ \u00a0\u202f]\\d{3})+(?:[.,]\\d+)?|\\d+(?:[.,]\\d+)*";
const DOLLARS = new RegExp(`\\$\\s?(?:${AMOUNT})|(?<![\\d.,])(?:${AMOUNT})\\s?\\$`, "g");
/** The numbers that were only ever given in dollars: « $52 an hour » is, « 14 hours » is not, and « 45 boxes at $45 » is both. */
export function dollarsIn(text: string): Set<number> {
  const plain = numbersIn(text.replace(DOLLARS, " | "));
  const all = (text.match(DOLLARS) ?? []).map((one) => one.replace(/[$\s\u00a0\u202f]/g, ""));
  return new Set(all.map((one) => Number(/,\d{1,2}$/.test(one) ? one.replace(/\./g, "").replace(",", ".") : one.replace(/,/g, ""))).filter((n) => !plain.has(n)));
}

function known(cell: Cell, given: Set<number>): boolean {
  if (typeof cell.value !== "number" || cell.formula) return true;
  return given.has(cell.value) || given.has(Math.round(cell.value * 1e6) / 1e4);
}

/** CELL lines → proposals: formulas that calculate, and numbers that somebody gave. */
export function cellEdits(sheets: Sheet[], fallback: Sheet, acts: Directive[], given: Set<number>, locale: LocaleCode): { edits: Edit[]; refused: number } {
  const bySheet = new Map<Sheet, Placed[]>();
  let refused = 0;
  for (const act of acts) {
    if (act.act !== "cell") continue;
    const sheet = act.sheet ? sheets.find((s) => fold(s.name) === fold(act.sheet!)) : fallback;
    const at = parseA1(act.ref);
    if (!sheet || !at || at.startRow > sheet.rows.length + 50 || at.startCol > width(sheet) + 20) {
      refused += 1;
      continue;
    }
    const typed = act.value.replace(/^`|`$/g, "").replace(/^"(.*)"$/, "$1");
    const cell = typed.startsWith("=") ? { value: null, formula: normalizeFormula(typed) } : parseInput(typed, locale);
    if (!known(cell, given)) {
      refused += 1;
      continue;
    }
    const old = sheet.rows[at.startRow]?.[at.startCol];
    const above = sheet.rows[at.startRow - 1]?.[at.startCol];
    const format = cell.format ?? old?.format ?? (cell.formula ? above?.format : undefined);
    const list = bySheet.get(sheet) ?? [];
    const placed: Placed = { row: at.startRow, col: at.startCol, cell: { ...cell, author: "cocoon", ...(format ? { format } : {}), ...(old?.bold ? { bold: true } : {}), ...(old?.fill ? { fill: old.fill } : {}) } };
    bySheet.set(sheet, [...list.filter((p) => p.row !== placed.row || p.col !== placed.col), placed].slice(0, 500));
  }
  const edits: Edit[] = [];
  for (const [sheet, wanted] of bySheet) {
    const checked = checkCells(sheets, sheet, wanted);
    refused += checked.refused;
    for (const placed of checked.cells) edits.push({ op: { op: "set_cells", sheetId: sheet.id, cells: [placed] } });
  }
  return { edits, refused };
}

const TOTAL_LABEL = /^(?:sub-?total|sous-total|grand total|totals?|totaux)\b/;

/** A table in Markdown (or CSV lines) → a sheet. Totals become formulas, unknown amounts stay empty. */
export function sheetFromTable(text: string, name: string, given: Set<number>, locale: LocaleCode): { sheet: Sheet; empty: number; refused: number } | null {
  const table = blocksOf(text).find((b) => b.type === "table");
  let grid: string[][];
  if (table?.type === "table") grid = [table.headers, ...table.rows];
  else {
    const separator = /\t/.test(text) ? /\t/ : /;/.test(text) ? /;/ : /\s\|\s|,(?=\S)/;
    grid = text.split("\n").filter((l) => separator.test(l) && !/^\s*```/.test(l)).map((l) => l.split(separator).map((c) => c.trim()));
  }
  if (grid.length < 2 || grid[0]!.length < 2) return null;
  let empty = 0;
  const rows: Cell[][] = grid.slice(0, 500).map((line, r) =>
    line.slice(0, 50).map((typed, c): Cell => {
      if (r === 0) return { value: typed || null, bold: true, author: "cocoon" };
      const cell = typed.startsWith("=") ? { value: null, formula: normalizeFormula(typed) } : parseInput(typed, locale);
      const ordinal = c === 0 && typeof cell.value === "number" && Number.isInteger(cell.value);
      if (TOTAL_LABEL.test(fold(String(line[0]))) && c > 0 && typeof cell.value === "number") return { value: null, author: "cocoon" };
      if (!ordinal && !known(cell, given)) {
        empty += 1;
        return { value: null, author: "cocoon", ...(cell.format ? { format: cell.format } : {}) };
      }
      return { ...cell, author: "cocoon" };
    }),
  );
  rows.forEach((row, r) => {
    if (r < 2 || !TOTAL_LABEL.test(fold(String(row[0]?.value ?? "")))) return;
    const columns = grid[0]!.length;
    for (let c = 1; c < columns; c += 1) {
      if (row[c]?.formula) continue;
      const above = rows.slice(1, r).map((line) => line[c]);
      // An amount left empty on purpose still belongs to the sum: it counts once it is filled in.
      if (above.some((cell) => typeof cell?.value === "string") || !above.some((cell) => isNumber(cell) || cell?.value === null)) continue;
      while (row.length <= c) row.push({ value: null, author: "cocoon" });
      row[c] = { value: null, formula: `=SUM(${toA1(1, c)}:${toA1(r - 1, c)})`, bold: true, author: "cocoon" };
    }
  });
  const sheet: Sheet = { id: newId("sh"), name, rows, charts: [] };
  const wanted = rows.flatMap((row, r) => row.map((cell, c) => ({ row: r, col: c, cell })));
  const checked = checkCells([sheet], sheet, wanted);
  const kept = new Set(checked.cells.map((p) => `${p.row}:${p.col}`));
  sheet.rows = rows.map((row, r) => row.map((cell, c) => (kept.has(`${r}:${c}`) ? cell : { value: null, author: "cocoon" })));
  return { sheet: recalculate([sheet])[0]!, empty, refused: checked.refused };
}

