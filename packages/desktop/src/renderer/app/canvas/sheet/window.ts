/** Which columns and rows are drawn. Rows have one height, columns their own width. */
export const COL_WIDTH = 104;
export const MIN_WIDTH = 40;
/** Room for what stands there now and what is proposed, side by side. */
export const PROPOSED_WIDTH = 168;
export const HEAD_WIDTH = 52;

export function offsets(count: number, width: (col: number) => number): number[] {
  const out = new Array<number>(count + 1);
  out[0] = 0;
  for (let i = 0; i < count; i++) out[i + 1] = out[i] + width(i);
  return out;
}

/** The column under `x`, by halving. */
export function indexAt(edges: number[], x: number): number {
  let low = 0, high = edges.length - 2;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (edges[mid] <= x) low = mid;
    else high = mid - 1;
  }
  return Math.max(0, low);
}

export interface Shown { rowFrom: number; rowTo: number; colFrom: number; colTo: number }

/** Rows are taken by tens, so that a small scroll changes nothing. */
export function shown(view: { top: number; left: number; width: number; height: number }, rowHeight: number, rows: number, edges: number[]): Shown {
  const cols = edges.length - 1;
  return {
    rowFrom: Math.max(0, Math.floor(view.top / rowHeight / 10) * 10 - 10),
    rowTo: Math.min(rows, Math.ceil((view.top + view.height) / rowHeight / 10) * 10 + 10),
    colFrom: Math.max(0, indexAt(edges, view.left) - 2),
    colTo: Math.min(cols, indexAt(edges, view.left + view.width) + 3),
  };
}

/** The least scroll that shows `from`–`to` between `head` and the far edge. */
export function reach(scroll: number, size: number, head: number, from: number, to: number): number {
  if (from < scroll) return from;
  if (to > scroll + size - head) return Math.max(0, Math.min(from, to - size + head));
  return scroll;
}
