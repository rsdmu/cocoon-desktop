export interface DiffPart {
  kind: "same" | "added" | "removed";
  text: string;
}

const TOKENS = /\s+|[\p{L}\p{N}_]+(?:['’.,-][\p{L}\p{N}_]+)*|[^\s\p{L}\p{N}_]/gu;
/** Past this many differences an exact answer costs too much and reads badly: anchors are used instead. */
const MAX_STEPS = 600;

/**
 * Word by word. `same` + `added` is always exactly `after`, `same` + `removed` exactly `before`;
 * inside a change, what goes comes first.
 */
export function diffWords(before: string, after: string): DiffPart[] {
  if (before === after) return before ? [{ kind: "same", text: before }] : [];
  const out: DiffPart[] = [];
  compare(before.match(TOKENS) ?? [], after.match(TOKENS) ?? [], out);
  return tidy(out);
}

function compare(a: string[], b: string[], out: DiffPart[]): void {
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;
  push(out, "same", a.slice(0, head));
  const x = a.slice(head, a.length - tail);
  const y = b.slice(head, b.length - tail);
  if (!x.length || !y.length) {
    push(out, "removed", x);
    push(out, "added", y);
  } else if (!shortest(x, y, out)) byAnchors(x, y, out);
  push(out, "same", a.slice(a.length - tail));
}

function push(out: DiffPart[], kind: DiffPart["kind"], words: string[]): void {
  if (words.length) out.push({ kind, text: words.join("") });
}

/** Myers. False when the two texts are too far apart. */
function shortest(a: string[], b: string[], out: DiffPart[]): boolean {
  const limit = Math.min(MAX_STEPS, a.length + b.length);
  const reach = new Int32Array(2 * limit + 3);
  const mid = limit + 1;
  const trace: Int32Array[] = [];
  for (let d = 0; d <= limit; d += 1) {
    trace.push(reach.slice(mid - d - 1, mid + d + 2));
    for (let k = -d; k <= d; k += 2) {
      const down = k === -d || (k !== d && reach[mid + k - 1]! < reach[mid + k + 1]!);
      let x = down ? reach[mid + k + 1]! : reach[mid + k - 1]! + 1;
      while (x < a.length && x - k < b.length && a[x] === b[x - k]) x += 1;
      reach[mid + k] = x;
      if (x >= a.length && x - k >= b.length) {
        backtrack(a, b, trace, out);
        return true;
      }
    }
  }
  return false;
}

function backtrack(a: string[], b: string[], trace: Int32Array[], out: DiffPart[]): void {
  const parts: DiffPart[] = [];
  let x = a.length;
  let y = b.length;
  for (let d = trace.length - 1; d >= 0; d -= 1) {
    const row = trace[d]!;
    const at = (k: number) => row[k + d + 1]!;
    const k = x - y;
    const down = k === -d || (k !== d && at(k - 1) < at(k + 1));
    const fromK = down ? k + 1 : k - 1;
    const fromX = d === 0 ? 0 : at(fromK);
    const fromY = d === 0 ? 0 : fromX - fromK;
    while (x > fromX && y > fromY) {
      parts.push({ kind: "same", text: a[--x]! });
      y -= 1;
    }
    if (d === 0) break;
    parts.push(down ? { kind: "added", text: b[--y]! } : { kind: "removed", text: a[--x]! });
  }
  for (let i = parts.length - 1; i >= 0; i -= 1) out.push(parts[i]!);
}

/** Splits on the words found once on each side, in the longest order they share. */
function byAnchors(a: string[], b: string[], out: DiffPart[]): void {
  const once = (words: string[]) => {
    const seen = new Map<string, number>();
    words.forEach((w, i) => seen.set(w, seen.has(w) ? -1 : i));
    return seen;
  };
  const inB = once(b);
  const pairs: Array<[number, number]> = [];
  for (const [word, i] of once(a)) {
    const j = inB.get(word);
    if (i >= 0 && j !== undefined && j >= 0) pairs.push([i, j]);
  }
  pairs.sort((p, q) => p[0] - q[0]);
  const chain = longestRising(pairs);
  if (chain.length === 0) {
    push(out, "removed", a);
    push(out, "added", b);
    return;
  }
  let x = 0;
  let y = 0;
  for (const [i, j] of chain) {
    compare(a.slice(x, i), b.slice(y, j), out);
    push(out, "same", [a[i]!]);
    x = i + 1;
    y = j + 1;
  }
  compare(a.slice(x), b.slice(y), out);
}

function longestRising(pairs: Array<[number, number]>): Array<[number, number]> {
  const ends: number[] = [];
  const previous = new Int32Array(pairs.length);
  pairs.forEach(([, j], i) => {
    let low = 0;
    let high = ends.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (pairs[ends[mid]!]![1] < j) low = mid + 1;
      else high = mid;
    }
    previous[i] = low > 0 ? ends[low - 1]! : -1;
    ends[low] = i;
  });
  const chain: Array<[number, number]> = [];
  for (let i = ends.length ? ends[ends.length - 1]! : -1; i >= 0; i = previous[i]!) chain.push(pairs[i]!);
  return chain.reverse();
}

/** Joins neighbours, and takes a lone space between two changes into them, so that a phrase reads as one change. */
function tidy(parts: DiffPart[]): DiffPart[] {
  const out: DiffPart[] = [];
  let removed = "";
  let added = "";
  let same = "";
  const flushChange = () => {
    if (removed) out.push({ kind: "removed", text: removed });
    if (added) out.push({ kind: "added", text: added });
    removed = "";
    added = "";
  };
  for (const part of parts) {
    if (part.kind === "same") {
      same += part.text;
      continue;
    }
    if (same) {
      const last = out[out.length - 1];
      if ((removed || added) && same.trim() === "") {
        removed += same;
        added += same;
      } else {
        flushChange();
        if (last?.kind === "same" && out[out.length - 1] === last) last.text += same;
        else out.push({ kind: "same", text: same });
      }
      same = "";
    }
    if (part.kind === "removed") removed += part.text;
    else added += part.text;
  }
  flushChange();
  if (same) out.push({ kind: "same", text: same });
  return out;
}
