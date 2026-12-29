import { SOUND } from "@cocoon/shared";

/** What the network of the voices reads: 80 bands of sound, a hundred times a second, as Kaldi computes them (Apache-2.0). */
export const BANDS = 80;
const HOP = SOUND.rate / 100;
const FRAME = SOUND.rate / 40;
const SIZE = 512;
const HALF = SIZE / 2;
const LOWEST = 20;
const EMPHASIS = 0.97;
const FLOOR = 1.1920928955078125e-7;

const mel = (hertz: number): number => 1127 * Math.log(1 + hertz / 700);

const WINDOW = Float64Array.from({ length: FRAME }, (_, i) => 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (FRAME - 1)));
/** For each band, the first bin and its weights. */
const FILTERS = (() => {
  const low = mel(LOWEST);
  const step = (mel(SOUND.rate / 2) - low) / (BANDS + 1);
  return Array.from({ length: BANDS }, (_, band) => {
    const [left, centre, right] = [0, 1, 2].map((i) => low + (band + i) * step) as [number, number, number];
    const weights: number[] = [];
    let first = -1;
    for (let bin = 0; bin < HALF; bin += 1) {
      const at = mel((bin * SOUND.rate) / SIZE);
      if (at <= left || at >= right) continue;
      if (first < 0) first = bin;
      weights.push(at <= centre ? (at - left) / (centre - left) : (right - at) / (right - centre));
    }
    return { first, weights: Float64Array.from(weights) };
  });
})();

const COS = Float64Array.from({ length: HALF }, (_, i) => Math.cos((2 * Math.PI * i) / SIZE));
const SIN = Float64Array.from({ length: HALF }, (_, i) => -Math.sin((2 * Math.PI * i) / SIZE));
const ORDER = Uint16Array.from({ length: SIZE }, (_, i) => {
  let out = 0;
  for (let bit = 1, left = HALF; bit < SIZE; bit <<= 1, left >>= 1) if (i & bit) out |= left;
  return out;
});

/** In place; what goes in was put in the order of `ORDER`. */
function transform(re: Float64Array, im: Float64Array): void {
  for (let half = 1; half < SIZE; half *= 2) {
    const stride = HALF / half;
    for (let start = 0; start < SIZE; start += 2 * half) {
      for (let k = 0; k < half; k += 1) {
        const a = start + k;
        const b = a + half;
        const [c, s] = [COS[k * stride]!, SIN[k * stride]!];
        const x = re[b]! * c - im[b]! * s;
        const y = re[b]! * s + im[b]! * c;
        re[b] = re[a]! - x;
        im[b] = im[a]! - y;
        re[a] = re[a]! + x;
        im[a] = im[a]! + y;
      }
    }
  }
}

const framesIn = (samples: number): number => Math.max(0, Math.floor((samples - FRAME) / HOP) + 1);

/** One row of `BANDS` numbers for each frame, less the mean of each band over all of them. */
export function featuresOf(samples: Int16Array): Float32Array {
  const frames = framesIn(samples.length);
  const out = new Float32Array(frames * BANDS);
  const [re, im, sound] = [new Float64Array(SIZE), new Float64Array(SIZE), new Float64Array(SIZE)];
  const mean = new Float64Array(BANDS);
  for (let frame = 0; frame < frames; frame += 1) {
    const at = frame * HOP;
    let level = 0;
    for (let i = 0; i < FRAME; i += 1) level += samples[at + i]!;
    level /= FRAME;
    for (let i = FRAME - 1; i >= 0; i -= 1) {
      const here = samples[at + i]! - level;
      const before = samples[at + Math.max(0, i - 1)]! - level;
      sound[i] = (here - EMPHASIS * before) * WINDOW[i]!;
    }
    for (let i = 0; i < SIZE; i += 1) re[i] = sound[ORDER[i]!]!;
    im.fill(0);
    transform(re, im);
    FILTERS.forEach(({ first, weights }, band) => {
      let sum = 0;
      for (let i = 0; i < weights.length; i += 1) sum += weights[i]! * (re[first + i]! ** 2 + im[first + i]! ** 2);
      const value = Math.log(Math.max(sum, FLOOR));
      out[frame * BANDS + band] = value;
      mean[band]! += value;
    });
  }
  for (let i = 0; i < out.length; i += 1) out[i]! -= mean[i % BANDS]! / frames;
  return out;
}
