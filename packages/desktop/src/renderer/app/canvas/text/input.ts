import { runsText, type Block } from "@cocoon/shared";
import { matchKeys, isComposing, letterOf } from "@cocoon/kit";
import { blocksToHtml, htmlToBlocks, textToBlocks } from "./clipboard.js";
import type { EditorCore } from "./core.js";
import { cellOf, quoted, textEl, toPoint, toPos } from "./dom.js";
import {
  caret, indent, indexOf, insertBlocks, insertText, isCaret, isText, lengthOf, mergeBack, mergeForward, moveBlock, removeRange,
  selectedBlocks, selectedText, setStyle, shortcut, splitBlock, type Mark, type Sel, type StyleId,
} from "./model.js";

export interface InputActs {
  undo: () => void;
  redo: () => void;
  /** Alt+F10: the way of the keyboard to the small bar on the selection. */
  toBar: () => void;
}

const MARK_KEYS: Array<[string, Mark]> = [["Mod+B", "bold"], ["Mod+I", "italic"], ["Mod+U", "underline"]];
export const STYLE_KEYS: Array<[string, StyleId]> = [
  ["Mod+Alt+0", "paragraph"], ["Mod+Alt+1", "h1"], ["Mod+Alt+2", "h2"], ["Mod+Alt+3", "h3"],
  ["Mod+Shift+7", "numbers"], ["Mod+Shift+8", "bullets"], ["Mod+Shift+9", "quote"],
];

/**
 * Everything the person does with the keyboard, the clipboard and an input method. A plain letter
 * at a caret is written by the browser and read back; every other act is made on the values.
 */
export function attachInput(root: HTMLElement, core: EditorCore, acts: InputActs): () => void {
  const off = new AbortController();
  const on = <K extends keyof HTMLElementEventMap>(name: K, act: (event: HTMLElementEventMap[K]) => void) =>
    root.addEventListener(name, act, { signal: off.signal });
  /** Is it in a cell or a control? Else the caret is read again: the browser tells its moves late. */
  const outside = (event: Event) => {
    const el = event.target instanceof Element ? event.target : null;
    if (cellOf(document.getSelection()?.anchorNode ?? null) || el?.closest("[data-cell],[data-own],[data-stop]")) return true;
    core.follow();
    return false;
  };

  on("beforeinput", (event) => {
    if (event.inputType === "historyUndo" || event.inputType === "historyRedo") {
      event.preventDefault();
      if (event.inputType === "historyUndo") acts.undo(); else acts.redo();
      return;
    }
    if (outside(event)) return;
    beforeInput(root, core, event);
  });
  on("input", (event) => {
    if (outside(event) || core.composing) return;
    const now = core.domSel();
    if (now) core.readBack(now.focus.blockId);
  });
  on("compositionstart", (event) => {
    // What is selected over several blocks goes first: the browser would tear the blocks.
    if (!outside(event) && core.sel && !isCaret(core.sel)) core.commit(removeRange(core.blocks, core.sel), { step: true });
    core.startComposing();
  });
  on("compositionend", (event) => core.endComposing(outside(event)));

  on("keydown", (event) => {
    if (isComposing(event)) return;
    if (matchKeys(event, "Mod+Z")) { event.preventDefault(); acts.undo(); return; }
    if (matchKeys(event, "Mod+Shift+Z Mod+Y")) { event.preventDefault(); acts.redo(); return; }
    // « Save », « print » and the like act on what is on the page, not on what was sent.
    if ((event.metaKey || event.ctrlKey) && /^[spe]$/i.test(letterOf(event))) core.flush();
    if (!outside(event)) keyDown(root, core, event, acts);
  });

  const copy = (event: ClipboardEvent): boolean => {
    if (outside(event) || !core.sel || isCaret(core.sel) || !event.clipboardData) return false;
    event.preventDefault();
    event.clipboardData.setData("text/plain", selectedText(core.blocks, core.sel));
    event.clipboardData.setData("text/html", blocksToHtml(selectedBlocks(core.blocks, core.sel)));
    return true;
  };
  on("copy", (event) => void copy(event));
  on("cut", (event) => {
    if (copy(event) && core.sel) core.commit(removeRange(core.blocks, core.sel), { step: true });
  });
  on("paste", (event) => {
    if (outside(event)) return;
    event.preventDefault();
    if (core.sel) put(core, core.sel, event.clipboardData, core.plainPaste);
    core.plainPaste = false;
  });
  // The browser would move pieces of the page: a drag inside the text is not one of our acts.
  on("dragstart", (event) => { if (!outside(event)) event.preventDefault(); });
  on("drop", (event) => {
    if (outside(event)) return;
    event.preventDefault();
    const at = placeAt(event.clientX, event.clientY);
    const pos = at && toPos(root, at.node, at.offset);
    if (pos) put(core, { anchor: pos, focus: pos }, event.dataTransfer, false);
  });
  return () => off.abort();
}

function placeAt(x: number, y: number): { node: Node; offset: number } | null {
  const page = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null };
  const found = page.caretPositionFromPoint?.(x, y);
  if (found) return { node: found.offsetNode, offset: found.offset };
  const range = page.caretRangeFromPoint?.(x, y);
  return range ? { node: range.startContainer, offset: range.startOffset } : null;
}

function put(core: EditorCore, sel: Sel, data: DataTransfer | null, plain: boolean): void {
  if (!data) return;
  const html = plain ? "" : data.getData("text/html");
  const text = data.getData("text/plain");
  let blocks: Block[] = html ? htmlToBlocks(html) : [];
  if (!blocks.length && text) {
    // One line of plain text goes in as it is, « - » included. The browser may end it with a break.
    const line = text.replace(/[\r\n]+$/, "");
    if (line && !/[\r\n]/.test(line)) { core.commit(insertText(core.blocks, sel, line), { step: true }); return; }
    blocks = textToBlocks(text);
  }
  if (blocks.length) core.commit(insertBlocks(core.blocks, sel, blocks), { step: true });
}

/** Where the browser would act, in our own places. */
function target(root: HTMLElement, event: InputEvent): Sel | null {
  const range = event.getTargetRanges?.()[0];
  if (!range) return null;
  const anchor = toPos(root, range.startContainer, range.startOffset);
  const focus = toPos(root, range.endContainer, range.endOffset);
  return anchor && focus ? { anchor, focus } : null;
}

function beforeInput(root: HTMLElement, core: EditorCore, event: InputEvent): void {
  const { sel, blocks } = core;
  const kind = event.inputType;
  if (!sel || kind === "insertCompositionText" || kind === "insertFromComposition" || kind === "deleteCompositionText") return;
  const plain = isCaret(sel);
  if (kind === "insertText") {
    const text = event.data ?? "";
    if (text === " ") {
      const edit = shortcut(blocks, sel);
      if (edit) { event.preventDefault(); core.commit(edit, { step: true }); return; }
    }
    if (plain && !core.marks && text !== "\n" && core.inText() && isText(blocks[indexOf(blocks, sel.focus.blockId)])) return;
    event.preventDefault();
    if (!plain) core.flush();
    core.type(text);
    return;
  }
  event.preventDefault();
  switch (kind) {
    case "insertReplacementText": {
      const text = event.data ?? event.dataTransfer?.getData("text/plain") ?? "";
      const over = target(root, event) ?? sel;
      if (text) core.commit(insertText(blocks, over, text), { step: true });
      return;
    }
    case "insertParagraph": return core.commit(splitBlock(blocks, sel));
    case "insertLineBreak": return core.commit(insertText(blocks, sel, "\n"));
    case "formatBold": return core.mark("bold");
    case "formatItalic": return core.mark("italic");
    case "formatUnderline": return core.mark("underline");
    default:
      if (kind.startsWith("delete") && kind !== "deleteByCut" && kind !== "deleteByDrag") erase(root, core, sel, event);
  }
}

function erase(root: HTMLElement, core: EditorCore, sel: Sel, event: InputEvent): void {
  const { blocks } = core;
  if (!isCaret(sel)) return core.commit(removeRange(blocks, sel), { step: true });
  const { blockId, offset } = sel.focus;
  const block = blocks[indexOf(blocks, blockId)];
  if (!isText(block)) return;
  const back = !/Forward/.test(event.inputType);
  if (back && offset === 0) return core.commit(mergeBack(blocks, blockId));
  if (!back && offset === lengthOf(block)) return core.commit(mergeForward(blocks, blockId));
  const found = target(root, event);
  // The browser knows letters made of several signs, words and lines; it never goes past the block.
  const other = found ? (back ? found.anchor : found.focus) : null;
  const text = runsText(block.runs);
  const step = back ? [...text.slice(0, offset)].pop()!.length : [...text.slice(offset)][0].length;
  const inside = other && other.blockId === blockId && other.offset !== offset;
  const end = inside ? other.offset : found && found.anchor.blockId !== found.focus.blockId ? (back ? 0 : text.length) : offset + (back ? -step : step);
  core.commit(removeRange(blocks, { anchor: { blockId, offset: end }, focus: { blockId, offset } }));
}

function keyDown(root: HTMLElement, core: EditorCore, event: KeyboardEvent, acts: InputActs): void {
  const { sel, blocks } = core;
  if (!sel) return;
  const run = (act: () => void) => { event.preventDefault(); act(); };
  for (const [keys, mark] of MARK_KEYS) if (matchKeys(event, keys)) return run(() => core.mark(mark));
  for (const [keys, style] of STYLE_KEYS) if (matchKeys(event, keys)) return run(() => core.commit(setStyle(blocks, sel, style), { step: true }));
  // Chrome stops at the edge of a table when the caret stands just after it.
  if (matchKeys(event, "Mod+A")) return run(() => selectAll(root, blocks));
  if (matchKeys(event, "Mod+Shift+V")) { core.plainPaste = true; return; }
  if (matchKeys(event, "Alt+F10")) return run(acts.toBar);
  if (matchKeys(event, "Tab Shift+Tab")) {
    const edit = indent(blocks, sel, event.shiftKey ? -1 : 1);
    // Nothing to move: Tab goes on to the next control, so the keyboard is never shut in.
    if (edit) run(() => core.commit(edit, { step: true }));
    return;
  }
  if (matchKeys(event, "Alt+Shift+ArrowUp Alt+Shift+ArrowDown")) {
    const by = event.key === "ArrowUp" ? -1 : 1;
    return run(() => core.commit({ blocks: moveBlock(blocks, sel.focus.blockId, by), sel: caret(sel.focus.blockId, sel.focus.offset) }, { step: true }));
  }
  if ((event.key === "ArrowUp" || event.key === "ArrowDown") && !event.shiftKey && !event.metaKey && !event.altKey && !event.ctrlKey) {
    const by = event.key === "ArrowUp" ? -1 : 1;
    const next = blocks[indexOf(blocks, sel.focus.blockId) + by];
    if (next && !isText(next) && onEdge(root, sel.focus.blockId, by) && enter(root, next.id, by)) event.preventDefault();
  }
}

/** From the first letter to the last; from the edge of the page where a table or an image stands there. */
function selectAll(root: HTMLElement, blocks: Block[]): void {
  const last = blocks[blocks.length - 1];
  const from = toPoint(root, { blockId: blocks[0].id, offset: 0 }) ?? { node: root, offset: 0 };
  const to = toPoint(root, { blockId: last.id, offset: lengthOf(last) }) ?? { node: root, offset: root.childNodes.length };
  document.getSelection()?.setBaseAndExtent(from.node, from.offset, to.node, to.offset);
}

/** Is the caret on the last line of its block, or on the first? */
function onEdge(root: HTMLElement, blockId: string, by: 1 | -1): boolean {
  const el = textEl(root, blockId);
  const found = document.getSelection();
  if (!el || !found?.rangeCount) return false;
  const box = el.getBoundingClientRect();
  const line = found.getRangeAt(0).getClientRects?.()[0];
  if (!line || !line.height) return true;
  return by > 0 ? box.bottom - line.bottom < line.height * 0.8 : line.top - box.top < line.height * 0.8;
}

/** Into a table or onto an image, which are islands in the text. */
export function enter(root: HTMLElement, blockId: string, by: 1 | -1): boolean {
  const stops = root.querySelectorAll<HTMLElement>(`[data-bid=${quoted(blockId)}] :is([data-cell],[data-stop])`);
  const stop = by > 0 ? stops[0] : stops[stops.length - 1];
  stop?.focus();
  return !!stop;
}
