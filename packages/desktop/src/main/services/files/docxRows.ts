import { inOrder, type Pair } from "./docxMatch.js";

/** Finds the rows of a table again after some were changed, added or taken away. */
export interface Rows {
  /** For each new row, the old one it comes from, or null. */
  from: Array<number | null>;
  /** Old rows that share nothing with the new ones, where nothing tells which one took their place. */
  doubtful: number[];
}

const WORD = /[\p{L}\p{N}]+/gu;
const keyOf = (row: string[]): string => row.join("\u0001");
/** What tells a row from the others: its cells and their words. An empty cell says nothing. */
const signsOf = (row: string[]): string[] => [...new Set(row.flatMap((cell) => (cell.trim() ? [`=${cell}`, ...(cell.match(WORD) ?? [])] : [])))];

function placesOf(rows: string[][]): Map<string, number[]> {
  const places = new Map<string, number[]>();
  rows.forEach((signs, i) => signs.forEach((sign) => {
    if (!places.has(sign)) places.set(sign, []);
    places.get(sign)!.push(i);
  }));
  return places;
}

const HINT = 0.01; // when all the cells are the same in the same columns, even empty
const KNOWN = 0.05; // under it, nothing says that it is the same row
const LEAST = 0.0001; // for two rows that share nothing, but could take the same place

/** How much the rows have in common, two by two. What is in many rows (« Yes », « 0 ») counts little. */
function likeness(old: string[][], now: string[][], headed: boolean): Pair[] {
  const [oldSigns, newSigns] = [old, now].map((rows) => rows.map((row) => [`==${keyOf(row)}`, ...signsOf(row)]));
  const [inOld, inNew] = [oldSigns, newSigns].map(placesOf);
  // A long table is not compared row by row.
  const most = Math.max(5, 20_000 / old.length);
  const all = old.length * now.length <= 40_000 ? [...old.keys()] : [];
  return newSigns.flatMap((signs, j) => {
    const sizes = new Map(all.map((i) => [i, LEAST + (HINT * now[j].filter((cell, c) => cell === old[i][c]).length) / now[j].length] as const));
    const [same = [], sameNew] = [inOld.get(signs[0]), inNew.get(signs[0])!];
    if (same.length === 1 && sameNew.length === 1) return [{ i: same[0], j, size: signs.length }];
    for (const sign of signs) {
      const rows = inOld.get(sign) ?? [];
      const count = Math.max(rows.length, inNew.get(sign)!.length);
      if (count <= most) for (const i of rows) sizes.set(i, (sizes.get(i) ?? 0) + 1 / count);
    }
    // The headers of a table stay its headers, whatever is written there.
    return [...sizes].filter(([i]) => !headed || (i === 0) === (j === 0)).map(([i, size]) => ({ i, j, size }));
  });
}

/**
 * Which old row each new row comes from: the best series in order, then those that share nothing, by their place.
 * `headed`: the first one holds the headers.
 */
export function matchRows(old: string[][], wanted: string[][], headed = false): Rows {
  const from: Array<number | null> = Array(wanted.length).fill(null);
  const doubtful: number[] = [];
  const same = (i: number, j: number): boolean => keyOf(old[i]) === keyOf(wanted[j]);
  /** Between two rows that are known. */
  const close = (i: number, endOld: number, j: number, endNew: number): void => {
    while (i < endOld && j < endNew && same(i, j)) from[j++] = i++;
    while (i < endOld && j < endNew && same(endOld - 1, endNew - 1)) from[--endNew] = --endOld;
    if (i < endOld && j < endNew && endOld - i !== endNew - j) for (let k = i; k < endOld; k += 1) doubtful.push(k);
    while (i < endOld && j < endNew) from[j++] = i++;
  };
  let head = 0;
  while (head < old.length && head < wanted.length && same(head, head)) from[head] = head++;
  let tail = 0;
  while (tail < Math.min(old.length, wanted.length) - head && same(old.length - 1 - tail, wanted.length - 1 - tail)) tail += 1;
  const [endOld, endNew] = [old.length - tail, wanted.length - tail];
  const known = [...inOrder(likeness(old.slice(head, endOld), wanted.slice(head, endNew), headed && !head))].filter(({ size }) => size > KNOWN).reverse();
  let [i, j] = [head, head];
  for (const pair of known) {
    close(i, head + pair.i, j, head + pair.j);
    from[head + pair.j] = head + pair.i;
    [i, j] = [head + pair.i + 1, head + pair.j + 1];
  }
  close(i, endOld, j, endNew);
  for (let k = 0; k < tail; k += 1) from[endNew + k] = endOld + k;
  return { from, doubtful };
}
