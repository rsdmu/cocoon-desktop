/** Search in the words of a page, whatever the accents, the capitals, the ligatures and the line breaks. */

export interface Fold {
  text: string;
  /** For each letter of `text`, where it stands in the words as written; one more for the end. */
  at: number[];
}

export interface Hit {
  page: number;
  /** In the words of the page, as written. */
  start: number;
  end: number;
}

const MARKS = /\p{M}/gu;
const QUOTES: Record<string, string> = { "’": "'", "‘": "'", "“": '"', "”": '"', "«": '"', "»": '"', "–": "-", "—": "-", "‑": "-", "−": "-" };

/** Each letter once: a work of 300 pages has a million of them, and about a hundred that differ. */
const plains = new Map<string, string>();
function plainOf(letter: string): string {
  let plain = plains.get(letter);
  if (plain === undefined) plains.set(letter, (plain = /\s/.test(letter) ? " " : (QUOTES[letter] ?? letter).normalize("NFKD").replace(MARKS, "").toLowerCase()));
  return plain;
}

/** `tight` drops every space: two readers of the same PDF never cut the words alike. */
export function fold(written: string, tight = false): Fold {
  const at: number[] = [];
  let text = "";
  let gap = true;
  for (let i = 0; i < written.length; i += 1) {
    const letter = written[i];
    if (letter === "\u00ad") continue;
    const plain = plainOf(letter);
    if (plain === " ") {
      if (!gap && !tight) {
        text += " ";
        at.push(i);
      }
      gap = true;
      continue;
    }
    for (const one of plain) {
      text += one;
      for (let unit = 0; unit < one.length; unit += 1) at.push(i);
    }
    if (plain) gap = false;
  }
  at.push(written.length);
  return { text, at };
}

export function findIn(page: number, words: Fold, query: string, most = 1000, tight = false): Hit[] {
  const wanted = fold(query, tight).text.trim();
  const hits: Hit[] = [];
  if (!wanted) return hits;
  let from = words.text.indexOf(wanted);
  while (from !== -1 && hits.length < most) {
    const last = from + wanted.length - 1;
    hits.push({ page, start: words.at[from], end: words.at[last] + 1 });
    from = words.text.indexOf(wanted, last + 1);
  }
  return hits;
}

/**
 * The place of a quoted excerpt. Whole first, then its longest line or sentence, then its
 * opening words: an excerpt can be cut, or joined by « … ».
 */
export function findExcerpt(page: number, written: string, excerpt: string): Hit | null {
  const words = fold(written, true);
  const parts = excerpt.split(/…|\.{3}|\n|(?<=[.!?])\s/).map((part) => part.trim()).filter((part) => part.length >= 12);
  parts.sort((a, b) => b.length - a.length);
  const opening = excerpt.trim().split(/\s+/).slice(0, 6).join(" ");
  for (const part of [excerpt, ...parts, ...(opening.length >= 12 ? [opening] : [])]) {
    const [hit] = findIn(page, words, part, 1, true);
    if (hit) return hit;
  }
  return null;
}

/** « page 3, line 12 », « p. 3 » → 3. */
export function pageOf(location: string): number | null {
  const found = /\bp(?:age|\.)?\s*(\d{1,5})\b/i.exec(location);
  return found ? Number(found[1]) : null;
}

/** The hit after (or before) this one, round the end. */
export function step(count: number, current: number, by: 1 | -1): number {
  if (count === 0) return -1;
  return (current + by + count) % count;
}
