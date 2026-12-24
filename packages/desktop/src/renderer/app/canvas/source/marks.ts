import type { PageWords } from "./pdf.js";

/** A part of a page, in hundredths of it: it follows the zoom by itself. */
export interface Box { left: number; top: number; width: number; height: number }

/** Which pieces of the text layer hold these words, and from which letter to which. */
export function piecesOf(words: PageWords, start: number, end: number): Array<{ piece: number; from: number; to: number }> {
  const out: Array<{ piece: number; from: number; to: number }> = [];
  for (let piece = 0; piece < words.starts.length; piece += 1) {
    const begins = words.starts[piece];
    const ends = words.starts[piece + 1] ?? words.text.length;
    if (ends <= start) continue;
    if (begins >= end) break;
    out.push({ piece, from: Math.max(0, start - begins), to: Math.min(ends, end) - begins });
  }
  return out;
}

/** Where they stand on the sheet. */
export function boxesOf(sheet: HTMLElement, divs: HTMLElement[], words: PageWords, start: number, end: number): Box[] {
  const frame = sheet.getBoundingClientRect();
  if (!frame.width || !frame.height) return [];
  const boxes: Box[] = [];
  for (const { piece, from, to } of piecesOf(words, start, end)) {
    const letters = divs[piece]?.firstChild;
    if (!(letters instanceof Text) || !letters.isConnected) continue;
    const range = document.createRange();
    range.setStart(letters, Math.min(from, letters.length));
    range.setEnd(letters, Math.min(to, letters.length));
    for (const rect of range.getClientRects()) {
      if (!rect.width) continue;
      boxes.push({
        left: ((rect.left - frame.left) / frame.width) * 100,
        top: ((rect.top - frame.top) / frame.height) * 100,
        width: (rect.width / frame.width) * 100,
        height: (rect.height / frame.height) * 100,
      });
    }
  }
  return boxes;
}
