import { blockText } from "./workspace.js";
import type { Block, Cell, CellFill, DocContent, DocKind, DocOp, Sheet, SheetChart } from "./workspace.js";
import type { LocaleCode } from "./types.js";
import { MAX_COLS, MAX_ROWS, adjustFormula, cellText, columnName, normalizeFormula, quoteSheets, recalculate, renameSheetInFormula, toA1 } from "./formula.js";
import type { ShapeChange } from "./formula.js";
import { DocOpError } from "./docOps/error.js";
import { slideText } from "./docOps/markdown.js";

export * from "./docOps/error.js";
export * from "./docOps/diff.js";
export * from "./docOps/parse.js";
export * from "./docOps/markdown.js";

/** Changes to a document. The gateway and the interface run the same code, so both see the same result. */

export function emptyContent(kind: DocKind, locale: LocaleCode = "en"): DocContent {
  switch (kind) {
    case "text": return { kind, blocks: [] };
    case "sheet": return { kind, sheets: [{ id: "sheet_1", name: locale === "fr" ? "Feuille 1" : "Sheet 1", rows: [], charts: [] }] };
    case "slides": return { kind, slides: [] };
    case "email": return { kind, email: { to: [], cc: [], subject: "", blocks: [] } };
    case "source": return { kind, mime: "application/octet-stream", pages: [] };
  }
}

/** All or nothing. The given content is never changed; what an op does not touch is the same object in the result. */
export function applyDocOps(content: DocContent, ops: DocOp[]): DocContent {
  let next = content;
  let recalc = false;
  for (const op of ops) {
    next = applyOne(next, op);
    recalc ||= CALCULATED.has(op.op);
  }
  if (recalc && next.kind === "sheet") {
    const sheets = recalculate(next.sheets);
    if (sheets !== next.sheets) next = { ...next, sheets };
  }
  return next;
}

const CALCULATED = new Set<DocOp["op"]>([
  "set_cells", "insert_rows", "delete_rows", "insert_cols", "delete_cols", "add_sheet", "rename_sheet", "delete_sheet",
]);

function applyOne(content: DocContent, op: DocOp): DocContent {
  switch (op.op) {
    case "set_title":
      return content;
    case "replace_block":
    case "insert_block":
    case "delete_block":
    case "set_table_cells":
    case "move_block": {
      const blocks = blocksOf(content, op);
      const next =
        op.op === "replace_block" ? replaceIn(blocks, op.blockId, op.block)
        : op.op === "insert_block" ? insertIn(blocks, op.afterId, op.block)
        : op.op === "delete_block" ? deleteIn(blocks, op.blockId)
        : op.op === "set_table_cells" ? replaceIn(blocks, op.blockId, filled(find(blocks, op.blockId), op))
        : moveIn(blocks, op.blockId, op.afterId);
      if (content.kind === "email") return { ...content, email: { ...content.email, blocks: next } };
      return { kind: "text", blocks: next };
    }
    case "replace_slide":
    case "insert_slide":
    case "delete_slide":
    case "move_slide": {
      if (content.kind !== "slides") return wrongKind(content, op);
      const { slides } = content;
      const next =
        op.op === "replace_slide" ? replaceIn(slides, op.slideId, op.slide)
        : op.op === "insert_slide" ? insertIn(slides, op.afterId, op.slide)
        : op.op === "delete_slide" ? deleteIn(slides, op.slideId)
        : moveIn(slides, op.slideId, op.afterId);
      return { ...content, slides: next };
    }
    case "set_email": {
      if (content.kind !== "email") return wrongKind(content, op);
      const { to = content.email.to, cc = content.email.cc, subject = content.email.subject } = op;
      return { ...content, email: { ...content.email, to, cc, subject } };
    }
    default:
      if (content.kind !== "sheet") return wrongKind(content, op);
      return { ...content, sheets: applyToSheets(content.sheets, op) };
  }
}

function wrongKind(content: DocContent, op: DocOp): never {
  throw new DocOpError("wrong_kind", `${op.op} does not fit a document of kind ${content.kind}`);
}

function blocksOf(content: DocContent, op: DocOp): Block[] {
  if (content.kind === "text") return content.blocks;
  if (content.kind === "email") return content.email.blocks;
  return wrongKind(content, op);
}

/* ───────── Lists of blocks, slides and sheets ───────── */

type Item = { id: string };

// `with` and `toSpliced`, which the older web view inside Word does not have.
function replaced<T>(items: readonly T[], at: number, item: T): T[] {
  const next = [...items];
  next[at] = item;
  return next;
}

function spliced<T>(items: readonly T[], at: number, remove: number, ...added: T[]): T[] {
  const next = [...items];
  next.splice(at, remove, ...added);
  return next;
}

function indexIn(items: readonly Item[], id: string): number {
  const i = items.findIndex((item) => item.id === id);
  if (i < 0) throw new DocOpError("not_found", `Nothing has the id ${id}`);
  return i;
}

function assertFree(items: readonly Item[], id: string): void {
  if (items.some((item) => item.id === id)) throw new DocOpError("duplicate", `The id ${id} is taken`);
}

function replaceIn<T extends Item>(items: T[], id: string, item: T): T[] {
  const i = indexIn(items, id);
  if (item.id !== id) assertFree(items, item.id);
  return replaced(items, i, item);
}

function insertIn<T extends Item>(items: T[], afterId: string | null, item: T): T[] {
  assertFree(items, item.id);
  return spliced(items, afterId === null ? 0 : indexIn(items, afterId) + 1, 0, item);
}

function deleteIn<T extends Item>(items: T[], id: string): T[] {
  return spliced(items, indexIn(items, id), 1);
}

function moveIn<T extends Item>(items: T[], id: string, afterId: string | null): T[] {
  const item = items[indexIn(items, id)]!;
  if (afterId === id) return items;
  const rest = deleteIn(items, id);
  return spliced(rest, afterId === null ? 0 : indexIn(rest, afterId) + 1, 0, item);
}

/* ───────── Tables in a text ───────── */

type CellsOp = Extract<DocOp, { op: "set_table_cells" }>;
type Table = Extract<Block, { type: "table" }>;
const sameWords = (a: string, b: string): boolean => a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();

/**
 * What an op on cells stands on: their words now, and their place beside the label. Null when the block is not a table,
 * when a cell is not in it, or when the label is not in the row nor above in the column any more: the cell is another one.
 */
export function tableGround(block: Block | undefined, op: CellsOp): { words: string[]; place: unknown } | null {
  if (block?.type !== "table" || !op.cells.length) return null;
  const grid = [block.headers, ...block.rows];
  const label = op.beside?.trim();
  const seen = label ? grid.flatMap((line, row) => line.flatMap((words, col) => (sameWords(words, label) ? [[row, col]] : []))) : [];
  const words: string[] = [];
  let sure = seen.length === 1;
  for (const { row, col } of op.cells) {
    const now = grid[row]?.[col];
    if (now === undefined || (label && !seen.some(([r, c]) => (r === row ? c !== col : c === col && r! < row)))) return null;
    words.push(now);
    sure &&= seen[0]![0] === row;
  }
  // One label, in the row itself: rows may come and go around it. Else only a table of the same size is the same one.
  return { words, place: sure ? seen : [seen, grid.length, block.headers.length] };
}

function filled(block: Block, op: CellsOp): Table {
  if (!tableGround(block, op)) throw new DocOpError("not_found", `These cells are not in ${op.blockId}`);
  const table = block as Table;
  const put = (line: string[], row: number): string[] =>
    line.map((words, col) => op.cells.findLast((cell) => cell.row === row && cell.col === col)?.text ?? words);
  return { ...table, headers: put(table.headers, 0), rows: table.rows.map((line, i) => put(line, i + 1)), author: op.author ?? table.author };
}

/** « Phone | » and « Phone | 514 555-0199 »: the label and its cells, or their whole rows when no label is told. */
function describeCells(block: Block, op: CellsOp): { before: string; after: string } {
  const label = op.beside?.trim();
  const lines = ({ headers, rows }: Table): string => {
    const grid = [headers, ...rows];
    if (label) return [label, ...op.cells.map(({ row, col }) => grid[row]![col])].join(" | ").trimEnd();
    return [...new Set(op.cells.map(({ row }) => row))].map((row) => grid[row]!.join(" | ").trimEnd()).join("\n");
  };
  const after = lines(filled(block, op));
  return { before: lines(block as Table), after };
}

/* ───────── Sheets ───────── */

type SheetOp = Extract<DocOp, { sheetId: string } | { op: "add_sheet" }>;

function applyToSheets(sheets: Sheet[], op: SheetOp): Sheet[] {
  if (op.op === "add_sheet") {
    assertFree(sheets, op.sheet.id);
    assertNameFree(sheets, op.sheet.name);
    return spliced(sheets, op.at ?? sheets.length, 0, { ...op.sheet, rows: op.sheet.rows.map((row) => row.map((cell) => readyCell(cell, [...sheets.map((s) => s.name), op.sheet.name]))) });
  }
  const i = indexIn(sheets, op.sheetId);
  const sheet = sheets[i]!;
  switch (op.op) {
    case "set_cells":
      return replaced(sheets, i, { ...sheet, rows: setCells(sheet.rows, op.cells, sheets.map((s) => s.name)) });
    case "set_charts":
      return replaced(sheets, i, { ...sheet, charts: op.charts });
    case "delete_sheet":
      if (sheets.length === 1) throw new DocOpError("last", "A workbook keeps at least one sheet");
      return spliced(sheets, i, 1);
    case "rename_sheet": {
      assertNameFree(spliced(sheets, i, 1), op.name);
      const renamed = sheets.map((s) => mapFormulas(s, (f) => renameSheetInFormula(f, sheet.name, op.name)));
      return replaced(renamed, i, { ...renamed[i]!, name: op.name });
    }
    default: {
      const [kind, axis] = op.op.split("_") as ["insert" | "delete", "rows" | "cols"];
      return reshape(sheets, i, { sheet: sheet.name, kind, axis: axis === "rows" ? "row" : "col", at: op.at, count: op.count });
    }
  }
}

function assertNameFree(sheets: readonly Sheet[], name: string): void {
  if (sheets.some((s) => s.name.toLowerCase() === name.toLowerCase())) {
    throw new DocOpError("duplicate", `A sheet is already called ${name}`);
  }
}

const EMPTY: Cell = { value: null };

/** A formula written by a person or by the assistant can use French names, and names of sheets without their marks: the file needs the usual ones. */
function readyCell(cell: Cell, sheets: readonly string[]): Cell {
  if (!cell.formula) return cell;
  const formula = normalizeFormula(quoteSheets(cell.formula, sheets));
  return formula === cell.formula ? cell : { ...cell, formula };
}

function setCells(rows: Cell[][], cells: Array<{ row: number; col: number; cell: Cell | null }>, sheets: readonly string[]): Cell[][] {
  const next = [...rows];
  const fresh = new Set<number>();
  for (const { row, col, cell } of cells) {
    if (!(row >= 0 && row < MAX_ROWS && col >= 0 && col < MAX_COLS)) throw new DocOpError("too_large", `Outside the sheet: ${row}, ${col}`);
    if (!cell && col >= (next[row]?.length ?? 0)) continue;
    while (next.length <= row) next.push([]);
    if (!fresh.has(row)) {
      next[row] = [...next[row]!];
      fresh.add(row);
    }
    const line = next[row]!;
    while (line.length < col) line.push(EMPTY);
    line[col] = cell ? readyCell(cell, sheets) : EMPTY;
  }
  return next;
}

function mapFormulas(sheet: Sheet, change: (formula: string) => string): Sheet {
  let touched = false;
  const rows = sheet.rows.map((row) => {
    let line = row;
    row.forEach((cell, col) => {
      if (!cell.formula) return;
      const formula = change(cell.formula);
      if (formula === cell.formula) return;
      if (line === row) line = [...row];
      line[col] = { ...cell, formula };
    });
    touched ||= line !== row;
    return line;
  });
  return touched ? { ...sheet, rows } : sheet;
}

function reshape(sheets: Sheet[], index: number, change: ShapeChange): Sheet[] {
  const { axis, kind, at, count } = change;
  const target = sheets[index]!;
  const size = axis === "row" ? target.rows.length : target.rows.reduce((w, row) => Math.max(w, row.length), 0);
  if (kind === "insert" && size + count > (axis === "row" ? MAX_ROWS : MAX_COLS)) throw new DocOpError("too_large", "The sheet would be too large");
  const splice = <T>(line: T[], fill: () => T): T[] => {
    if (at >= line.length) return line;
    return kind === "delete" ? spliced(line, at, count) : spliced(line, at, 0, ...Array.from({ length: count }, fill));
  };
  const next = sheets.map((s) => mapFormulas(s, (f) => adjustFormula(f, s.name, change)));
  const sheet = next[index]!;
  const rows = axis === "row" ? splice(sheet.rows, () => []) : sheet.rows.map((row) => splice(row, () => EMPTY));
  const shaped: Sheet = { ...sheet, rows, charts: moveCharts(sheet.charts, change) };
  if (axis === "col" && sheet.columnWidths) {
    const near = sheet.columnWidths[Math.max(0, at - 1)] ?? 100;
    shaped.columnWidths = splice(sheet.columnWidths, () => near);
  }
  return replaced(next, index, shaped);
}

/** A chart follows its cells. It goes when none of its values are left; its labels alone can go. */
function moveCharts(charts: SheetChart[], change: ShapeChange): SheetChart[] {
  const move = (range: string) => {
    const moved = range && adjustFormula(range, change.sheet, change);
    return moved === "#REF!" ? "" : moved;
  };
  const next = charts.flatMap((chart) => {
    const labelsRange = move(chart.labelsRange);
    const valuesRanges = chart.valuesRanges.map(move).filter(Boolean);
    if (chart.valuesRanges.length > 0 && valuesRanges.length === 0) return [];
    const same = labelsRange === chart.labelsRange && valuesRanges.join() === chart.valuesRanges.join();
    return [same ? chart : { ...chart, labelsRange, valuesRanges }];
  });
  return next.length === charts.length && next.every((chart, i) => chart === charts[i]) ? charts : next;
}

/* ───────── Proposals ───────── */

/**
 * The id of what an op touches: a block, a slide, a sheet, "sheet!B2" for cells, "title" or "email".
 * An insertion touches only the new item; when the place it goes after is gone, applying it says so.
 * To know if a change by hand makes a proposal stale, use `opsConflict`.
 */
export function opTarget(op: DocOp): string {
  switch (op.op) {
    case "set_title": return "title";
    case "set_email": return "email";
    case "insert_block": return op.block.id;
    case "insert_slide": return op.slide.id;
    case "add_sheet": return op.sheet.id;
    case "replace_block":
    case "delete_block":
    case "set_table_cells":
    case "move_block": return op.blockId;
    case "replace_slide":
    case "delete_slide":
    case "move_slide": return op.slideId;
    case "set_cells": return `${op.sheetId}!${bounds(op.cells)}`;
    default: return op.sheetId;
  }
}

function bounds(cells: Array<{ row: number; col: number }>): string {
  if (cells.length === 0) return "";
  let [top, left, bottom, right] = [Infinity, Infinity, 0, 0];
  for (const { row, col } of cells) {
    top = Math.min(top, row);
    left = Math.min(left, col);
    bottom = Math.max(bottom, row);
    right = Math.max(right, col);
  }
  const start = toA1(top, left);
  const end = toA1(bottom, right);
  return start === end ? start : `${start}:${end}`;
}

/** True when `done`, just applied, makes the waiting `proposal` about something that is not there as it was. */
export function opsConflict(done: DocOp, proposal: DocOp): boolean {
  if (done.op === "set_title" || proposal.op === "set_title") return done.op === proposal.op;
  if (done.op === "set_email" && proposal.op === "set_email") {
    return (["to", "cc", "subject"] as const).some((key) => done[key] !== undefined && proposal[key] !== undefined);
  }
  if ("sheetId" in done && "sheetId" in proposal) {
    if (done.sheetId !== proposal.sheetId) return false;
    if (done.op === "delete_sheet") return true;
    if (done.op === "set_cells" && proposal.op === "set_cells") {
      const touched = new Set(done.cells.map((c) => toA1(c.row, c.col)));
      return proposal.cells.some((c) => touched.has(toA1(c.row, c.col)));
    }
    const moves = (op: DocOp) => /^(insert|delete)_(rows|cols)$/.test(op.op);
    // Rows that come or go move the cells a proposal names.
    if (moves(done)) return proposal.op !== "rename_sheet" && proposal.op !== "delete_sheet";
    return done.op === proposal.op && !moves(proposal);
  }
  if (done.op === "set_table_cells" && proposal.op === "set_table_cells") {
    return done.blockId === proposal.blockId && proposal.cells.some((c) => done.cells.some((d) => d.row === c.row && d.col === c.col));
  }
  // Moving a paragraph leaves its words alone, and the other way round.
  if (done.op === "move_block" || done.op === "move_slide") return done.op === proposal.op && opTarget(done) === opTarget(proposal);
  const removed = done.op === "delete_block" || done.op === "delete_slide";
  if (removed && "afterId" in proposal && proposal.afterId === opTarget(done)) return true;
  if (!removed && (proposal.op === "move_block" || proposal.op === "move_slide")) return false;
  return opTarget(done) === opTarget(proposal);
}

/** What stands there now and what would, in plain text without any word of ours, so it needs no translation. */
export function describeOp(content: DocContent, op: DocOp, locale: LocaleCode = "en"): { before: string; after: string } {
  switch (op.op) {
    case "set_title": return { before: "", after: op.title };
    case "replace_block": return { before: blockText(find(blocksOf(content, op), op.blockId)), after: blockText(op.block) };
    case "set_table_cells": return describeCells(find(blocksOf(content, op), op.blockId), op);
    case "insert_block": return { before: "", after: blockText(op.block) };
    case "delete_block": return { before: blockText(find(blocksOf(content, op), op.blockId)), after: "" };
    case "move_block": return describeMove(blocksOf(content, op), op.blockId, op.afterId, blockText);
    case "set_email": {
      if (content.kind !== "email") return wrongKind(content, op);
      const now = content.email;
      const lines = (e: { to?: string[]; cc?: string[]; subject?: string }) =>
        [op.to && e.to?.join(", "), op.cc && e.cc?.join(", "), op.subject !== undefined && e.subject].filter((v) => typeof v === "string").join("\n");
      return { before: lines(now), after: lines(op) };
    }
    case "replace_slide":
    case "insert_slide":
    case "delete_slide":
    case "move_slide": {
      if (content.kind !== "slides") return wrongKind(content, op);
      if (op.op === "insert_slide") return { before: "", after: slideText(op.slide) };
      if (op.op === "move_slide") return describeMove(content.slides, op.slideId, op.afterId, (s) => s.title);
      return { before: slideText(find(content.slides, op.slideId)), after: op.op === "replace_slide" ? slideText(op.slide) : "" };
    }
    default:
      if (content.kind !== "sheet") return wrongKind(content, op);
      return describeSheetOp(content.sheets, op, locale);
  }
}

function find<T extends Item>(items: T[], id: string): T {
  return items[indexIn(items, id)]!;
}

/** The item under the one it follows, before and after. */
function describeMove<T extends Item>(items: T[], id: string, afterId: string | null, words: (item: T) => string) {
  const i = indexIn(items, id);
  const under = (above: T | undefined) => [...(above ? [words(above)] : []), words(items[i]!)].join("\n");
  return { before: under(items[i - 1]), after: under(afterId === null ? undefined : find(items, afterId)) };
}

/** A colour alone may be the whole change: it is said in words. */
const COLOURS: Record<LocaleCode, Record<CellFill, string>> = {
  en: { red: "red", yellow: "yellow", green: "green" },
  fr: { red: "rouge", yellow: "jaune", green: "vert" },
};

function describeSheetOp(sheets: Sheet[], op: SheetOp, locale: LocaleCode): { before: string; after: string } {
  const rowsText = (rows: Cell[][]) => rows.map((row) => row.map((cell) => cellText(cell, locale)).join("\t")).join("\n");
  if (op.op === "add_sheet") {
    const [sheet] = recalculate([op.sheet]);
    return { before: "", after: `${op.sheet.name}\n${rowsText(sheet!.rows)}`.trim() };
  }
  const sheet = find(sheets, op.sheetId);
  switch (op.op) {
    case "rename_sheet": return { before: sheet.name, after: op.name };
    case "delete_sheet": return { before: `${sheet.name}\n${rowsText(sheet.rows)}`.trim(), after: "" };
    case "set_charts": {
      const titles = (charts: SheetChart[]) => charts.map((c) => c.title).join("\n");
      return { before: titles(sheet.charts), after: titles(op.charts) };
    }
    case "set_cells": {
      const applied = applyDocOps({ kind: "sheet", sheets }, [op]) as Extract<DocContent, { kind: "sheet" }>;
      const now = find(applied.sheets, sheet.id);
      const lines = (from: Sheet) =>
        op.cells
          .map(({ row, col }) => {
            const cell = from.rows[row]?.[col];
            const shown = cellText(cell, locale);
            const says = [cell?.formula ? `${shown} (${cell.formula})` : shown, cell?.fill ? COLOURS[locale][cell.fill] : ""].filter(Boolean).join(", ");
            return `${toA1(row, col)}${locale === "fr" ? " :" : ":"} ${says}`.trimEnd();
          })
          .join("\n");
      return { before: lines(sheet), after: lines(now) };
    }
    default: {
      const byRow = op.op.endsWith("rows");
      const name = (n: number) => (byRow ? String(n + 1) : columnName(n));
      const span = op.count === 1 ? name(op.at) : `${name(op.at)}:${name(op.at + op.count - 1)}`;
      if (op.op.startsWith("insert")) return { before: "", after: `+ ${span}` };
      const gone = byRow ? sheet.rows.slice(op.at, op.at + op.count) : sheet.rows.map((row) => row.slice(op.at, op.at + op.count));
      return { before: `${span}\n${rowsText(gone)}`.trim(), after: "" };
    }
  }
}
