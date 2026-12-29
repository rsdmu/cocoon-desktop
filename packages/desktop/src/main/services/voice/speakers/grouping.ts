/**
 * Which voice is which. Each window of ten seconds says who speaks, up to three voices that have a number there only; here
 * the same person gets the same number everywhere. After pyannote.audio 4 (MIT) and VBx of BUT Speech@FIT (Apache-2.0).
 */
export const VOICES = 3;
export const SIZE = 256;
/** What one window says: for each of its frames, whether each of its voices speaks. */
export const FRAMES = 589;
const FRAME_S = 0.016875;
/** The frames of the network stand this much after the start of their window. */
const LATE_S = 0.031;

const SMALL = 128;
const NEAR = 0.6 ** 2;
const VOICE_WEIGHT = 0.07;
const VOICE_COST = 0.8;
const ROUNDS = 20;
const FIRST_FAITH = Math.exp(7);
const LEAST_SHARE = 1e-7;
/** A voice heard alone for a fifth of a window is known well enough to make a group. */
const LEAST_ALONE = 0.2 * FRAMES;
/** Beyond this many, some are taken here and there: the groups are the same, and the time stays short. */
const MOST = 3000;

/** The numbers beside the network: how a voice is made comparable to another. */
export interface Scales {
  mean1: ArrayLike<number>;
  mean2: ArrayLike<number>;
  lda: ArrayLike<number>;
  mu: ArrayLike<number>;
  tr: ArrayLike<number>;
  psi: ArrayLike<number>;
}

/** Everything the networks said. `speaks`: windows × frames × voices, 0 or 1. `voices`: windows × voices × `SIZE`. */
export interface Heard {
  /** Seconds between the start of two windows. */
  step: number;
  windows: number;
  speaks: Uint8Array;
  voices: Float32Array;
}

/** In seconds. `speaker`: from 1, in the order in which they are first heard. */
export interface Turn {
  from: number;
  to: number;
  speaker: number;
}

function scaled(row: Float64Array, length: number): Float64Array {
  let sum = 0;
  for (const value of row) sum += value * value;
  const by = length / (Math.sqrt(sum) || 1);
  return row.map((value) => value * by);
}

/** `rows` × `width`, each made of length 1, joined two by two while the middles of two groups are near. The number of a group for each row. */
function firstGroups(units: Float64Array[]): Int32Array {
  const count = units.length;
  const far = new Float32Array(count * count).fill(Infinity);
  for (let i = 0; i < count; i += 1) {
    for (let j = i + 1; j < count; j += 1) {
      let sum = 0;
      const [a, b] = [units[i]!, units[j]!];
      for (let k = 0; k < SIZE; k += 1) sum += (a[k]! - b[k]!) ** 2;
      far[i * count + j] = far[j * count + i] = sum;
    }
  }
  const sizes = new Float64Array(count).fill(1);
  const into = Int32Array.from({ length: count }, (_, i) => i);
  const nearest = new Int32Array(count);
  const least = new Float64Array(count);
  const look = (i: number) => {
    least[i] = Infinity;
    for (let j = i + 1; j < count; j += 1) {
      const here = far[i * count + j]!;
      if (sizes[j] && here < least[i]!) [least[i], nearest[i]] = [here, j];
    }
  };
  for (let i = 0; i < count; i += 1) look(i);
  for (;;) {
    let i = -1;
    for (let k = 0; k < count; k += 1) if (sizes[k] && (i < 0 || least[k]! < least[i]!)) i = k;
    if (i < 0 || !(least[i]! <= NEAR)) break;
    const j = nearest[i]!;
    const [a, b, between] = [sizes[i]!, sizes[j]!, least[i]!];
    sizes[i] = a + b;
    sizes[j] = 0;
    into[j] = i;
    for (let k = 0; k < count; k += 1) {
      if (!sizes[k] || k === i) continue;
      const here = (a * far[k * count + i]! + b * far[k * count + j]!) / (a + b) - (a * b * between) / (a + b) ** 2;
      far[k * count + i] = far[i * count + k] = here;
    }
    for (let k = 0; k < i; k += 1) {
      if (!sizes[k]) continue;
      const here = far[k * count + i]!;
      if (nearest[k] === i || nearest[k] === j) look(k);
      else if (here < least[k]!) [least[k], nearest[k]] = [here, i];
    }
    for (let k = i + 1; k < j; k += 1) if (sizes[k] && nearest[k] === j) look(k);
    look(i);
  }
  const names = new Map<number, number>();
  return into.map((_, i) => {
    let root = i;
    while (into[root] !== root) root = into[root]!;
    if (!names.has(root)) names.set(root, names.size);
    return names.get(root)!;
  });
}

/** From the numbers of the network to a space where two voices differ the same way in each direction. */
function comparable(voice: Float64Array, { mean1, mean2, lda, mu, tr }: Scales): Float64Array {
  const centred = scaled(voice.map((value, i) => value - mean1[i]!), Math.sqrt(SIZE));
  const smaller = scaled(Float64Array.from({ length: SMALL }, (_, j) => centred.reduce((sum, value, i) => sum + value * lda[i * SMALL + j]!, -mean2[j]!)), Math.sqrt(SMALL));
  return Float64Array.from({ length: SMALL }, (_, i) => smaller.reduce((sum, value, j) => sum + (value - mu[j]!) * tr[i * SMALL + j]!, 0));
}

/** Variational Bayes: every voice belongs a little to every group; the groups that nothing needs go out. The share of each row in each group that stays. */
function settle(rows: Float64Array[], first: Int32Array, psi: ArrayLike<number>): Float64Array[] {
  const groups = Math.max(...first) + 1;
  const share = rows.map((_, t) => {
    const all = FIRST_FAITH + groups - 1;
    return Float64Array.from({ length: groups }, (_2, g) => (g === first[t] ? FIRST_FAITH : 1) / all);
  });
  let weights = new Float64Array(groups).fill(1 / groups);
  const alone = rows.map((row) => -0.5 * (row.reduce((sum, value) => sum + value * value, 0) + SMALL * Math.log(2 * Math.PI)));
  const lit = rows.map((row) => row.map((value, d) => value * Math.sqrt(psi[d]!)));
  const middle = Array.from({ length: groups }, () => new Float64Array(SMALL));
  const cost = new Float64Array(groups);
  let before = -Infinity;
  for (let round = 0; round < ROUNDS; round += 1) {
    let gain = 0;
    middle.forEach((sum, g) => {
      sum.fill(0);
      let total = 0;
      for (const [t, row] of lit.entries()) {
        const part = share[t]![g]!;
        total += part;
        if (part > 1e-12) for (let d = 0; d < SMALL; d += 1) sum[d]! += part * row[d]!;
      }
      cost[g] = 0;
      for (let d = 0; d < SMALL; d += 1) {
        const narrow = 1 / (1 + (VOICE_WEIGHT / VOICE_COST) * total * psi[d]!);
        sum[d] = (VOICE_WEIGHT / VOICE_COST) * narrow * sum[d]!;
        cost[g]! += 0.5 * (narrow + sum[d]! ** 2) * psi[d]!;
        gain += VOICE_COST * 0.5 * (Math.log(narrow) - narrow - sum[d]! ** 2 + 1);
      }
    });
    const next = new Float64Array(groups);
    for (const [t, row] of lit.entries()) {
      const mine = share[t]!;
      let most = -Infinity;
      for (let g = 0; g < groups; g += 1) {
        let likely = 0;
        const sum = middle[g]!;
        for (let d = 0; d < SMALL; d += 1) likely += row[d]! * sum[d]!;
        mine[g] = VOICE_WEIGHT * (likely - cost[g]! + alone[t]!) + Math.log(weights[g]! + 1e-8);
        most = Math.max(most, mine[g]!);
      }
      let sum = 0;
      for (let g = 0; g < groups; g += 1) sum += mine[g] = Math.exp(mine[g]! - most);
      gain += most + Math.log(sum);
      for (let g = 0; g < groups; g += 1) next[g]! += mine[g]! /= sum;
    }
    weights = next.map((value) => value / rows.length);
    if (round > 0 && gain - before < 1e-4) break;
    before = gain;
  }
  const kept = [...weights.keys()].filter((g) => weights[g]! > LEAST_SHARE);
  return kept.map((g) => Float64Array.from(share, (mine) => mine[g]!));
}

/** Each voice of one window gets a group of its own: the choice whose sum is the highest. */
function share(likeness: number[][], groups: number): number[] {
  let best = { sum: -Infinity, chosen: [] as number[] };
  const go = (voice: number, chosen: number[], sum: number): void => {
    if (voice === likeness.length) {
      if (sum > best.sum) best = { sum, chosen: [...chosen] };
      return;
    }
    for (let g = 0; g < groups; g += 1) if (!chosen.includes(g)) go(voice + 1, [...chosen, g], sum + likeness[voice]![g]!);
    // Fewer groups than voices: one of them stays without.
    if (likeness.length > groups) go(voice + 1, [...chosen, -1 - voice], sum);
  };
  go(0, [], 0);
  return best.chosen;
}

const half = (value: number): number => (value % 1 === 0.5 ? 2 * Math.round(value / 2) : Math.round(value));

/** How long each voice of each window speaks, and how long alone. */
export function lengths({ windows, speaks }: Pick<Heard, "windows" | "speaks">): { all: Int32Array; alone: Int32Array } {
  const [all, alone] = [new Int32Array(windows * VOICES), new Int32Array(windows * VOICES)];
  for (let frame = 0; frame < windows * FRAMES; frame += 1) {
    const at = frame * VOICES;
    const together = speaks[at]! + speaks[at + 1]! + speaks[at + 2]!;
    const window = Math.floor(frame / FRAMES) * VOICES;
    for (let v = 0; v < VOICES; v += 1) {
      all[window + v]! += speaks[at + v]!;
      if (together === 1) alone[window + v]! += speaks[at + v]!;
    }
  }
  return { all, alone };
}

/** The middle of each group of voices, in the numbers of the network. */
function centres(known: Float64Array[], scales: Scales): Float64Array[] {
  const some = known.length > MOST ? Array.from({ length: MOST }, (_, i) => known[Math.floor((i * known.length) / MOST)]!) : known;
  const first = firstGroups(some.map((voice) => scaled(voice, 1)));
  const shares = settle(some.map((voice) => comparable(voice, scales)), first, scales.psi);
  return shares.map((mine) => {
    const sum = new Float64Array(SIZE);
    some.forEach((voice, t) => voice.forEach((value, i) => (sum[i]! += mine[t]! * value)));
    return scaled(sum, 1);
  });
}

export function group(heard: Heard, scales: Scales): Turn[] {
  const { windows, step, speaks, voices } = heard;
  const { all, alone } = lengths(heard);
  const voice = (at: number): Float64Array => Float64Array.from(voices.subarray(at * SIZE, (at + 1) * SIZE));
  const known = [...all.keys()].filter((at) => alone[at]! >= LEAST_ALONE).map(voice);
  const middles = known.length < 2 ? [new Float64Array(SIZE)] : centres(known, scales);
  const groups = middles.length;

  const total = Math.round(((windows - 1) * step + 10) / FRAME_S) + 2;
  const loud = new Float32Array(total * groups);
  const [together, covered] = [new Float32Array(total), new Float32Array(total)];
  for (let window = 0; window < windows; window += 1) {
    const here = Array.from({ length: VOICES }, (_, v) => v).filter((v) => all[window * VOICES + v]);
    const chosen = share(here.map((v) => {
      const unit = scaled(voice(window * VOICES + v), 1);
      return middles.map((middle) => middle.reduce((sum, value, i) => sum + value * unit[i]!, 1));
    }), groups);
    const start = Math.round((window * step) / FRAME_S);
    for (let frame = 0; frame < FRAMES; frame += 1) {
      covered[start + frame]! += 1;
      for (const [i, v] of here.entries()) {
        if (!speaks[(window * FRAMES + frame) * VOICES + v]) continue;
        together[start + frame]! += 1;
        if (chosen[i]! >= 0) loud[(start + frame) * groups + chosen[i]!]! += 1;
      }
    }
  }
  return turnsOf(loud, groups, together.map((sum, frame) => half(sum / Math.max(covered[frame]!, 1))));
}

/** At each moment, as many voices as the windows count there: the ones that most of them hear, and of two equal ones that which was speaking. */
function turnsOf(loud: Float32Array, groups: number, count: Float32Array): Turn[] {
  const turns: Turn[] = [];
  const open = new Map<number, Turn>();
  const second = (frame: number): number => frame * FRAME_S + LATE_S;
  for (let frame = 0; frame <= count.length; frame += 1) {
    const mine = loud.subarray(frame * groups, (frame + 1) * groups);
    const now = new Set([...mine.keys()].sort((a, b) => mine[b]! - mine[a]! || Number(open.has(b)) - Number(open.has(a))).slice(0, count[frame] ?? 0));
    for (const [g, turn] of open) {
      if (now.has(g)) continue;
      turn.to = second(frame);
      open.delete(g);
    }
    for (const g of now) {
      if (open.has(g)) continue;
      const turn = { from: second(frame), to: 0, speaker: g };
      open.set(g, turn);
      turns.push(turn);
    }
  }
  const names = [...new Set(turns.map(({ speaker }) => speaker))];
  return turns.map((turn) => ({ ...turn, speaker: names.indexOf(turn.speaker) + 1 }));
}
