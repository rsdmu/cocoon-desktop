import { newId, runsText, type Block, type TextRun } from "@cocoon/shared";

/** The text as values: every act of the editor is a function from blocks to blocks. No DOM here. */
export type TextBlock = Exclude<Block, { type: "table" } | { type: "image" }>;
export type Mark = "bold" | "italic" | "underline";
export type StyleId = "paragraph" | "h1" | "h2" | "h3" | "bullets" | "numbers" | "quote";
export type Align = "left" | "center" | "right";

export interface Pos { blockId: string; offset: number }
export interface Sel { anchor: Pos; focus: Pos }
/** What an act gives back: the new text, and where the caret stands in it. */
export interface Edit { blocks: Block[]; sel: Sel | null }

export const MARKS: Mark[] = ["bold", "italic", "underline"];
export const MAX_INDENT = 8;

export const isText = (block: Block | undefined): block is TextBlock =>
  !!block && block.type !== "table" && block.type !== "image";
export const caret = (blockId: string, offset: number): Sel => ({ anchor: { blockId, offset }, focus: { blockId, offset } });
export const lengthOf = (block: Block): number => (isText(block) ? runsText(block.runs).length : 0);
export const emptyParagraph = (): Block => ({ id: newId("b"), type: "paragraph", runs: [], author: "user" });
export const indexOf = (blocks: Block[], id: string): number => blocks.findIndex((b) => b.id === id);

const sameMarks = (a: TextRun, b: TextRun) => MARKS.every((m) => !!a[m] === !!b[m]);

/** Runs in one form only, so that two equal texts are equal values. */
export function tidy(runs: TextRun[]): TextRun[] {
  const out: TextRun[] = [];
  for (const run of runs) {
    if (!run.text) continue;
    const last = out[out.length - 1];
    if (last && sameMarks(last, run)) last.text += run.text;
    else {
      const next: TextRun = { text: run.text };
      for (const m of MARKS) if (run[m]) next[m] = true;
      out.push(next);
    }
  }
  return out;
}

function sliceRuns(runs: TextRun[], from: number, to = Infinity): TextRun[] {
  const out: TextRun[] = [];
  let at = 0;
  for (const run of runs) {
    const text = run.text.slice(Math.max(0, from - at), Math.max(0, to - at));
    if (text) out.push({ ...run, text });
    at += run.text.length;
  }
  return tidy(out);
}

/** The marks a letter typed at this place takes: those of the letter before it. */
export function marksAt(runs: TextRun[], offset: number): Partial<Record<Mark, boolean>> {
  let at = 0;
  for (const run of runs) {
    at += run.text.length;
    if (offset <= at) return { bold: run.bold, italic: run.italic, underline: run.underline };
  }
  return {};
}

/** The person wrote in it: from now on it is theirs. */
export function withRuns(block: TextBlock, runs: TextRun[]): TextBlock {
  return { ...block, runs: tidy(runs), author: "user" };
}

/** The two ends in the order of the text, or null when a block is gone. */
export function ordered(blocks: Block[], sel: Sel): { from: Pos; to: Pos; a: number; b: number } | null {
  const a = indexOf(blocks, sel.anchor.blockId);
  const b = indexOf(blocks, sel.focus.blockId);
  if (a < 0 || b < 0) return null;
  const forward = a < b || (a === b && sel.anchor.offset <= sel.focus.offset);
  return forward ? { from: sel.anchor, to: sel.focus, a, b } : { from: sel.focus, to: sel.anchor, a: b, b: a };
}

export const isCaret = (sel: Sel): boolean => sel.anchor.blockId === sel.focus.blockId && sel.anchor.offset === sel.focus.offset;

function splice(blocks: Block[], at: number, count: number, ...put: Block[]): Block[] {
  return [...blocks.slice(0, at), ...put, ...blocks.slice(at + count)];
}

/** Takes out what is selected; what stays of the two ends becomes one block. */
export function removeRange(blocks: Block[], sel: Sel): Edit {
  const range = ordered(blocks, sel);
  if (!range || isCaret(sel)) return { blocks, sel };
  const { from, to, a, b } = range;
  const first = blocks[a];
  const last = blocks[b];
  const head = isText(first) ? sliceRuns(first.runs, 0, from.offset) : [];
  const tail = isText(last) ? sliceRuns(last.runs, to.offset) : [];
  if (isText(first)) return { blocks: splice(blocks, a, b - a + 1, withRuns(first, [...head, ...tail])), sel: caret(first.id, from.offset) };
  // It began on a table or an image: that one goes, the end of the text stays.
  const kept = isText(last) && a !== b ? withRuns(last, tail) : emptyParagraph();
  return { blocks: splice(blocks, a, b - a + 1, kept), sel: caret(kept.id, 0) };
}

function insertRuns(blocks: Block[], sel: Sel, runs: TextRun[]): Edit {
  const cleared = removeRange(blocks, sel);
  const at = cleared.sel!.anchor;
  const i = indexOf(cleared.blocks, at.blockId);
  const block = cleared.blocks[i];
  if (!isText(block)) return cleared;
  const next = withRuns(block, [...sliceRuns(block.runs, 0, at.offset), ...runs, ...sliceRuns(block.runs, at.offset)]);
  return { blocks: splice(cleared.blocks, i, 1, next), sel: caret(block.id, at.offset + runsText(runs).length) };
}

export function insertText(blocks: Block[], sel: Sel, text: string, marks?: Partial<Record<Mark, boolean>>): Edit {
  const range = ordered(blocks, sel);
  if (!range) return { blocks, sel };
  const block = blocks[range.a];
  // Over a selection the new letters look like the first one they replace.
  const own = marks ?? (isText(block) ? marksAt(block.runs, isCaret(sel) ? range.from.offset : range.from.offset + 1) : {});
  return insertRuns(blocks, sel, [{ text, ...own }]);
}

const asParagraph = (block: TextBlock, runs = block.runs): Block => ({ id: block.id, type: "paragraph", runs, author: "user" });

/** Enter. An empty item of a list steps out of it, as in every word processor. */
export function splitBlock(blocks: Block[], sel: Sel): Edit {
  const cleared = removeRange(blocks, sel);
  const at = cleared.sel!.anchor;
  const i = indexOf(cleared.blocks, at.blockId);
  const block = cleared.blocks[i];
  if (!isText(block)) return cleared;
  const length = lengthOf(block);
  if (length === 0 && block.type === "list_item") {
    const next: Block = block.indent > 0 ? { ...block, indent: block.indent - 1, author: "user" } : asParagraph(block);
    return { blocks: splice(cleared.blocks, i, 1, next), sel: caret(block.id, 0) };
  }
  if (length === 0 && block.type === "quote") {
    return { blocks: splice(cleared.blocks, i, 1, asParagraph(block)), sel: caret(block.id, 0) };
  }
  const id = newId("b");
  if (at.offset === 0 && length > 0) {
    // The block goes down whole and keeps its id: only the empty line above it is new.
    const above: Block = block.type === "heading" ? { id, type: "paragraph", runs: [], author: "user" } : { ...block, id, runs: [], author: "user" };
    return { blocks: splice(cleared.blocks, i, 0, above), sel: caret(block.id, 0) };
  }
  const tail = sliceRuns(block.runs, at.offset);
  const below: Block = block.type === "heading" && at.offset === length
    ? { id, type: "paragraph", runs: [], author: "user" }
    : { ...block, id, runs: tail, author: "user" };
  const put = at.offset === length ? [block, below] : [withRuns(block, sliceRuns(block.runs, 0, at.offset)), below];
  return { blocks: splice(cleared.blocks, i, 1, ...put), sel: caret(id, 0) };
}

/** Backspace at the start of a block: first it loses its style, then it joins the one above. */
export function mergeBack(blocks: Block[], blockId: string): Edit {
  const i = indexOf(blocks, blockId);
  const block = blocks[i];
  if (!isText(block)) return { blocks, sel: null };
  if (block.type === "list_item" && block.indent > 0) {
    return { blocks: splice(blocks, i, 1, { ...block, indent: block.indent - 1, author: "user" }), sel: caret(blockId, 0) };
  }
  if (block.type !== "paragraph") return { blocks: splice(blocks, i, 1, asParagraph(block)), sel: caret(blockId, 0) };
  const above = blocks[i - 1];
  if (!above) return { blocks, sel: caret(blockId, 0) };
  if (!isText(above)) {
    // Nothing joins a table: an empty line goes, else the caret stays.
    if (lengthOf(block) > 0 || blocks.length === 1) return { blocks, sel: caret(blockId, 0) };
    const next = splice(blocks, i, 1);
    return { blocks: next, sel: isText(next[i]) ? caret(next[i].id, 0) : null };
  }
  if (lengthOf(above) === 0) return { blocks: splice(blocks, i - 1, 1), sel: caret(blockId, 0) };
  const joined = lengthOf(block) === 0 ? above : withRuns(above, [...above.runs, ...block.runs]);
  return { blocks: splice(blocks, i - 1, 2, joined), sel: caret(above.id, lengthOf(above)) };
}

/** Delete at the end of a block: the one below comes up. */
export function mergeForward(blocks: Block[], blockId: string): Edit {
  const i = indexOf(blocks, blockId);
  const block = blocks[i];
  const below = blocks[i + 1];
  if (!isText(block) || !isText(below)) return { blocks, sel: caret(blockId, block ? lengthOf(block) : 0) };
  const joined = lengthOf(below) === 0 ? block : withRuns(block, [...block.runs, ...below.runs]);
  return { blocks: splice(blocks, i, 2, joined), sel: caret(blockId, lengthOf(block)) };
}

/** The part of each block that is selected. */
export function covered(blocks: Block[], sel: Sel): Array<{ index: number; from: number; to: number }> {
  const range = ordered(blocks, sel);
  if (!range) return [];
  const out = [];
  for (let i = range.a; i <= range.b; i += 1) {
    out.push({ index: i, from: i === range.a ? range.from.offset : 0, to: i === range.b ? range.to.offset : lengthOf(blocks[i]) });
  }
  return out;
}

export function hasMark(blocks: Block[], sel: Sel, mark: Mark): boolean {
  let letters = 0;
  for (const { index, from, to } of covered(blocks, sel)) {
    const block = blocks[index];
    if (!isText(block)) continue;
    for (const run of sliceRuns(block.runs, from, to)) {
      letters += 1;
      if (!run[mark]) return false;
    }
  }
  return letters > 0;
}

export function setMark(blocks: Block[], sel: Sel, mark: Mark, on: boolean): Edit {
  const next = [...blocks];
  for (const { index, from, to } of covered(blocks, sel)) {
    const block = blocks[index];
    if (!isText(block) || from >= to) continue;
    const middle = sliceRuns(block.runs, from, to).map((run) => ({ ...run, [mark]: on }));
    next[index] = withRuns(block, [...sliceRuns(block.runs, 0, from), ...middle, ...sliceRuns(block.runs, to)]);
  }
  return { blocks: next, sel };
}

export function styleOf(block: Block | undefined): StyleId | null {
  if (!isText(block)) return null;
  if (block.type === "heading") return `h${block.level}`;
  if (block.type === "list_item") return block.ordered ? "numbers" : "bullets";
  return block.type;
}

function restyle(block: TextBlock, style: StyleId): Block {
  if (styleOf(block) === style) return block;
  const base = { id: block.id, runs: block.runs, author: "user" as const };
  switch (style) {
    case "h1": return { ...base, type: "heading", level: 1 };
    case "h2": return { ...base, type: "heading", level: 2 };
    case "h3": return { ...base, type: "heading", level: 3 };
    case "bullets":
    case "numbers":
      return { ...base, type: "list_item", ordered: style === "numbers", indent: block.type === "list_item" ? block.indent : 0 };
    case "quote": return { ...base, type: "quote" };
    default: return { ...base, type: "paragraph" };
  }
}

function eachText(blocks: Block[], sel: Sel, act: (block: TextBlock) => Block): Edit {
  const next = [...blocks];
  for (const { index } of covered(blocks, sel)) {
    const block = blocks[index];
    if (isText(block)) next[index] = act(block);
  }
  return { blocks: next, sel };
}

export const setStyle = (blocks: Block[], sel: Sel, style: StyleId): Edit => eachText(blocks, sel, (b) => restyle(b, style));

export const setAlign = (blocks: Block[], sel: Sel, align: Align): Edit =>
  eachText(blocks, sel, (b) => (b.type === "paragraph" && (b.align ?? "left") !== align ? { ...b, align, author: "user" } : b));

/** Null when nothing moves: the key then does what it does everywhere, it leaves the text. */
export function indent(blocks: Block[], sel: Sel, by: 1 | -1): Edit | null {
  let moved = false;
  const edit = eachText(blocks, sel, (b) => {
    if (b.type !== "list_item") return b;
    const above = blocks[indexOf(blocks, b.id) - 1];
    const most = above?.type === "list_item" ? Math.min(MAX_INDENT, above.indent + 1) : 0;
    const to = by > 0 ? Math.min(b.indent + 1, Math.max(most, b.indent)) : Math.max(0, b.indent - 1);
    if (to === b.indent) return b;
    moved = true;
    return { ...b, indent: to, author: "user" };
  });
  return moved ? edit : null;
}

/** « # », « - », « 1. », « > » and a space at the start of a paragraph give it its style. */
export function shortcut(blocks: Block[], sel: Sel): Edit | null {
  const block = blocks[indexOf(blocks, sel.focus.blockId)];
  if (!isCaret(sel) || block?.type !== "paragraph") return null;
  const before = runsText(block.runs).slice(0, sel.focus.offset);
  const styles: Record<string, StyleId> = { "#": "h1", "##": "h2", "###": "h3", "-": "bullets", "*": "bullets", ">": "quote", "1.": "numbers", "1)": "numbers" };
  const style = styles[before];
  if (!style) return null;
  const cut = withRuns(block, sliceRuns(block.runs, before.length));
  return { blocks: splice(blocks, indexOf(blocks, block.id), 1, restyle(cut as TextBlock, style)), sel: caret(block.id, 0) };
}

/** Puts blocks at the caret: one block of words flows into the line, several split it. */
export function insertBlocks(blocks: Block[], sel: Sel, put: Block[]): Edit {
  if (put.length === 0) return { blocks, sel };
  const only = put[0];
  if (put.length === 1 && isText(only) && only.type === "paragraph") return insertRuns(blocks, sel, only.runs);
  const cleared = removeRange(blocks, sel);
  const at = cleared.sel!.anchor;
  const i = indexOf(cleared.blocks, at.blockId);
  const block = cleared.blocks[i];
  const last = put[put.length - 1];
  const end = isText(last) ? caret(last.id, lengthOf(last)) : null;
  if (!isText(block)) return { blocks: splice(cleared.blocks, i + 1, 0, ...put), sel: end };
  const head = sliceRuns(block.runs, 0, at.offset);
  const tail = sliceRuns(block.runs, at.offset);
  const kept: Block[] = head.length ? [tail.length ? withRuns(block, head) : block] : [];
  const rest: Block[] = tail.length ? [{ ...block, id: head.length ? newId("b") : block.id, runs: tail, author: "user" }] : [];
  // After a table there is always a line to go on writing.
  if (!rest.length && !isText(last) && !isText(cleared.blocks[i + 1])) rest.push(emptyParagraph());
  const next = splice(cleared.blocks, i, 1, ...kept, ...put, ...rest);
  return { blocks: next, sel: end ?? (rest[0] ? caret(rest[0].id, 0) : null) };
}

export function moveBlock(blocks: Block[], blockId: string, by: 1 | -1): Block[] {
  const i = indexOf(blocks, blockId);
  const to = i + by;
  if (i < 0 || to < 0 || to >= blocks.length) return blocks;
  const next = [...blocks];
  [next[i], next[to]] = [next[to], next[i]];
  return next;
}

export function replaceBlock(blocks: Block[], block: Block): Block[] {
  return blocks.map((b) => (b.id === block.id ? block : b));
}

/** The words selected, one line a block. */
export function selectedText(blocks: Block[], sel: Sel): string {
  return covered(blocks, sel)
    .map(({ index, from, to }) => {
      const block = blocks[index];
      if (block.type === "table") return [block.headers, ...block.rows].map((r) => r.join("\t")).join("\n");
      return block.type === "image" ? block.alt : runsText(block.runs).slice(from, to);
    })
    .join("\n");
}

/** The selected part as blocks, for the clipboard. */
export function selectedBlocks(blocks: Block[], sel: Sel): Block[] {
  return covered(blocks, sel).map(({ index, from, to }) => {
    const block = blocks[index];
    return isText(block) ? { ...block, runs: sliceRuns(block.runs, from, to) } : block;
  });
}
