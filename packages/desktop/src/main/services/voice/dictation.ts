import { setTimeout as delay } from "node:timers/promises";
import { SOUND } from "@cocoon/shared";
import { GatewayError } from "@cocoon/gateway";
import { cutIn, isSilent, samplesOf, wavOf } from "./sound.js";

/** Turns one WAV into words. */
export type Read = (wav: Buffer, signal: AbortSignal) => Promise<string>;

/** A part waits this long for its words, then the window gets those already there: a slow computer must not fall behind the voice. */
const ANSWER_MS = 1_500;
/** A window that went without a word: its microphone is no longer open. */
const LEFT_MS = 30_000;
/** The thread of the sound gives a little more than was asked. */
const SPARE_S = 2;

interface Dictation {
  id: string;
  next: number;
  samples: Int16Array;
  /** How many samples came, and how many were read. */
  count: number;
  read: number;
  /** The words up to `from` no longer change; those after it are read again with each part. */
  from: number;
  done: string[];
  open: string;
  at: number;
  reading: Promise<void> | null;
  failure: unknown;
  gone: AbortController;
}

const unreadable = (): GatewayError =>
  new GatewayError("bad_request", { en: "This sound could not be read. Speak again.", fr: "Ce son n’a pas pu être lu. Parlez de nouveau." });
const tooLong = (): GatewayError =>
  new GatewayError("too_large", { en: "This is as long as one can speak at once. Press the microphone again.", fr: "C’est la durée la plus longue. Appuyez de nouveau sur le micro." });
const ended = (): GatewayError =>
  new GatewayError("not_found", { en: "This has ended. Press the microphone again.", fr: "C’est terminé. Appuyez de nouveau sur le micro." });
const taken = (): GatewayError =>
  new GatewayError("busy", { en: "The microphone is in use in another window.", fr: "Le micro sert dans une autre fenêtre." });

/** One voice at a time. Its sound is only here, in memory. */
export function createDictations(read: Read, now: () => number = Date.now) {
  let current: Dictation | null = null;

  const end = (one: Dictation): void => {
    one.gone.abort();
    if (current === one) current = null;
  };

  const begin = (id: string): Dictation => {
    if (current && current.id !== id && now() - current.at < LEFT_MS) throw taken();
    if (current) end(current);
    current = {
      id, next: 0, samples: new Int16Array(SOUND.rate * 30), count: 0, read: 0, from: 0, done: [], open: "", at: now(), reading: null, failure: null,
      gone: new AbortController(),
    };
    return current;
  };

  const add = (one: Dictation, samples: Int16Array): void => {
    const count = one.count + samples.length;
    if (count > (SOUND.longestDictation + SPARE_S) * SOUND.rate) throw tooLong();
    if (count > one.samples.length) {
      const wider = new Int16Array(Math.max(count, one.samples.length * 2));
      wider.set(one.samples.subarray(0, one.count));
      one.samples = wider;
    }
    one.samples.set(samples, one.count);
    one.count = count;
  };

  const words = async (one: Dictation, from: number, to: number): Promise<string> => {
    const samples = one.samples.subarray(from, to);
    return isSilent(samples) ? "" : (await read(wavOf(samples), one.gone.signal)).replace(/\s+/g, " ").trim();
  };

  /** Reads all that came. What stands before a pause is read a last time, alone. */
  const readAll = async (one: Dictation): Promise<void> => {
    const to = one.count;
    for (let cut = cutIn(one.samples.subarray(one.from, to)); cut > 0; cut = cutIn(one.samples.subarray(one.from, to))) {
      const said = await words(one, one.from, one.from + cut);
      one.done.push(said);
      one.from += cut;
      one.open = "";
    }
    one.open = await words(one, one.from, to);
    one.read = to;
  };

  const reading = (one: Dictation): Promise<void> => {
    one.reading ??= readAll(one)
      .catch((error: unknown) => void (one.failure = error))
      .finally(() => (one.reading = null));
    return one.reading;
  };

  return {
    /** All that was said since the part 0. */
    async add(id: string, part: number, last: boolean, wav: Buffer): Promise<string> {
      const samples = samplesOf(wav);
      if (!samples || samples.length > (SOUND.dictationPart + SPARE_S) * SOUND.rate) throw unreadable();
      const one = part === 0 ? begin(id) : current;
      if (!one || one.id !== id || one.next !== part) throw ended();
      one.next += 1;
      one.at = now();
      add(one, samples);
      if (last) while (one.read < one.count && !one.failure) await reading(one);
      else {
        const enough = new AbortController();
        await Promise.race([reading(one), delay(ANSWER_MS, undefined, { signal: enough.signal }).catch(() => undefined)]);
        enough.abort();
      }
      if (one.gone.signal.aborted) throw ended();
      const { failure } = one;
      if (failure || last) end(one);
      if (failure) throw failure;
      return [...one.done, one.open].filter(Boolean).join(" ");
    },
    /** Somebody speaks now. */
    isOpen: (): boolean => current !== null && now() - current.at < LEFT_MS,
    drop(id: string): void {
      if (current?.id === id) end(current);
    },
    dropAll(): void {
      if (current) end(current);
    },
  };
}
