import { SOUND } from "@cocoon/shared";
import { BANDS, featuresOf } from "./features.js";
import { FRAMES, group, lengths, SIZE, VOICES, type Heard, type Scales, type Turn } from "./grouping.js";
import type { Trunk } from "./trunk.js";

const { rate } = SOUND;
/** Seconds of one window, and between two of them. */
const WINDOW = 10;
const STEP = 2;
const AT_ONCE = 8;
/** Which of the three voices speak, for each answer of the first network. */
const ANSWERS = [[], [0], [1], [2], [0, 1], [0, 2], [1, 2]];
/** The second network reads this many seconds at once, and what stands around them. */
const PIECE = 20;
const AROUND = 2;
/** It answers with a frame for each 80 ms, of ten bands of 256 numbers. */
const ROWS = 12.5;
const WIDTH = 10 * SIZE;
const ROWS_IN_WINDOW = WINDOW * ROWS;

/** A network: numbers in, of these sides, and numbers out. */
export type Network = (numbers: Float32Array, sides: number[]) => Promise<Float32Array>;

export interface Networks {
  /** The sound of some windows → for each, its frames × the seven answers. */
  segments: Network;
  /** Frames × bands → 256 × ten bands × one frame of eight. */
  trunk: Network;
  last: Pick<Trunk, "into" | "bias">;
  scales: Scales;
}

/** Samples from one place to another; zeros after the end. */
export type Sound = (from: number, to: number) => Promise<Int16Array>;

/** Who speaks in each window, by numbers that hold in that window only. */
async function segmentsOf(sound: Sound, windows: number, { segments }: Networks): Promise<Uint8Array> {
  const speaks = new Uint8Array(windows * FRAMES * VOICES);
  const size = WINDOW * rate;
  for (let first = 0; first < windows; first += AT_ONCE) {
    const count = Math.min(AT_ONCE, windows - first);
    const samples = await sound(first * STEP * rate, ((first + count - 1) * STEP + WINDOW) * rate);
    const numbers = new Float32Array(count * size);
    for (let i = 0; i < count; i += 1) numbers.set(samples.subarray(i * STEP * rate, i * STEP * rate + size), i * size);
    const answers = await segments(numbers.map((value) => value / 32_768), [count, 1, size]);
    for (let frame = 0; frame < count * FRAMES; frame += 1) {
      const row = answers.subarray(frame * ANSWERS.length, (frame + 1) * ANSWERS.length);
      for (const voice of ANSWERS[row.indexOf(Math.max(...row))] ?? []) speaks[(first * FRAMES + frame) * VOICES + voice] = 1;
    }
  }
  return speaks;
}

/** The last step of the second network: the mean and the spread of the frames in which one voice speaks, made smaller. */
function voiceOf(rows: Float32Array[], { into, bias }: Networks["last"]): Float32Array {
  const both = new Float64Array(2 * WIDTH);
  const count = rows.length;
  for (const row of rows) for (let i = 0; i < WIDTH; i += 1) both[i]! += row[i]! / count;
  for (const row of rows) for (let i = 0; i < WIDTH; i += 1) both[WIDTH + i]! += (row[i]! - both[i]!) ** 2;
  for (let i = WIDTH; i < both.length; i += 1) both[i] = Math.sqrt(both[i]! / (count - 1 + 1e-8));
  const out = Float32Array.from(bias);
  for (let i = 0; i < both.length; i += 1) for (let j = 0; j < SIZE; j += 1) out[j]! += both[i]! * into[i * SIZE + j]!;
  return out;
}

async function voicesOf(sound: Sound, total: number, windows: number, speaks: Uint8Array, networks: Networks): Promise<Float32Array> {
  const voices = new Float32Array(windows * VOICES * SIZE);
  const { all, alone } = lengths({ windows, speaks });
  const rows = new Map<number, Float32Array>();
  let next = 0;
  for (let from = 0; next < windows; from += PIECE) {
    const start = Math.max(0, from - AROUND);
    const end = Math.min(total, (from + PIECE + AROUND) * rate);
    const [first, last] = [Math.max(0, (from - WINDOW) / STEP + 1), Math.min(windows, (from + PIECE) / STEP)];
    // Where nobody speaks, there is nothing to know.
    if (end - start * rate >= rate && all.subarray(first * VOICES, last * VOICES).some(Boolean)) {
      const features = featuresOf(await sound(start * rate, end));
      const count = features.length / BANDS;
      const out = await networks.trunk(features, [1, count, BANDS]);
      const wide = out.length / WIDTH;
      for (let i = (from - start) * ROWS; i < Math.min(wide, (from - start + PIECE) * ROWS); i += 1) {
        rows.set(start * ROWS + i, Float32Array.from({ length: WIDTH }, (_, band) => out[band * wide + i]!));
      }
    }
    for (; next < windows && next * STEP + WINDOW <= from + PIECE; next += 1) {
      const row = next * STEP * ROWS;
      for (let v = 0; v < VOICES; v += 1) {
        const at = next * VOICES + v;
        // Its own words tell a voice better than those said at the same time as another.
        const single = alone[at]! > 2;
        const mine = Array.from({ length: ROWS_IN_WINDOW }, (_, i) => i).filter((i) => {
          const frame = (next * FRAMES + Math.floor((i * FRAMES) / ROWS_IN_WINDOW)) * VOICES;
          return speaks[frame + v] && (!single || speaks[frame]! + speaks[frame + 1]! + speaks[frame + 2]! === 1);
        }).flatMap((i) => rows.get(row + i) ?? []);
        if (mine.length > 1) voices.set(voiceOf(mine, networks.last), at * SIZE);
      }
      for (let i = 0; i < STEP * ROWS; i += 1) rows.delete(row + i);
    }
  }
  return voices;
}

/** Who speaks when, in a sound of `total` samples. */
export async function listen(sound: Sound, total: number, networks: Networks): Promise<Turn[]> {
  const windows = Math.max(1, Math.ceil((total / rate - WINDOW) / STEP) + 1);
  const speaks = await segmentsOf(sound, windows, networks);
  const heard: Heard = { step: STEP, windows, speaks, voices: await voicesOf(sound, total, windows, speaks, networks) };
  return group(heard, networks.scales);
}
