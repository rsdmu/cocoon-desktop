/** Where each sheet of paper stands in the column. Plain numbers, so that 300 pages cost nothing. */

export interface PageSize {
  /** In points of the file (1/72 in). */
  width: number;
  height: number;
}

export interface Column {
  tops: number[];
  heights: number[];
  widths: number[];
  height: number;
  width: number;
}

/** A page of 100 % is as large as on paper. */
export const POINT = 96 / 72;

export function column(sizes: PageSize[], scale: number, gap: number, before: number, after: number): Column {
  const tops: number[] = [];
  const heights: number[] = [];
  const widths: number[] = [];
  let y = before;
  let width = 0;
  for (const size of sizes) {
    tops.push(y);
    heights.push(Math.round(size.height * scale));
    widths.push(Math.round(size.width * scale));
    width = Math.max(width, widths[widths.length - 1]);
    y += heights[heights.length - 1] + gap;
  }
  return { tops, heights, widths, width, height: y - gap + after };
}

/** The sheet that stands at this height (index), by halves. */
export function pageAt(tops: number[], y: number): number {
  let low = 0;
  let high = tops.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (tops[middle] <= y) low = middle;
    else high = middle - 1;
  }
  return Math.max(0, low);
}

/** The sheets to keep drawn: those in the window and one window's height on each side. */
export function near(col: Column, top: number, height: number, margin = height): [number, number] {
  if (col.tops.length === 0) return [0, -1];
  return [pageAt(col.tops, top - margin), pageAt(col.tops, top + height + margin)];
}

/** The dots of a canvas are bounded: a plan in A0 at 400 % would take a gigabyte. */
export function sharpness(width: number, height: number, ratio: number, most = 12_000_000): number {
  return Math.min(ratio, Math.sqrt(most / Math.max(1, width * height)), 8192 / Math.max(width, height, 1));
}

/** The sheet of which one sees the most; the first of two equals. */
export function mostSeen(col: Column, top: number, height: number): number {
  let best = 0;
  let most = 0;
  for (let i = pageAt(col.tops, top); i < col.tops.length && col.tops[i] < top + height; i += 1) {
    const seen = Math.min(col.tops[i] + col.heights[i], top + height) - Math.max(col.tops[i], top);
    if (seen > most + 1) {
      most = seen;
      best = i;
    }
  }
  return most > 0 ? best : pageAt(col.tops, top);
}
