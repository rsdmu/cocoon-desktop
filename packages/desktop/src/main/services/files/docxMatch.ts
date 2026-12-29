/** Finds in a new text the words of an old one. Whole words are compared, not letters. */
const LETTER = /[\p{L}\p{N}]/u;
const MAX_COMPARED = 1500;

interface Word { text: string; at: number }
const isWord = (word: Word): boolean => LETTER.test(word.text);

function wordsOf(chars: string[], start = 0, end = chars.length): Word[] {
  const words: Word[] = [];
  for (let i = start; i < end; i += 1) {
    if (i > start && LETTER.test(chars[i]) && LETTER.test(chars[i - 1])) words.at(-1)!.text += chars[i];
    else words.push({ text: chars[i], at: i });
  }
  return words;
}

/** For each new character, the old one it continues, or -1. */
export function continued(old: string[], now: string[]): Int32Array {
  const from = new Int32Array(now.length).fill(-1);
  let head = 0;
  while (head < old.length && head < now.length && old[head] === now[head]) from[head] = head++;
  let tail = 0;
  while (tail < old.length - head && tail < now.length - head && old[old.length - 1 - tail] === now[now.length - 1 - tail]) {
    tail += 1;
    from[now.length - tail] = old.length - tail;
  }
  // Only an edit inside one word leaves a part of it: elsewhere « audit » and « report » do not share their « t ».
  const inWord = (chars: string[], at: number): boolean => at > 0 && at < chars.length && LETTER.test(chars[at - 1]) && LETTER.test(chars[at]);
  if ([old, now].some((chars) => chars.slice(head, chars.length - tail).some((char) => !LETTER.test(char)))) {
    while (head && (inWord(old, head) || inWord(now, head))) from[--head] = -1;
    while (tail && (inWord(old, old.length - tail) || inWord(now, now.length - tail))) from[now.length - tail--] = -1;
  }
  const a = wordsOf(old, head, old.length - tail);
  const b = wordsOf(now, head, now.length - tail);
  if (!a.length || !b.length || a.length > MAX_COMPARED || b.length > MAX_COMPARED) return from;
  const best = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    const weight = isWord(a[i]) ? 4 : 1; // a word is worth more than the spaces and the points around it
    for (let j = b.length - 1; j >= 0; j -= 1) {
      best[i][j] = a[i].text === b[j].text ? best[i + 1][j + 1] + weight : Math.max(best[i + 1][j], best[i][j + 1]);
    }
  }
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i].text === b[j].text) {
      [...a[i].text].forEach((_, k) => (from[b[j].at + k] = a[i].at + k));
      i += 1;
      j += 1;
    } else if (best[i + 1][j] >= best[i][j + 1]) i += 1;
    else j += 1;
  }
  return from;
}

/** Something old at `i` that is found again at `j`; `size` is how much it counts. */
export interface Pair { i: number; j: number; size: number }

/** The heaviest series of pairs that stand in the same order on both sides, each place once. */
export function inOrder<T extends Pair>(pairs: T[]): Set<T> {
  interface Step { pair: T; total: number; before?: Step }
  const best: Array<Step | undefined> = []; // a tree of the best series that end at or before each `j`
  const width = 1 + pairs.reduce((most, { j }) => Math.max(most, j), 0);
  for (const pair of [...pairs].sort((x, y) => x.i - y.i || y.j - x.j)) {
    let before: Step | undefined;
    for (let k = pair.j; k > 0; k -= k & -k) if ((best[k]?.total ?? 0) > (before?.total ?? 0)) before = best[k];
    const step: Step = { pair, before, total: pair.size + (before?.total ?? 0) };
    for (let k = pair.j + 1; k <= width; k += k & -k) if (step.total > (best[k]?.total ?? 0)) best[k] = step;
  }
  let last: Step | undefined;
  for (let k = width; k > 0; k -= k & -k) if ((best[k]?.total ?? 0) > (last?.total ?? 0)) last = best[k];
  const kept = new Set<T>();
  for (let step = last; step; step = step.before) kept.add(step.pair);
  return kept;
}

/**
 * The characters `start` to `end` of the old text `from` stand in the new text `to`, from `at` on.
 * `crossed`: they are in their own paragraph still, but on the other side of words that stayed.
 */
export interface Passage { from: number; to: number; start: number; end: number; at: number; crossed: boolean }

/** An old text, and the new one that keeps its paragraph, or -1. */
export interface OldText { chars: string[]; to: number }

/** The same, counted in words; `words` leaves out the spaces and the points. */
interface Run { from: number; to: number; i: number; j: number; size: number; words: number }

const MAX_SEEN = 50;

/** Every series of words that an old text and a new one share, each as long as it can be. */
function sharedRuns(a: Word[][], b: Word[][]): Run[] {
  const seen = new Map<string, Array<[number, number]>>();
  a.forEach((words, from) => words.forEach((word, i) => {
    if (isWord(word)) seen.set(word.text, [...(seen.get(word.text) ?? []).slice(-MAX_SEEN), [from, i]]);
  }));
  // A word that is everywhere is found with the ones around it.
  const placesOf = (word: Word) => {
    const places = seen.get(word.text) ?? [];
    return places.length > MAX_SEEN ? [] : places;
  };
  const runs: Run[] = [];
  b.forEach((words, to) => words.forEach((word, at) => {
    for (const [from, place] of placesOf(word)) {
      let [i, j] = [place, at];
      let known = false;
      while (!known && i > 0 && j > 0 && a[from][i - 1].text === words[j - 1].text) {
        i -= 1;
        j -= 1;
        known = placesOf(words[j]).length > 0;
      }
      if (known) continue;
      let size = 0;
      while (i + size < a[from].length && j + size < words.length && a[from][i + size].text === words[j + size].text) size += 1;
      runs.push({ from, to, i, j, size, words: 0 });
    }
  }));
  return runs;
}

/** Texts that keep their paragraph are fixed points: two texts are near when they stand by the same one. */
function nearness(olds: OldText[], count: number): (from: number, to: number) => boolean {
  const ownOf = Array<number>(count).fill(-1);
  olds.forEach(({ to }, from) => to >= 0 && (ownOf[to] = from));
  const kept = olds.map(({ to }) => to >= 0);
  const owned = ownOf.map((from) => from >= 0);
  const pointsOf = (at: number, list: boolean[]): number[] => (list[at] ? [at] : [list.lastIndexOf(true, at), list.indexOf(true, at)]);
  const oldPoints = olds.map((_, i) => pointsOf(i, kept));
  const newPoints = ownOf.map((_, i) => pointsOf(i, owned).map((point) => ownOf[point] ?? -1));
  return (from, to) => newPoints[to].some((point) => oldPoints[from].includes(point));
}

/**
 * Where the words of the old texts stand in the new ones, each word once. `unsure` are the words
 * that could have moved, but too few of them to say so (« of the »).
 */
export function passagesOf(olds: OldText[], news: string[][]): { sure: Passage[]; unsure: Passage[] } {
  const a = olds.map(({ chars }) => wordsOf(chars));
  const b = news.map((chars) => wordsOf(chars));
  const [freeOld, freeNew] = [a, b].map((texts) => texts.map((words) => words.map(() => true)));
  const [inOld, inNew] = [a, b].map((texts) => texts.map((words) => words.filter(isWord).length));
  const near = nearness(olds, news.length);
  const wordsIn = (run: Run): number => a[run.from].slice(run.i, run.i + run.size).filter(isWord).length;
  const runs = sharedRuns(a, b);
  const taken: Run[] = [];
  const takenBy = new Map<string, Run[]>();

  const own = (run: Run): boolean => olds[run.from].to === run.to;
  /** Does it stand at an end of its text, or beside words that are found already? */
  const atEdge = (words: Word[], free: boolean[], start: number, size: number): boolean => {
    const before = words.slice(0, start).findLastIndex(isWord);
    const after = words.findIndex((word, i) => i >= start + size && isWord(word));
    return before < 0 || after < 0 || !free[before] || !free[after];
  };
  const atOldEdge = ({ from, i, size }: Run): boolean => atEdge(a[from], freeOld[from], i, size);
  const follows = (run: Run): boolean => {
    const others = takenBy.get(`${run.from}:${run.to}`) ?? [];
    return others.length > 0 && others.every((one) => one.i < run.i === one.j < run.j);
  };
  const isSure = (run: Run): boolean => {
    if (own(run) || run.words >= 5 || follows(run)) return true;
    if (run.words === inOld[run.from] && run.words === inNew[run.to]) return true;
    if (!near(run.from, run.to) || !atOldEdge(run)) return false;
    const most = 2 * run.words >= a[run.from].filter((word, i) => isWord(word) && freeOld[run.from][i]).length;
    return run.words >= 2 || (most && (olds[run.from].to < 0 || atEdge(b[run.to], freeNew[run.to], run.j, run.size)));
  };
  /** Words that stayed with their paragraph come first, however long a copy of them is elsewhere. */
  const stayed = (run: Run): boolean => own(run) && (run.words >= 3 || (run.i === 0 && run.j === 0));

  const settle = (among: Run[], sure: (run: Run) => boolean): Run[] => {
    const left: Run[] = [];
    const bySize: Run[][] = [];
    const put = (run: Run): void => {
      const words = wordsIn(run);
      if (words) (bySize[run.size] ??= []).push({ ...run, words });
    };
    among.forEach(put);
    for (let size = bySize.length - 1; size > 0; size -= 1) {
      const rank = (run: Run): number => (own(run) ? 4 : 0) + (near(run.from, run.to) ? 2 : 0) + (atOldEdge(run) ? 1 : 0);
      for (const run of (bySize[size] ?? []).sort((x, y) => rank(y) - rank(x))) {
        const free = Array.from({ length: size }, (_, k) => freeOld[run.from][run.i + k] && freeNew[run.to][run.j + k]);
        if (free.includes(false)) {
          for (let k = 0; k < size; k += 1) {
            const start = k;
            while (k < size && free[k]) k += 1;
            if (k > start) put({ ...run, i: run.i + start, j: run.j + start, size: k - start });
          }
        } else if (sure(run)) {
          freeOld[run.from].fill(false, run.i, run.i + size);
          freeNew[run.to].fill(false, run.j, run.j + size);
          taken.push(run);
          takenBy.set(`${run.from}:${run.to}`, [...(takenBy.get(`${run.from}:${run.to}`) ?? []), run]);
        } else left.push(run);
      }
    }
    return left;
  };
  const timesIn = (words: Word[]): Map<string, number> => {
    const times = new Map<string, number>();
    words.forEach(({ text }) => times.set(text, (times.get(text) ?? 0) + 1));
    return times;
  };
  const hasOne = ({ from, i, size }: Run, old: Map<string, number>, now: Map<string, number>): boolean =>
    a[from].slice(i, i + size).some((word) => isWord(word) && old.get(word.text) === 1 && now.get(word.text) === 1);
  const [timesOld, timesNew] = [a, b].map((texts) => timesIn(texts.flat()));
  /** Words with one that is once in the old texts and once in the new ones are likely the same. */
  const isRare = (run: Run): boolean => hasOne(run, timesOld, timesNew);

  settle(runs.filter(own), stayed);
  settle(runs, isSure);
  // Once some words of a text are known to be there, fewer are enough for the others.
  const left = settle(runs, isSure).filter((run) =>
    run.words >= 2 || run.words === inOld[run.from] || run.words === inNew[run.to] || isRare(run) || (near(run.from, run.to) && atOldEdge(run)));

  // Within its own paragraph, what is not in order has crossed the rest. « of the » can be there twice: that says nothing.
  const crossed = new Set<Run>();
  olds.forEach(({ to }, from) => {
    const runs = takenBy.get(`${from}:${to}`) ?? [];
    const stay = inOrder(runs);
    if (stay.size === runs.length) return;
    const [old, now] = [a[from], b[to]].map(timesIn);
    for (const run of runs) {
      if (stay.has(run)) continue;
      if (run.words >= 5 || hasOne(run, old, now)) crossed.add(run);
      else if (run.words >= 2) left.push(run);
    }
  });
  const inChars = (run: Run): Passage => {
    const start = a[run.from][run.i].at;
    const end = a[run.from][run.i + run.size]?.at ?? olds[run.from].chars.length;
    return { from: run.from, to: run.to, start, end, at: b[run.to][run.j].at, crossed: crossed.has(run) };
  };
  return { sure: taken.map(inChars), unsure: left.map(inChars) };
}
