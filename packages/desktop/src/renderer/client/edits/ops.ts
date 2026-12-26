import { applyDocOps, fieldValues, newId, runsText, tableCells, type Block, type CanvasDoc, type Cell, type DocContent, type DocOp } from "@cocoon/shared";
import { keepsPlace, putCells } from "./cells.js";

/** The same function as the gateway, plus the title, which is not in the content. */
export function applyToDoc(doc: CanvasDoc, ops: DocOp[]): CanvasDoc {
  const inside = ops.filter((op) => op.op !== "set_title");
  const title = ops.reduce((held, op) => (op.op === "set_title" ? op.title : held), doc.title);
  return { ...doc, title, content: inside.length ? applyDocOps(doc.content, inside) : doc.content };
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

export const blocksOf = (content: DocContent): Block[] =>
  content.kind === "text" ? content.blocks : content.kind === "email" ? content.email.blocks : [];

const sheetsOf = (content: DocContent) => (content.kind === "sheet" ? content.sheets : []);
const slidesOf = (content: DocContent) => (content.kind === "slides" ? content.slides : []);

/**
 * Two changes on the same target, one after the other, become one. Only next neighbours are
 * joined: a move or a deleted row between them can change what the target means.
 */
export function coalesce(ops: readonly DocOp[], op: DocOp): DocOp[] {
  const last = ops.at(-1);
  const joined = last && join(last, op);
  return joined ? [...ops.slice(0, -1), joined] : [...ops, op];
}

function join(a: DocOp, b: DocOp): DocOp | null {
  if (a.op === "set_title" && b.op === "set_title") return b;
  if (a.op === "set_email" && b.op === "set_email") return { ...a, ...b };
  if (a.op === "replace_block" && b.op === "replace_block" && a.blockId === b.blockId && a.block.id === a.blockId) return b;
  if (a.op === "insert_block" && b.op === "replace_block" && a.block.id === b.blockId) return { ...a, block: b.block };
  if ((a.op === "insert_block" || a.op === "replace_block") && b.op === "set_table_cells" && a.block.id === b.blockId && a.block.type === "table") return { ...a, block: putCells(a.block, b) };
  if (a.op === "set_table_cells" && b.op === "set_table_cells" && a.blockId === b.blockId && a.beside === b.beside) {
    // The same cells written again. Those of another cell stay apart: one may be lost without the other.
    return a.cells.length === b.cells.length && a.cells.every((one, i) => one.row === b.cells[i].row && one.col === b.cells[i].col) ? b : null;
  }
  if (a.op === "set_fields" && b.op === "set_fields" && a.beside === b.beside) {
    return a.fields.length === b.fields.length && a.fields.every((one, i) => one.id === b.fields[i].id) ? b : null;
  }
  if (a.op === "replace_slide" && b.op === "replace_slide" && a.slideId === b.slideId && a.slide.id === a.slideId) return b;
  if (a.op === "insert_slide" && b.op === "replace_slide" && a.slide.id === b.slideId) return { ...a, slide: b.slide };
  if (a.op === "set_charts" && b.op === "set_charts" && a.sheetId === b.sheetId) return b;
  if (a.op === "rename_sheet" && b.op === "rename_sheet" && a.sheetId === b.sheetId) return b;
  if (a.op === "set_cells" && b.op === "set_cells" && a.sheetId === b.sheetId) {
    const kept = a.cells.filter((one) => !b.cells.some((two) => two.row === one.row && two.col === one.col));
    return { ...a, cells: [...kept, ...b.cells] };
  }
  return null;
}

/** `fits`: apply it again. `done`: the other side already has it. `clash`: someone else changed the same place. */
export type Fit = "fits" | "done" | "clash";

/** Compares the place an op touches in the document the person had (`base`) and in the one there is now. */
export function fitOf(op: DocOp, base: CanvasDoc, now: CanvasDoc): Fit {
  const both = <T>(read: (content: DocContent) => T | undefined, wanted?: T): Fit => {
    const was = read(base.content);
    const is = read(now.content);
    if (wanted !== undefined && is !== undefined && same(is, wanted)) return "done";
    if (is === undefined) return "clash";
    return was === undefined || same(was, is) ? "fits" : "clash";
  };
  const block = (id: string) => (content: DocContent) => blocksOf(content).find((one) => one.id === id);
  const slide = (id: string) => (content: DocContent) => slidesOf(content).find((one) => one.id === id);
  const sheet = (id: string) => (content: DocContent) => sheetsOf(content).find((one) => one.id === id);
  const placed = (exists: boolean, afterId: string | null, find: (id: string) => (content: DocContent) => unknown): Fit =>
    exists ? "done" : afterId === null || find(afterId)(now.content) ? "fits" : "clash";

  switch (op.op) {
    case "set_title":
      return now.title === op.title ? "done" : now.title === base.title ? "fits" : "clash";
    case "replace_block": return both(block(op.blockId), op.block);
    case "delete_block": return block(op.blockId)(now.content) ? both(block(op.blockId)) : "done";
    case "set_table_cells": {
      const [old, table] = [block(op.blockId)(base.content), block(op.blockId)(now.content)];
      const is = tableCells(table, op);
      if (!is || (old && !keepsPlace(old, table, op))) return "clash";
      return same(is, op.cells.map((c) => c.text)) ? "done" : !old || same(tableCells(old, op), is) ? "fits" : "clash";
    }
    case "insert_block": return placed(!!block(op.block.id)(now.content), op.afterId, block);
    case "move_block": return block(op.blockId)(now.content) && placed(false, op.afterId, block) === "fits" ? "fits" : "clash";
    case "replace_slide": return both(slide(op.slideId), op.slide);
    case "delete_slide": return slide(op.slideId)(now.content) ? both(slide(op.slideId)) : "done";
    case "insert_slide": return placed(!!slide(op.slide.id)(now.content), op.afterId, slide);
    case "move_slide": return slide(op.slideId)(now.content) && placed(false, op.afterId, slide) === "fits" ? "fits" : "clash";
    case "set_cells": {
      const [was, is] = [sheet(op.sheetId)(base.content), sheet(op.sheetId)(now.content)];
      if (!is) return "clash";
      if (op.cells.every((c) => holds(is.rows[c.row]?.[c.col], c.cell))) return "done";
      // A row added or taken away above moves every address: the cells would land beside their place.
      const deepest = Math.max(...op.cells.map((c) => c.row));
      if (was && was.rows.length !== is.rows.length && was.rows.slice(0, deepest + 1).some((row, i) => !typed(row[0], is.rows[i]?.[0]))) return "clash";
      return op.cells.every((c) => !was || typed(was.rows[c.row]?.[c.col], is.rows[c.row]?.[c.col])) ? "fits" : "clash";
    }
    case "set_fields": return both((content) => fieldValues(content, op) ?? undefined, op.fields.map((one) => one.value));
    case "insert_rows": case "delete_rows": case "insert_cols": case "delete_cols":
      return both((content) => sheet(op.sheetId)(content)?.rows.map((row) => row.map((one) => one?.formula ?? one?.value)));
    case "add_sheet": return sheet(op.sheet.id)(now.content) ? "done" : "fits";
    case "rename_sheet": return both((content) => sheet(op.sheetId)(content)?.name, op.name);
    case "delete_sheet": return sheet(op.sheetId)(now.content) ? both(sheet(op.sheetId)) : "done";
    case "set_charts": return both((content) => sheet(op.sheetId)(content)?.charts, op.charts);
    case "set_email": {
      const { op: _name, ...fields } = op;
      const [was, is] = [base.content, now.content];
      if (was.kind !== "email" || is.kind !== "email") return "clash";
      const keys = Object.keys(fields) as Array<keyof typeof fields>;
      if (keys.every((key) => same(is.email[key], fields[key]))) return "done";
      return keys.every((key) => same(was.email[key], is.email[key])) ? "fits" : "clash";
    }
  }
}

/** What a person typed in a cell: the calculated value of a formula is not theirs. */
const typed = (a: Cell | undefined, b: Cell | undefined): boolean =>
  (a?.formula ?? a?.value ?? null) === (b?.formula ?? b?.value ?? null);
const holds = (is: Cell | undefined, wanted: Cell | null): boolean => typed(is, wanted ?? undefined);

/** The same words again, over what stands there now; at the end when their place is gone. `was`: the document they were written on. */
export function forced(op: DocOp, now: CanvasDoc, was?: CanvasDoc): DocOp | null {
  const blocks = blocksOf(now.content);
  const slides = slidesOf(now.content);
  switch (op.op) {
    case "replace_block": {
      const there = blocks.find((b) => b.id === op.blockId);
      const old = was && blocksOf(was.content).find((b) => b.id === op.blockId);
      // A line added here, an answer accepted there: written over it, the table would erase the answer. Both are kept.
      if (there?.type === "table" && old?.type === "table" && !same({ ...old, author: null }, { ...there, author: null })) {
        return { op: "insert_block", afterId: there.id, block: { ...op.block, id: newId("b") } };
      }
      return there ? op : { op: "insert_block", afterId: blocks.at(-1)?.id ?? null, block: op.block };
    }
    case "insert_block":
      return { ...op, afterId: blocks.some((b) => b.id === op.afterId) ? op.afterId : (blocks.at(-1)?.id ?? null) };
    case "replace_slide":
      return slides.some((s) => s.id === op.slideId) ? op : { op: "insert_slide", afterId: slides.at(-1)?.id ?? null, slide: op.slide };
    case "insert_slide":
      return { ...op, afterId: slides.some((s) => s.id === op.afterId) ? op.afterId : (slides.at(-1)?.id ?? null) };
    case "set_cells": case "set_charts": case "rename_sheet":
      return sheetsOf(now.content).some((s) => s.id === op.sheetId) ? op : null;
    case "set_table_cells": {
      const there = (doc: CanvasDoc | undefined) => doc && blocksOf(doc.content).find((b) => b.id === op.blockId);
      if (tableCells(there(now), op) && (!was || keepsPlace(there(was), there(now), op))) return op;
      return { op: "insert_block", afterId: blocks.at(-1)?.id ?? null, block: { id: newId("b"), type: "paragraph", runs: [{ text: wordsOf(op) }], author: "user" } };
    }
    case "set_fields":
      return fieldValues(now.content, op) ? op : null;
    case "set_title": case "set_email": case "add_sheet":
      return op;
    default:
      return null;
  }
}

/** Only an op that carries words is worth « Restore my text ». */
export function wordsOf(op: DocOp): string {
  if (op.op === "replace_block" || op.op === "insert_block") return "runs" in op.block ? runsText(op.block.runs) : op.block.type;
  if (op.op === "replace_slide" || op.op === "insert_slide") return op.slide.title || op.slide.bullets.join(" ") || op.slide.id;
  if (op.op === "set_cells") return op.cells.map((c) => c.cell?.formula ?? c.cell?.value ?? "").join(" ").trim();
  if (op.op === "set_table_cells") return op.cells.map((c) => c.text).join(" ").trim();
  if (op.op === "set_fields") return op.fields.map((one) => one.value).join(" ").trim();
  if (op.op === "set_title") return op.title;
  if (op.op === "set_email") return op.subject ?? [...(op.to ?? []), ...(op.cc ?? [])].join(" ");
  return "";
}
