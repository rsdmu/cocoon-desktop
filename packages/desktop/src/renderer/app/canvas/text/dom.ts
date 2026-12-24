import { runsText, type TextRun } from "@cocoon/shared";
import { tidy, type Mark, type Pos } from "./model.js";

/**
 * Between the values and the page. Words are drawn in one form only (`<u><em><strong>`), as text
 * nodes, never from HTML. The browser writes the plain letters itself, so that its spelling marks
 * and its input methods live; what it wrote is then read back here.
 */
const TAGS: Array<[Mark, string]> = [["underline", "u"], ["italic", "em"], ["bold", "strong"]];

export function drawRuns(runs: TextRun[]): Node[] {
  const nodes: Node[] = tidy(runs).map((run) => {
    let node: Node = document.createTextNode(run.text);
    for (const [mark, tag] of [...TAGS].reverse()) {
      if (!run[mark]) continue;
      const box = document.createElement(tag);
      box.append(node);
      node = box;
    }
    return node;
  });
  // An empty line, or one that ends with a break, needs something to stand on.
  const text = runsText(runs);
  if (!text || text.endsWith("\n")) nodes.push(document.createElement("br"));
  return nodes;
}

/** Draws only when the page says something else: the caret and the spelling marks stay. */
export function syncRuns(el: HTMLElement, runs: TextRun[]): boolean {
  const nodes = drawRuns(runs);
  const now = el.childNodes;
  if (now.length === nodes.length && nodes.every((node, i) => node.isEqualNode(now[i]))) return false;
  el.replaceChildren(...nodes);
  return true;
}

export function readRuns(el: HTMLElement): TextRun[] {
  const out: TextRun[] = [];
  const walk = (node: Node, marks: Partial<Record<Mark, boolean>>) => {
    if (node.nodeType === Node.TEXT_NODE) {
      out.push({ text: (node.nodeValue ?? "").replace(/\u200b/g, ""), ...marks });
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    if (node.tagName === "BR") {
      const before = runsText(out);
      const last = !node.nextSibling && node.parentNode === el;
      if (!last || (before && !before.endsWith("\n") && node.previousSibling?.nodeName === "BR")) out.push({ text: "\n", ...marks });
      return;
    }
    const own = { ...marks, ...marksOf(node) };
    node.childNodes.forEach((child) => walk(child, own));
  };
  el.childNodes.forEach((child) => walk(child, {}));
  return tidy(out);
}

export function marksOf(node: HTMLElement): Partial<Record<Mark, boolean>> {
  const marks: Partial<Record<Mark, boolean>> = {};
  const { fontWeight, fontStyle, textDecoration, textDecorationLine } = node.style;
  const tag = node.tagName;
  if (fontWeight) marks.bold = fontWeight === "bold" || Number(fontWeight) >= 600;
  else if (tag === "B" || tag === "STRONG") marks.bold = true;
  if (fontStyle) marks.italic = fontStyle === "italic";
  else if (tag === "I" || tag === "EM") marks.italic = true;
  if (`${textDecoration} ${textDecorationLine}`.includes("underline")) marks.underline = true;
  else if (tag === "U") marks.underline = true;
  return marks;
}

export const textEl = (root: HTMLElement, blockId: string): HTMLElement | null =>
  boxEl(root, blockId)?.querySelector<HTMLElement>("[data-text]") ?? null;

/** An id in a selector. */
export const quoted = (id: string): string => `"${id.replace(/["\\]/g, "\\$&")}"`;

export const boxEl = (root: HTMLElement, blockId: string): HTMLElement | null =>
  root.querySelector<HTMLElement>(`[data-bid=${quoted(blockId)}]`);

const elementOf = (node: Node | null): Element | null => (node instanceof Element ? node : (node?.parentElement ?? null));
export const cellOf = (node: Node | null): HTMLElement | null => elementOf(node)?.closest<HTMLElement>("[data-cell]") ?? null;

export function toPoint(root: HTMLElement, pos: Pos): { node: Node; offset: number } | null {
  const el = textEl(root, pos.blockId);
  if (!el) return null;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let left = pos.offset;
  let last: Text | null = null;
  while (walker.nextNode()) {
    last = walker.currentNode as Text;
    if (left <= last.length) return { node: last, offset: left };
    left -= last.length;
  }
  return last ? { node: last, offset: last.length } : { node: el, offset: 0 };
}

export function toPos(root: HTMLElement, node: Node, offset: number): Pos | null {
  if (!root.contains(node)) return null;
  if (node === root) {
    const child = root.children[Math.min(offset, root.children.length - 1)];
    const pos = child ? edge(child, offset >= root.children.length) : null;
    return pos ?? null;
  }
  const el = elementOf(node)!;
  const box = el.closest<HTMLElement>("[data-bid]");
  if (!box) {
    let near: Element | null = el;
    while (near && near.parentElement !== root) near = near.parentElement;
    return near ? edge(near, true) : null;
  }
  const text = box.querySelector<HTMLElement>("[data-text]");
  if (!text) return { blockId: box.dataset.bid!, offset: 0 };
  if (!text.contains(node)) return edge(box, !!(text.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING));
  const range = document.createRange();
  range.setStart(text, 0);
  range.setEnd(node, offset);
  return { blockId: box.dataset.bid!, offset: range.toString().length };
}

/** The start or the end of the nearest block of words, from a child of the root. */
function edge(child: Element, end: boolean): Pos | null {
  let at: Element | null = child;
  while (at && !(at instanceof HTMLElement && at.dataset.bid)) at = at.previousElementSibling;
  if (!(at instanceof HTMLElement)) return null;
  const text = at.querySelector("[data-text]")?.textContent ?? "";
  return { blockId: at.dataset.bid!, offset: end || at !== child ? text.length : 0 };
}
