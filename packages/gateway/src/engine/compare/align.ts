import type { Piece } from "./pieces.js";

/** Pieces of the older version, and of the newer one, that stand for each other. One side can be empty. */
export interface Found {
  kind: "changed" | "added" | "removed" | "moved";
  from: Piece[];
  to: Piece[];
}

export interface Aligned {
  /** In the order of the newer version; what was removed is where it was. */
  found: Found[];
  /** 0 to 1: how much of the two texts is the same. */
  alike: number;
  /** Same words, another number before them. */
  renumbered: number;
  /** Same words, other capitals or punctuation. */
  retouched: number;
}

type Pair = [from: number, to: number];
/** The same as `Found`, by index. `at` is its place in the newer version. */
interface Row { kind: Found["kind"]; from: number[]; to: number[]; at: number }

/** Under this, two sentences have words in common and nothing more. */
const LIKE = 0.5;
/** A sentence cut in two, or found elsewhere, has to be nearly the same to be the same one. */
const SURELY = 0.8;
/** « Monday » in the place of « Tuesday »: so short a line has nothing but its place to be known by. */
const SHORT_LINE = 6;
/** Under this many words, the same line can well stand in two places. */
const TELLING = 4;
/** « The », « of », « de », « à » are in every sentence. */
const LITTLE = 0.25;
const MOST_CELLS = 1_000_000;

/** The words of a sentence as numbers, sorted, and what they weigh together. */
interface Bag { ids: number[]; weight: number }

/** The words of both versions, numbered once. */
function weigher(): { bag(pieces: readonly Piece[]): Bag; like(x: Bag, y: Bag): number } {
  const known = new Map<string, number>();
  const weights: number[] = [];
  const idOf = (word: string): number => {
    let id = known.get(word);
    if (id === undefined) {
      id = weights.length;
      known.set(word, id);
      weights.push(word.length > 3 || /\d/.test(word) ? 1 : LITTLE);
    }
    return id;
  };
  return {
    bag(pieces) {
      const ids = pieces.flatMap((piece) => piece.words.map(idOf)).sort((x, y) => x - y);
      return { ids, weight: ids.reduce((sum, id) => sum + weights[id]!, 0) };
    },
    like(x, y) {
      // Too far apart in length to be alike, whatever they say.
      if (Math.min(x.weight, y.weight) * (2 / LIKE - 1) < Math.max(x.weight, y.weight)) return 0;
      let shared = 0;
      for (let i = 0, j = 0; i < x.ids.length && j < y.ids.length; ) {
        const [one, two] = [x.ids[i]!, y.ids[j]!];
        if (one === two) shared += weights[one]!;
        if (one <= two) i += 1;
        if (two <= one) j += 1;
      }
      return (2 * shared) / (x.weight + y.weight);
    },
  };
}

/** Pieces of the same words, in order. Long ones count for more: « Yes. » is met everywhere. */
function same(a: readonly Piece[], b: readonly Piece[]): Pair[] {
  const ids = new Map<string, number>();
  const numbered = (all: readonly Piece[]): number[] => all.map(({ key }) => ids.get(key) ?? (ids.set(key, ids.size), ids.size - 1));
  const [x, y] = [numbered(a), numbered(b)];
  const out: Pair[] = [];
  const walk = (a0: number, a1: number, b0: number, b1: number): void => {
    while (a0 < a1 && b0 < b1 && x[a0] === y[b0]) out.push([a0++, b0++]);
    const tail: Pair[] = [];
    while (a0 < a1 && b0 < b1 && x[a1 - 1] === y[b1 - 1]) tail.push([--a1, --b1]);
    if ((a1 - a0) * (b1 - b0) <= MOST_CELLS) out.push(...heaviest(x.slice(a0, a1), y.slice(b0, b1), (i) => a[a0 + i]!.words.length + 1).map(([i, j]): Pair => [a0 + i, b0 + j]));
    else {
      const chain = anchors(x, y, a0, a1, b0, b1);
      let [i0, j0] = [a0, b0];
      for (const [i, j] of chain) {
        walk(i0, i, j0, j);
        out.push([i, j]);
        [i0, j0] = [i + 1, j + 1];
      }
      if (chain.length) walk(i0, a1, j0, b1);
    }
    out.push(...tail.reverse());
  };
  walk(0, a.length, 0, b.length);
  return out;
}

/** The equal pairs of the most weight that keep the order of both sides. */
function heaviest(x: readonly number[], y: readonly number[], weight: (i: number) => number): Pair[] {
  const width = y.length + 1;
  const best = new Float32Array((x.length + 1) * width);
  for (let i = x.length - 1; i >= 0; i -= 1) {
    for (let j = y.length - 1; j >= 0; j -= 1) {
      best[i * width + j] = Math.max(best[(i + 1) * width + j]!, best[i * width + j + 1]!, x[i] === y[j] ? weight(i) + best[(i + 1) * width + j + 1]! : 0);
    }
  }
  const out: Pair[] = [];
  for (let i = 0, j = 0; i < x.length && j < y.length; ) {
    const here = best[i * width + j]!;
    if (here === best[(i + 1) * width + j]) i += 1;
    else if (here === best[i * width + j + 1]) j += 1;
    else out.push([i++, j++]);
  }
  return out;
}

/** In two very long texts: what is met once on each side, in the longest order they share. */
function anchors(x: readonly number[], y: readonly number[], a0: number, a1: number, b0: number, b1: number): Pair[] {
  const once = (all: readonly number[], from: number, to: number): Map<number, number> => {
    const seen = new Map<number, number>();
    for (let i = from; i < to; i += 1) seen.set(all[i]!, seen.has(all[i]!) ? -1 : i);
    return seen;
  };
  const there = once(y, b0, b1);
  const pairs = [...once(x, a0, a1)].flatMap(([id, i]): Pair[] => (i >= 0 && (there.get(id) ?? -1) >= 0 ? [[i, there.get(id)!]] : [])).sort((p, q) => p[0] - q[0]);
  const ends: number[] = [];
  const previous = new Int32Array(pairs.length);
  pairs.forEach(([, j], i) => {
    let [low, high] = [0, ends.length];
    while (low < high) {
      const mid = (low + high) >> 1;
      if (pairs[ends[mid]!]![1] < j) low = mid + 1;
      else high = mid;
    }
    previous[i] = low > 0 ? ends[low - 1]! : -1;
    ends[low] = i;
  });
  const out: Pair[] = [];
  for (let i = ends.at(-1) ?? -1; i >= 0; i = previous[i]!) out.push(pairs[i]!);
  return out.reverse();
}

/** What left one place and stands at another: its index in the newer version, by its index in the older one. */
function moves(a: readonly Piece[], b: readonly Piece[], pairs: readonly Pair[]): Map<number, number> {
  const [staysA, staysB] = [new Set(pairs.map(([i]) => i)), new Set(pairs.map(([, j]) => j))];
  const came = new Map<string, number[]>();
  b.forEach((piece, j) => {
    if (!staysB.has(j)) came.set(piece.key, [...(came.get(piece.key) ?? []), j]);
  });
  const moved = new Map<number, number>();
  const take = (i: number, j: number | undefined): boolean => {
    const piece = a[i];
    if (!piece || j === undefined || staysA.has(i) || moved.has(i) || piece.key !== b[j]?.key || !came.get(piece.key)?.includes(j)) return false;
    moved.set(i, j);
    came.set(piece.key, came.get(piece.key)!.filter((one) => one !== j));
    return true;
  };
  a.forEach((piece, i) => {
    if (piece.words.length >= TELLING) take(i, came.get(piece.key)?.[0]);
  });
  // A title of one word goes with the paragraph it stands over.
  for (const [i, j] of [...moved]) {
    for (let k = 1; take(i - k, j - k); k += 1);
    for (let k = 1; take(i + k, j + k); k += 1);
  }
  return moved;
}

const WAYS: readonly Pair[] = [[1, 0], [0, 1], [1, 1], [1, 2], [2, 1]];
/** A row of a table in one file can be as many lines in another. */
const MOST_CUT = 12;

/** How many pieces from here say, one after the other, exactly what this one says; 0 when they do not. */
function cutsOf({ key }: Piece, others: readonly Piece[], from: number): number {
  let said = "";
  for (let n = 1; n <= MOST_CUT && from + n <= others.length; n += 1) {
    said += (n > 1 ? " " : "") + others[from + n - 1]!.key;
    if (said === key) return n;
    if (!key.startsWith(`${said} `)) return 0;
  }
  return 0;
}

/** Between two places that are the same: how many sentences of each side go together, in order. One can be cut in two, or two joined. */
function match(a: readonly Piece[], b: readonly Piece[], { bag, like }: ReturnType<typeof weigher>): Pair[] {
  const apart = [...a.map((): Pair => [1, 0]), ...b.map((): Pair => [0, 1])];
  if (!a.length || !b.length || a.length * b.length > MOST_CELLS) return apart;
  const bags = (all: readonly Piece[]): Bag[][] => all.map((_, i) => [bag(all.slice(i, i + 1)), bag(all.slice(i, i + 2))]);
  const [left, right] = [bags(a), bags(b)];
  const width = b.length + 1;
  const best = new Float32Array((a.length + 1) * width);
  const step = new Uint8Array((a.length + 1) * width);
  for (let i = a.length; i >= 0; i -= 1) {
    for (let j = b.length; j >= 0; j -= 1) {
      let top = -1;
      for (let way = 0; way < WAYS.length; way += 1) {
        const [m, n] = WAYS[way]!;
        if (i + m > a.length || j + n > b.length) continue;
        let worth = best[(i + m) * width + j + n]!;
        if (m && n) {
          const [x, y] = [left[i]![m - 1]!, right[j]![n - 1]!];
          const near = like(x, y);
          if (near < (m + n > 2 ? SURELY : LIKE)) continue;
          worth += near * (x.weight + y.weight);
        }
        if (worth > top) {
          top = worth;
          step[i * width + j] = (m << 4) | n;
        }
      }
      if (i < a.length && j < b.length) {
        const [m, n] = [cutsOf(b[j]!, a, i), cutsOf(a[i]!, b, j)];
        const [rows, cols] = n > 2 ? [1, n] : m > 2 ? [m, 1] : [0, 0];
        const worth = rows ? 2 * (rows === 1 ? left[i]![0]! : right[j]![0]!).weight + best[(i + rows) * width + j + cols]! : 0;
        if (worth > top) {
          top = worth;
          step[i * width + j] = (rows << 4) | cols;
        }
      }
      best[i * width + j] = Math.max(0, top);
    }
  }
  const out: Pair[] = [];
  for (let i = 0, j = 0; i < a.length || j < b.length; ) {
    const way = step[i * width + j]!;
    out.push([way >> 4, way & 15]);
    i += way >> 4;
    j += way & 15;
  }
  return out;
}

/** « 4 May » then « Lyon », where « 5 June » then « Paris » stood: as many short lines on each side go together by their place. */
function byPlace(ways: readonly Pair[], a: readonly Piece[], b: readonly Piece[]): Pair[] {
  const out: Pair[] = [];
  let [i, j, gone, come] = [0, 0, 0, 0];
  const close = (): void => {
    const short = [...a.slice(i - gone, i), ...b.slice(j - come, j)].every((piece) => piece.words.length <= SHORT_LINE);
    if (gone === come && short) out.push(...Array.from({ length: gone }, (): Pair => [1, 1]));
    else out.push(...Array.from({ length: gone }, (): Pair => [1, 0]), ...Array.from({ length: come }, (): Pair => [0, 1]));
    [gone, come] = [0, 0];
  };
  for (const [m, n] of ways) {
    if (m && n) {
      close();
      out.push([m, n]);
    } else [gone, come] = [gone + m, come + n];
    [i, j] = [i + m, j + n];
  }
  close();
  return out;
}

/** What went from one place and came at another, nearly the same: it moved, and it changed. */
function reunite(rows: Row[], a: readonly Piece[], b: readonly Piece[], { bag, like }: ReturnType<typeof weigher>): Row[] {
  const long = (piece: Piece): boolean => piece.words.length > SHORT_LINE;
  const gone = rows.filter((row) => row.kind === "removed" && long(a[row.from[0]!]!));
  const come = rows.filter((row) => row.kind === "added" && long(b[row.to[0]!]!)).map((row) => ({ row, bag: bag([b[row.to[0]!]!]) }));
  if (gone.length * come.length > MOST_CELLS) return rows;
  const joined = new Map<Row, Row>();
  const left = new Set<Row>();
  for (const old of gone) {
    const mine = bag([a[old.from[0]!]!]);
    let [most, home] = [0, null as Row | null];
    for (const one of come) {
      const near = joined.has(one.row) ? 0 : like(mine, one.bag);
      if (near >= SURELY && near > most) [most, home] = [near, one.row];
    }
    if (!home) continue;
    joined.set(home, { ...home, kind: "changed", from: old.from });
    left.add(old);
  }
  return rows.filter((row) => !left.has(row)).map((row) => joined.get(row) ?? row);
}

/** Sentences of one paragraph that came together, or left together, are told together; so is a passage that moved. */
function together(rows: readonly Row[], a: readonly Piece[], b: readonly Piece[]): Row[] {
  const out: Row[] = [];
  const follows = (all: readonly Piece[], last: number[], next: number[], anywhere: boolean): boolean =>
    next[0] === last.at(-1)! + 1 && (anywhere || all[next[0]!]!.part === all[last.at(-1)!]!.part);
  for (const row of rows) {
    const last = out.at(-1);
    const moved = row.kind === "moved";
    const joins = last?.kind === row.kind && row.kind !== "changed" && (row.kind === "added" || follows(a, last.from, row.from, moved)) && (row.kind === "removed" || follows(b, last.to, row.to, moved));
    if (last && joins) {
      last.from.push(...row.from);
      last.to.push(...row.to);
    } else out.push({ ...row, from: [...row.from], to: [...row.to] });
  }
  return out;
}

const keyOf = (pieces: readonly Piece[]): string => pieces.map((piece) => piece.key).join(" ");
/** The cells of a row are not apart in every file. */
const strictOf = (pieces: readonly Piece[]): string => pieces.map((piece) => piece.strict).join(" ").replace(/ \|(?= |$)/g, "");
const range = (from: number, to: number): number[] => Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i);

/** Every place where the newer version does not say the same as the older one. */
export function align(a: readonly Piece[], b: readonly Piece[]): Aligned {
  const words = weigher();
  const weight = (pieces: readonly Piece[]): number => words.bag(pieces).weight;
  const pairs = same(a, b);
  const moved = moves(a, b, pairs);
  const arrived = new Map([...moved].map(([i, j]) => [j, i]));
  const rows: Row[] = [];
  let [kept, renumbered, retouched] = [0, 0, 0];
  /** The same words under another column are not the same. */
  const inOtherCells = ([one, ...more]: readonly Piece[], [two, ...rest]: readonly Piece[]): boolean =>
    !more.length && !rest.length && !!one?.cells && one.cells.length === two?.cells?.length && one.cells.some((cell, i) => cell !== two.cells![i]);
  const isSame = (from: readonly Piece[], to: readonly Piece[], row: Omit<Row, "kind">): void => {
    kept += 2 * weight(from);
    if (inOtherCells(from, to)) {
      rows.push({ kind: "changed", ...row });
      return;
    }
    if (from[0]!.lead && to[0]!.lead && from[0]!.lead !== to[0]!.lead) renumbered += 1;
    if (strictOf(from) !== strictOf(to)) retouched += 1;
  };
  const gap = (a0: number, a1: number, b0: number, b1: number): void => {
    const [from, to] = [range(a0, a1).filter((i) => !moved.has(i)), range(b0, b1).filter((j) => !arrived.has(j))];
    const [left, right] = [from.map((i) => a[i]!), to.map((j) => b[j]!)];
    // Cut into sentences another way, the words are still the same.
    const sameWords = left.length > 0 && keyOf(left) === keyOf(right);
    const ways: Pair[] = sameWords ? [[left.length, right.length]] : byPlace(match(left, right, words), left, right);
    let [x, y] = [0, 0];
    for (const [m, n] of ways) {
      const [old, now] = [left.slice(x, x + m), right.slice(y, y + n)];
      const row = { from: from.slice(x, x + m), to: to.slice(y, y + n), at: to[y] ?? b1 };
      [x, y] = [x + m, y + n];
      if (!m || !n) rows.push({ kind: m ? "removed" : "added", ...row });
      else if (keyOf(old) === keyOf(now)) isSame(old, now, row);
      else {
        kept += words.like(words.bag(old), words.bag(now)) * (weight(old) + weight(now));
        rows.push({ kind: "changed", ...row });
      }
    }
    for (const j of range(b0, b1)) if (arrived.has(j)) {
      const row = { from: [arrived.get(j)!], to: [j], at: j };
      const before = rows.length;
      isSame([a[row.from[0]!]!], [b[j]!], row);
      if (rows.length === before) rows.push({ kind: "moved", ...row });
    }
  };
  let [x, y] = [0, 0];
  for (const [i, j] of [...pairs, [a.length, b.length] as Pair]) {
    if (i > x || j > y) gap(x, i, y, j);
    if (i < a.length && j < b.length) isSame([a[i]!], [b[j]!], { from: [i], to: [j], at: j });
    [x, y] = [i + 1, j + 1];
  }
  rows.sort((p, q) => p.at - q.at);
  const found = together(reunite(rows, a, b, words), a, b).map(({ kind, from, to }): Found => ({ kind, from: from.map((i) => a[i]!), to: to.map((j) => b[j]!) }));
  const all = weight(a) + weight(b);
  return { found, alike: all ? kept / all : 1, renumbered, retouched };
}
