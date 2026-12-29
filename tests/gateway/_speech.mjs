// A made-up voice, and a perfect listener.
import { load } from "./_dist.mjs";

const { samplesOf, wavOf } = await load("services/voice/sound.js");

export const RATE = 16_000;

/* A made-up voice: each word is 0.6 s at a level of its own, so that a word cut in two, lost or said twice shows. */
const WORD = 0.6 * RATE;
const level = (word) => 2000 + word * 100;
export function speech(count, { gap = 0.1, pauseEvery = 8, rest = 0.6, noise = 0, loud = level } = {}) {
  const pieces = [];
  const quiet = (seconds) => pieces.push(Int16Array.from({ length: seconds * RATE }, (_, i) => (i % 2 ? noise : -noise)));
  for (let word = 0; word < count; word += 1) {
    pieces.push(Int16Array.from({ length: WORD }, (_, i) => (i % 2 ? loud(word) : -loud(word))));
    quiet(pauseEvery && word % pauseEvery === pauseEvery - 1 ? rest : gap);
  }
  const all = new Int16Array(pieces.reduce((sum, one) => sum + one.length, 0));
  pieces.reduce((at, one) => (all.set(one, at), at + one.length), 0);
  return all;
}
/** What a perfect listener writes. « … » is a piece of a word. */
export function heard(wav, wordOf = (loud) => (loud - 2000) / 100) {
  const samples = samplesOf(wav);
  const words = [];
  for (let at = 0; at < samples.length; ) {
    const loud = Math.abs(samples[at]);
    let end = at;
    while (end < samples.length && Math.abs(samples[end]) === loud) end += 1;
    if (loud >= 1000) words.push(end - at === WORD ? `w${wordOf(loud)}` : "…");
    at = end;
  }
  return words.join(" ");
}
export const words = (count, from = 0) => Array.from({ length: count }, (_, i) => `w${i + from}`).join(" ");
export const parts = (samples, seconds = 2) => Array.from({ length: Math.ceil(samples.length / (seconds * RATE)) }, (_, i) => wavOf(samples.slice(i * seconds * RATE, (i + 1) * seconds * RATE)));
export const silence = (seconds) => wavOf(new Int16Array(seconds * RATE));
