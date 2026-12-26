import { createHash } from "node:crypto";
import { applyDocOps, fieldValues, tableCells, type Author, type Block, type Cell, type DocContent, type DocOp, type Sheet, type Slide } from "@cocoon/shared";
import { GatewayError } from "../ports.js";
import { WORDS } from "./words.js";

/**
 * What undo brings back. `layout` has a mark per sheet that moves each time rows or columns do:
 * the same address then means another cell, even when both are empty.
 */
export interface View {
  title: string;
  content: DocContent;
  layout: Record<string, string>;
}

/** Same words, whatever the order of the keys and whoever wrote them. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (key, v: unknown) => {
    if (key === "author") return undefined;
    if (typeof v !== "object" || v === null || Array.isArray(v)) return v;
    return Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  });
}

const digest = (value: unknown): string => createHash("sha256").update(canonical(value)).digest("base64url").slice(0, 22);

export const blocksOf = (content: DocContent): Block[] =>
  content.kind === "text" ? content.blocks : content.kind === "email" ? content.email.blocks : [];
const slidesOf = (content: DocContent): Slide[] => (content.kind === "slides" ? content.slides : []);
const sheetOf = (content: DocContent, id: string): Sheet | undefined =>
  content.kind === "sheet" ? content.sheets.find((s) => s.id === id) : undefined;

/** What a person sees as the content of a cell; an empty one is the same as a missing one. */
function cellState(cell: Cell | undefined): unknown {
  if (!cell || (cell.value === null && !cell.formula && !cell.fill)) return null;
  // The value of a formula follows other cells: only the formula says if this one was changed.
  return cell.formula ? { formula: cell.formula, format: cell.format, bold: cell.bold, fill: cell.fill } : cell;
}

function itemState(items: Array<{ id: string }>, id: string, afterId?: string | null): string | null {
  const item = items.find((i) => i.id === id);
  if (!item || (afterId && !items.some((i) => i.id === afterId))) return null;
  return digest(item);
}

/** A print of what the op is about, as it stands in `view`. Null when it is not there. */
export function stateOf(view: View, op: DocOp): string | null {
  const { content } = view;
  switch (op.op) {
    case "set_title":
      return digest(view.title);
    case "replace_block":
    case "delete_block":
      return itemState(blocksOf(content), op.blockId);
    case "move_block":
      return itemState(blocksOf(content), op.blockId, op.afterId);
    case "set_table_cells": {
      // Its own words; `sameCells` says whether it is still beside the same ones.
      const now = tableCells(blocksOf(content).find((b) => b.id === op.blockId), op);
      return now && digest(now);
    }
    case "set_fields": {
      const now = fieldValues(content, op);
      return now && digest(now);
    }
    case "insert_block":
      return op.afterId === null || blocksOf(content).some((b) => b.id === op.afterId) ? "here" : null;
    case "replace_slide":
    case "delete_slide":
      return itemState(slidesOf(content), op.slideId);
    case "move_slide":
      return itemState(slidesOf(content), op.slideId, op.afterId);
    case "insert_slide":
      return op.afterId === null || slidesOf(content).some((s) => s.id === op.afterId) ? "here" : null;
    case "add_sheet":
      return content.kind === "sheet" ? "here" : null;
    case "set_email":
      if (content.kind !== "email") return null;
      return digest([op.to && content.email.to, op.cc && content.email.cc, op.subject !== undefined && content.email.subject]);
    default: {
      const sheet = sheetOf(content, op.sheetId);
      if (!sheet) return null;
      const mark = view.layout[sheet.id] ?? "";
      if (op.op === "rename_sheet") return digest(sheet.name);
      if (op.op === "set_charts") return digest([mark, sheet.charts]);
      if (op.op === "set_cells") return digest([mark, op.cells.map((c) => cellState(sheet.rows[c.row]?.[c.col]))]);
      if (op.op === "delete_sheet") return digest([mark, sheet.name, sheet.charts, sheet.rows.map((r) => r.map(cellState))]);
      if (op.op === "delete_rows") return digest([mark, sheet.rows.slice(op.at, op.at + op.count).map((r) => r.map(cellState))]);
      if (op.op === "delete_cols") return digest([mark, sheet.rows.map((r) => r.slice(op.at, op.at + op.count).map(cellState))]);
      return digest(mark);
    }
  }
}

/** Says who wrote what the op brings. */
export function stamp(op: DocOp, author: Author): DocOp {
  const cellBy = (cell: Cell): Cell => ({ ...cell, author });
  switch (op.op) {
    case "replace_block":
      return { ...op, block: { ...op.block, id: op.blockId, author } };
    case "insert_block":
      return { ...op, block: { ...op.block, author } };
    case "replace_slide":
      return { ...op, slide: { ...op.slide, id: op.slideId, author } };
    case "insert_slide":
      return { ...op, slide: { ...op.slide, author } };
    case "set_table_cells":
      return { ...op, author };
    case "set_cells":
      return { ...op, cells: op.cells.map((c) => ({ ...c, cell: c.cell && cellBy(c.cell) })) };
    case "add_sheet":
      return { ...op, sheet: { ...op.sheet, rows: op.sheet.rows.map((r) => r.map(cellBy)) } };
    default:
      return op;
  }
}

/** Applies the ops one after the other, all or nothing. Throws `bad_request` when one is impossible. */
export function applyOps(view: View, ops: DocOp[]): View {
  let { title, content, layout } = view;
  // Cells wait to be written together: the sheets are calculated once, not once a cell.
  let cells: DocOp[] = [];
  const write = (batch: DocOp[]): void => {
    if (batch.length === 0) return;
    try {
      content = applyDocOps(content, batch);
    } catch {
      throw new GatewayError("bad_request", WORDS.badChange);
    }
  };
  for (const op of ops) {
    if (op.op === "set_title") {
      title = op.title.trim();
      continue;
    }
    if (content.kind === "source" && op.op !== "set_fields") throw new GatewayError("not_allowed", WORDS.readOnly);
    if (stateOf({ title, content, layout }, op) === null) {
      throw new GatewayError("bad_request", WORDS.badChange);
    }
    if (op.op === "set_cells") {
      cells.push(op);
      continue;
    }
    write([...cells, op]);
    cells = [];
    if (op.op === "insert_rows" || op.op === "delete_rows" || op.op === "insert_cols" || op.op === "delete_cols") {
      layout = { ...layout, [op.sheetId]: digest([layout[op.sheetId] ?? "", op]) };
    }
  }
  write(cells);
  return { title, content, layout };
}

/** Edits that follow each other on the same thing share a key, and so one undo step. */
export function editKey(ops: DocOp[]): string | null {
  const op = ops[0];
  if (!op || ops.length !== 1) return null;
  if (op.op === "replace_block") return `block:${op.blockId}`;
  if (op.op === "set_table_cells" && op.cells.length === 1) return `cell:${op.blockId}:${op.cells[0]!.row}:${op.cells[0]!.col}`;
  if (op.op === "set_fields" && op.fields.length === 1) return `field:${op.fields[0]!.id}`;
  if (op.op === "replace_slide") return `slide:${op.slideId}`;
  if (op.op === "set_title") return "title";
  if (op.op === "set_email") return `email:${Object.keys(op).sort().join()}`;
  if (op.op === "set_cells" && op.cells.length === 1) return `cell:${op.sheetId}:${op.cells[0]!.row}:${op.cells[0]!.col}`;
  return null;
}
