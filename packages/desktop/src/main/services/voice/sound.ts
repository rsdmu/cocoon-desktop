import { SOUND } from "@cocoon/shared";

const { rate } = SOUND;
const HEAD = 44;
/** A moment of sound, the shortest that is weighed. */
const FRAME = rate / 50;
/**
 * Under this nobody speaks: a microphone that is off, about −70 dB. The model makes words up out of nothing at all, and out
 * of the noise of a room none; a line any higher loses low voices.
 */
const SILENCE = 10;
const PAUSE = 0.3 * rate;
/**
 * A sound is read whole up to `short`; past `long` it is cut even without a pause. No piece is shorter than `least`, and one
 * second at least stays after the cut. What is not cut yet is read again every two seconds: ten seconds take 1 to 3 on an
 * ordinary processor.
 */
const PIECE = { least: 4 * rate, short: 8 * rate, long: 10 * rate, after: rate };
/** Of less than this, what reads makes words up. */
const LEAST = rate;
/** A sound of this length can always be cut. */
export const CUTTABLE = PIECE.long + PIECE.after;

/** The samples of a WAV of the one form that a window sends; null for any other. */
export function samplesOf(wav: Buffer): Int16Array | null {
  const known =
    wav.length >= HEAD && (wav.length - HEAD) % 2 === 0 &&
    wav.toString("latin1", 0, 4) === "RIFF" && wav.toString("latin1", 8, 16) === "WAVEfmt " &&
    wav.readUInt16LE(20) === 1 && wav.readUInt16LE(22) === 1 && wav.readUInt32LE(24) === rate && wav.readUInt16LE(34) === 16 &&
    wav.toString("latin1", 36, 40) === "data" && wav.readUInt32LE(40) === wav.length - HEAD;
  if (!known) return null;
  // Copied: the samples must begin at an even place in memory.
  return new Int16Array(new Uint8Array(wav.subarray(HEAD)).buffer);
}

export function wavOf(samples: Int16Array): Buffer {
  const head = Buffer.alloc(HEAD);
  head.write("RIFF", 0, "latin1");
  head.writeUInt32LE(HEAD - 8 + samples.byteLength, 4);
  head.write("WAVEfmt ", 8, "latin1");
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36, "latin1");
  head.writeUInt32LE(samples.byteLength, 40);
  return Buffer.concat([head, Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength)]);
}

function level(samples: Int16Array, from: number, to: number): number {
  let sum = 0;
  for (let i = from; i < to; i += 1) sum += samples[i]! ** 2;
  return Math.sqrt(sum / (to - from));
}

export function isSilent(samples: Int16Array): boolean {
  if (samples.length < LEAST) return true;
  for (let at = 0; at + FRAME <= samples.length; at += FRAME) if (level(samples, at, at + FRAME) > SILENCE) return false;
  return true;
}

/** Where a long sound can be cut without cutting a word: in the middle of its quietest moment. 0: not yet. */
export function cutIn(samples: Int16Array): number {
  if (samples.length <= PIECE.short) return 0;
  const end = Math.min(samples.length - PIECE.after, PIECE.long);
  let best = { at: 0, level: Infinity };
  for (let at = PIECE.least; at + PAUSE <= end; at += FRAME) {
    const here = level(samples, at, at + PAUSE);
    if (here < best.level) best = { at, level: here };
  }
  const isPause = best.level < Math.max(SILENCE, level(samples, 0, end) / 4);
  return isPause || samples.length >= CUTTABLE ? best.at + PAUSE / 2 : 0;
}
