import { runsText, type Block, type DocOp } from "@cocoon/shared";
import type { Step } from "../../../client/types.js";
import { boxEl, cellOf, readRuns, syncRuns, textEl, toPoint, toPos } from "./dom.js";
import {
  caret, covered, emptyParagraph, hasMark, indexOf, insertText, isCaret, isText, MARKS, marksAt, ordered, replaceBlock, selectedText,
  setMark, styleOf, withRuns, type Align, type Edit, type Mark, type Sel, type StyleId,
} from "./model.js";
import { diffBlocks, keepObjects, mapSel, rebase } from "./sync.js";

export interface CellPlace { blockId: string; row: number; col: number }

/** What the tools show: they follow the caret. */
export interface Tools {
  style: StyleId | null;
  align: Align | null;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  /** Not one letter: a caret. */
  collapsed: boolean;
  words: string;
  blockIds: string[];
  inCell: boolean;
}

const NO_TOOLS: Tools = { style: null, align: null, bold: false, italic: false, underline: false, collapsed: true, words: "", blockIds: [], inCell: false };
const PAUSE_MS = 400;
/** Someone who never stops writing is saved all the same, and « undo » has steps of a human size. */
const LONGEST_MS = 2000;

/**
 * The text being written, on this side of the store. Letters live here at once; what changed since
 * `base` (the last text seen or sent) leaves as operations. A new revision comes in by `adopt`.
 */
export class EditorCore {
  blocks: Block[];
  sel: Sel | null = null;
  /** The marks chosen with nothing selected: the next letters take them. */
  marks: Partial<Record<Mark, boolean>> | null = null;
  composing = false;
  /** One speaks: the words leave as they come, and « undo » takes back all that carries this id. */
  spoken: string | null = null;
  /** The next paste takes the words alone. */
  plainPaste = false;
  /** Asked by an act of the editor: the page puts the caret back once the blocks are drawn. */
  wantSel = false;
  root: HTMLElement | null = null;
  onOps: (ops: DocOp[], step: Step) => void = () => undefined;
  /** Draws at once, so that the caret can be put in what was just made. */
  drawNow: (act: () => void) => void = (act) => act();

  private base: Block[];
  private dirty = false;
  private waiting: Block[] | null = null;
  private timer = 0;
  private since = 0;
  private tools: Tools = NO_TOOLS;
  private readonly listeners = new Set<() => void>();
  private readonly toolListeners = new Set<() => void>();

  constructor(blocks: Block[]) {
    this.base = blocks;
    this.blocks = blocks.length ? blocks : [emptyParagraph()];
  }

  subscribe = (act: () => void) => { this.listeners.add(act); return () => void this.listeners.delete(act); };
  getBlocks = () => this.blocks;
  subscribeTools = (act: () => void) => { this.toolListeners.add(act); return () => void this.toolListeners.delete(act); };
  getTools = () => this.tools;

  /* ───────── Coming in, going out ───────── */

  /** Another revision: from undo, from an accepted proposal, from another screen, or our own echo. */
  adopt(remote: Block[]): void {
    if (this.composing) { this.waiting = remote; return; }
    this.waiting = null;
    const prev = this.blocks;
    const merged = this.dirty ? rebase(this.base, prev, remote) : remote;
    this.base = remote;
    const blank = prev.length === 1 && isText(prev[0]) && !prev[0].runs.length;
    const next = keepObjects(prev, merged.length ? merged : blank ? prev : [emptyParagraph()]);
    if (next === prev) return;
    this.sel = mapSel(prev, next, this.sel);
    this.blocks = next;
    this.wantSel = this.focused() && !cellOf(document.activeElement);
    this.emit();
  }

  flush = (step = false): void => {
    window.clearTimeout(this.timer);
    this.timer = 0;
    this.since = 0;
    if (!this.dirty || this.composing) return;
    const ops = diffBlocks(this.base, this.blocks);
    this.dirty = false;
    this.base = this.blocks;
    if (ops.length) this.onOps(ops, step || (this.spoken ?? false));
  };

  private touch(): void {
    this.dirty = true;
    const now = Date.now();
    this.since ||= now;
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.flush(), Math.max(0, Math.min(PAUSE_MS, this.since + LONGEST_MS - now)));
  }

  /* ───────── Changes made here ───────── */

  /** `step`: what was typed before is sent first, so that « undo » takes back this act alone. */
  commit(edit: Edit | null, options: { step?: boolean; quiet?: boolean } = {}): void {
    if (!edit) return;
    if (options.step) this.flush();
    const changed = edit.blocks !== this.blocks;
    this.sel = edit.sel ?? this.sel;
    if (changed) {
      this.blocks = edit.blocks;
      this.touch();
    }
    this.wantSel = !options.quiet;
    this.drawNow(() => this.emit());
    if (this.wantSel) this.restoreSel();
    this.readTools();
    if (options.step) this.flush(true);
  }

  setBlock(block: Block, options?: { step?: boolean }): void {
    this.commit({ blocks: replaceBlock(this.blocks, block), sel: null }, { ...options, quiet: true });
  }

  /**
   * Letters the browser wrote itself: the page is read back, and drawn again only if its form is not ours, or if
   * the line was or becomes empty. The rest is drawn with the pause: at each letter, a long text would pay for all its lines.
   */
  readBack(blockId: string): void {
    if (!this.root) return;
    const el = textEl(this.root, blockId);
    const block = this.blocks[indexOf(this.blocks, blockId)];
    if (!el || !isText(block)) return;
    const pos = this.domSel()?.focus ?? null;
    const runs = readRuns(el);
    const next = withRuns(block, runs);
    if (JSON.stringify(next.runs) !== JSON.stringify(block.runs)) {
      this.blocks = replaceBlock(this.blocks, next);
      this.touch();
    }
    if (pos) this.sel = { anchor: pos, focus: pos };
    const formed = syncRuns(el, next.runs);
    if (formed) this.restoreSel();
    if (formed || !block.runs.length || !next.runs.length) this.drawNow(() => this.emit());
    this.readTools();
  }

  mark(mark: Mark): void {
    if (!this.sel) return;
    if (isCaret(this.sel)) {
      this.marks = { ...this.marksHere(), [mark]: !this.marksHere()[mark] };
      this.readTools();
      return;
    }
    this.commit(setMark(this.blocks, this.sel, mark, !hasMark(this.blocks, this.sel, mark)), { step: true, quiet: !this.focused() });
  }

  marksHere(): Partial<Record<Mark, boolean>> {
    if (this.marks) return this.marks;
    const block = this.sel && this.blocks[indexOf(this.blocks, this.sel.focus.blockId)];
    return isText(block ?? undefined) && this.sel ? marksAt((block as { runs: Parameters<typeof marksAt>[0] }).runs, this.sel.focus.offset) : {};
  }

  type(text: string): void {
    if (!this.sel) return;
    const marks = this.marks ?? undefined;
    this.commit(insertText(this.blocks, this.sel, text, marks));
  }

  /* ───────── An input method: Japanese, « ^ » then « e » ───────── */

  startComposing(): void {
    this.composing = true;
  }

  /** `elsewhere`: it was in a cell, which reads its own words. */
  endComposing(elsewhere = false): void {
    if (elsewhere) {
      this.composing = false;
      if (this.waiting) this.adopt(this.waiting);
      return;
    }
    const marks = this.marks;
    const start = this.sel;
    this.composing = false;
    const now = this.domSel();
    if (now) {
      const block = this.blocks[indexOf(this.blocks, now.focus.blockId)];
      const before = isText(block) ? runsText(block.runs).length : 0;
      this.readBack(now.focus.blockId);
      const written = this.blocks[indexOf(this.blocks, now.focus.blockId)];
      const added = isText(written) ? runsText(written.runs).length - before : 0;
      if (marks && start && added > 0) {
        const range = { anchor: { ...now.focus, offset: now.focus.offset - added }, focus: now.focus };
        let blocks = this.blocks;
        for (const m of MARKS) blocks = setMark(blocks, range, m, !!marks[m]).blocks;
        this.commit({ blocks, sel: { anchor: now.focus, focus: now.focus } });
      }
    }
    if (this.waiting) this.adopt(this.waiting);
  }

  /* ───────── Selection ───────── */

  focused(): boolean {
    return !!this.root && this.root.contains(document.activeElement);
  }

  domSel(): Sel | null {
    const found = document.getSelection();
    if (!this.root || !found?.anchorNode || !found.focusNode) return null;
    const anchor = toPos(this.root, found.anchorNode, found.anchorOffset);
    const focus = toPos(this.root, found.focusNode, found.focusOffset);
    return anchor && focus ? { anchor, focus } : null;
  }

  /**
   * Both ends stand in the words themselves. When a line changes its form its element is another one, and the
   * browser leaves the caret beside it: a letter written there by Safari or Firefox would be in no line.
   */
  inText(): boolean {
    const found = document.getSelection();
    return [found?.anchorNode, found?.focusNode].every((node) => {
      const words = (node instanceof Element ? node : node?.parentElement)?.closest("[data-text]");
      return !!words && !!this.root?.contains(words);
    });
  }

  restoreSel(): void {
    this.wantSel = false;
    if (!this.root || !this.sel) return;
    const now = this.domSel();
    if (now && this.inText() && this.focused() && JSON.stringify(now) === JSON.stringify(this.sel) && !cellOf(document.activeElement)) return;
    const a = toPoint(this.root, this.sel.anchor);
    const f = toPoint(this.root, this.sel.focus);
    if (!a || !f) return;
    this.root.focus({ preventScroll: true });
    document.getSelection()?.setBaseAndExtent(a.node, a.offset, f.node, f.offset);
    const box = boxEl(this.root, this.sel.focus.blockId);
    box?.scrollIntoView?.({ block: "nearest" });
  }

  /** What was selected last, on the page as it is now. */
  range(): Range | null {
    const ends = this.sel && this.root && ordered(this.blocks, this.sel);
    const from = ends && toPoint(this.root!, ends.from);
    const to = ends && toPoint(this.root!, ends.to);
    if (!from || !to) return null;
    const range = document.createRange();
    range.setStart(from.node, from.offset);
    range.setEnd(to.node, to.offset);
    return range;
  }

  /** The person moved the caret. */
  follow(): void {
    if (this.composing || !this.root) return;
    const found = document.getSelection();
    if (!found?.anchorNode || !this.root.contains(found.anchorNode)) return;
    const next = this.domSel();
    if (!next) return;
    if (!this.sel || JSON.stringify(next) !== JSON.stringify(this.sel)) this.marks = null;
    this.sel = next;
    this.readTools();
  }

  selectBlock(blockId: string): void {
    this.sel = caret(blockId, 0);
    this.readTools();
  }

  readTools(): void {
    const { sel, blocks } = this;
    const parts = sel ? covered(blocks, sel) : [];
    let next = NO_TOOLS;
    if (sel && parts.length) {
      const found = document.getSelection();
      const cell = this.root && found?.anchorNode && this.root.contains(found.anchorNode) ? cellOf(found.anchorNode) : null;
      const styles = new Set(parts.map((p) => styleOf(blocks[p.index])));
      const aligns = new Set(parts.map((p) => { const b = blocks[p.index]; return b.type === "paragraph" ? (b.align ?? "left") : null; }));
      const collapsed = cell ? !!found?.isCollapsed : isCaret(sel);
      const here = this.marksHere();
      const on = (m: Mark) => !cell && (isCaret(sel) ? !!here[m] : hasMark(blocks, sel, m));
      next = {
        style: styles.size === 1 ? [...styles][0] : null,
        align: aligns.size === 1 ? [...aligns][0] : null,
        bold: on("bold"), italic: on("italic"), underline: on("underline"),
        collapsed,
        words: collapsed ? "" : cell ? found!.toString() : selectedText(blocks, sel),
        blockIds: parts.map((p) => blocks[p.index].id),
        inCell: !!cell,
      };
    }
    if (JSON.stringify(next) === JSON.stringify(this.tools)) return;
    this.tools = next;
    this.toolListeners.forEach((act) => act());
  }

  private emit(): void {
    this.listeners.forEach((act) => act());
  }
}
