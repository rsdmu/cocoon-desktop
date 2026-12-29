// Who speaks when: two small networks of our own stand where the real ones go, in the same engine and the same thread.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { load } from "./_dist.mjs";
import { embedding, npz, segmentation } from "./_onnx.mjs";
import { RATE } from "./_speech.mjs";

const { whoSpeaks } = await load("services/voice/speakers/index.js");
const { group } = await load("services/voice/speakers/grouping.js");

/** Tables that change nothing: two voices differ as the network says. */
const scales = {
  mean1: new Float64Array(256), mean2: new Float64Array(128), mu: new Float64Array(128), psi: Float64Array.from({ length: 128 }, (_, i) => 20 / (i + 1)),
  lda: Float32Array.from({ length: 256 * 128 }, (_, i) => Number(Math.floor(i / 128) === i % 128)),
  tr: Float64Array.from({ length: 128 * 128 }, (_, i) => Number(Math.floor(i / 128) === i % 128)),
};

let root, files;
before(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-speakers-"));
  // A voice is how much its bands move, as the second of the 256 numbers has them; the lowest move by themselves.
  const into = new Float32Array(5120 * 256);
  for (let band = 2; band < 10; band += 1) into[(2570 + band) * 256 + band] = 1;
  files = {
    segmentation: segmentation(), embedding: embedding({ into, bias: new Float32Array(256) }),
    plda: npz({ mu: scales.mu, tr: scales.tr, psi: scales.psi }), transform: npz({ mean1: scales.mean1, mean2: scales.mean2, lda: scales.lda }),
  };
  for (const [name, bytes] of Object.entries(files)) fs.writeFileSync((files[name] = path.join(root, name)), bytes);
});
after(() => fs.rmSync(root, { recursive: true, force: true }));

/** Each person has a tone, now loud, now less; `[hertz, seconds]`, and 0 for a silence. The room makes a little noise. */
function talk(...parts) {
  let seed = 1;
  const noise = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31) * 600 - 300;
  const pieces = parts.map(([hertz, seconds]) => Int16Array.from({ length: seconds * RATE }, (_, i) => {
    const loud = 5000 + 4000 * Math.sin((4 * Math.PI * i) / RATE);
    return noise() + (hertz ? loud * Math.sin((2 * Math.PI * hertz * i) / RATE) : 0);
  }));
  const all = new Int16Array(pieces.reduce((sum, { length }) => sum + length, 0));
  let at = 0;
  for (const piece of pieces) (all.set(piece, at), (at += piece.length));
  return all;
}
const ask = (sound, signal = new AbortController().signal, with_ = files) => whoSpeaks(with_, sound.length, (from, to) => sound.subarray(from, to), signal);
const near = (turns, expected) => {
  assert.deepEqual(turns.map(({ speaker }) => speaker), expected.map(([, , speaker]) => speaker), JSON.stringify(turns));
  for (const [i, [from, to]] of expected.entries()) assert.ok(Math.abs(turns[i].from - from) < 0.2 && Math.abs(turns[i].to - to) < 0.2, JSON.stringify(turns[i]));
};

describe("Who speaks when", () => {
  it("tells two people apart, and knows the first one again", async () => {
    near(await ask(talk([1000, 30], [0, 12], [5000, 30], [0, 12], [1000, 25])), [[0, 30, 1], [42, 72, 2], [84, 109, 1]]);
  });

  it("finds nobody in a silence, and one person in a few seconds", async () => {
    assert.deepEqual(await ask(talk([0, 25])), []);
    near(await ask(talk([1000, 4])), [[0, 4, 1]]);
  });

  it("stops when it is told to, and says what fails", async () => {
    const gone = new AbortController();
    const sound = talk([1000, 60]);
    const asked = whoSpeaks(files, sound.length, (from, to) => (gone.abort(new Error("Enough.")), sound.subarray(from, to)), gone.signal);
    await assert.rejects(asked, /Enough/);
    await assert.rejects(ask(sound, gone.signal), /Enough/);
    await assert.rejects(whoSpeaks(files, sound.length, () => { throw new Error("The disk is gone."); }, new AbortController().signal), /disk is gone/);
    await assert.rejects(ask(sound, undefined, { ...files, segmentation: files.plda }), Error);
    await assert.rejects(ask(sound, undefined, { ...files, embedding: files.segmentation }), /not the one that was chosen/);
  });
});

describe("The voices of the windows", () => {
  /** People who speak at the same time, and whose number changes from one window to the next. */
  it("are the same people, whatever number each window gives them", () => {
    const windows = 41;
    const speaks = new Uint8Array(windows * 589 * 3);
    const voices = new Float32Array(windows * 3 * 256);
    const said = { 1: [0, 50], 2: [45, 90] };
    for (let window = 0; window < windows; window += 1) {
      for (const person of [1, 2]) {
        const voice = (person + window) % 3;
        for (let frame = 0; frame < 589; frame += 1) {
          const at = window * 2 + frame * 0.016875;
          if (at >= said[person][0] && at < said[person][1]) speaks[(window * 589 + frame) * 3 + voice] = 1;
        }
        for (let i = 0; i < 256; i += 1) voices[(window * 3 + voice) * 256 + i] = Math.cos(i * person) + 0.1 * Math.sin(i * window);
      }
    }
    near(group({ step: 2, windows, speaks, voices }, scales), [[0, 50, 1], [45, 90, 2]]);
  });
});
