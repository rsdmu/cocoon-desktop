import type { Hit } from "./spots.js";

/**
 * The words found are marked by the browser over the page as it stands: nothing is put in the
 * document, so the caret, the undo and the input methods never see them. A browser without this
 * still goes to each place, where the editor lights it.
 */
const FOUND = "cv-found";
const NOW = "cv-found-now";
const can = (): boolean => typeof CSS !== "undefined" && "highlights" in CSS && typeof Highlight === "function";

/** Every place of words on the page, by the key of its spot. */
function* placesIn(root: HTMLElement): Generator<[string, HTMLElement]> {
  for (const box of root.querySelectorAll<HTMLElement>("[data-bid]")) {
    const id = box.dataset.bid!;
    const text = box.querySelector<HTMLElement>("[data-text]");
    if (text) yield [id, text];
    for (const cell of box.querySelectorAll<HTMLElement>("[data-cell]")) yield [`${id}/${cell.dataset.cell}`, cell];
    const caption = box.querySelector<HTMLElement>("figcaption");
    if (caption) yield [`${id}/caption`, caption];
  }
  for (const slide of root.querySelectorAll<HTMLElement>("[data-slide]")) {
    for (const part of slide.querySelectorAll<HTMLElement>("[data-part]")) yield [`${slide.dataset.slide}/${part.dataset.part}`, part];
  }
  for (const grid of root.querySelectorAll<HTMLElement>("[data-sheet]")) {
    for (const cell of grid.querySelectorAll<HTMLElement>("[data-a1]")) yield [`${grid.dataset.sheet}/${cell.dataset.a1}`, cell];
  }
}

function rangeIn(el: HTMLElement, start: number, end: number): StaticRange | null {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let from: { node: Node; offset: number } | null = null;
  let past = 0;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const { length } = node.nodeValue ?? "";
    if (!from && start < past + length) from = { node, offset: start - past };
    if (from && end <= past + length) return new StaticRange({ startContainer: from.node, startOffset: from.offset, endContainer: node, endOffset: end - past });
    past += length;
  }
  return null;
}

/** Marks what is drawn. While someone writes in a paragraph its marks wait: its words are not the ones that were searched. */
export function mark(root: HTMLElement, bySpot: ReadonlyMap<string, readonly Hit[]>, now: Hit | null): void {
  if (!can()) return;
  const found = new Highlight();
  const one = new Highlight();
  one.priority = 1;
  for (const [key, el] of placesIn(root)) {
    const hits = bySpot.get(key);
    if (!hits || el.textContent !== hits[0].spot.text) continue;
    for (const hit of hits) {
      const range = rangeIn(el, hit.start, hit.end);
      if (range) (hit === now ? one : found).add(range);
    }
  }
  CSS.highlights.set(FOUND, found);
  CSS.highlights.set(NOW, one);
}

export function unmark(): void {
  if (!can()) return;
  CSS.highlights.delete(FOUND);
  CSS.highlights.delete(NOW);
}

/** The search is closed: the words found are selected where they stand, ready to be written over. */
export function enter(root: HTMLElement, hit: Hit): boolean {
  const PAGE = "[contenteditable]:not([contenteditable='false'])";
  // A slide stands twice on the page: small, where nothing is written, and in its place.
  const el = [...placesIn(root)].find(([key, place]) => key === hit.spot.key && place.closest(PAGE))?.[1];
  const page = el?.closest<HTMLElement>(PAGE);
  const range = el && el.textContent === hit.spot.text ? rangeIn(el, hit.start, hit.end) : null;
  if (!page || !range) return false;
  page.focus({ preventScroll: true });
  document.getSelection()?.setBaseAndExtent(range.startContainer, range.startOffset, range.endContainer, range.endOffset);
  return true;
}
