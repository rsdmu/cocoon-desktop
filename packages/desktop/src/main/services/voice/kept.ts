import { SOUND, type Recording, type Spoken } from "@cocoon/shared";
import type { Vault } from "@cocoon/gateway";
import { samplesOf } from "./sound.js";

/** What was said, and how much of the sound it covers: written together, so that a crash neither loses a line nor says it twice. */
interface Words {
  read: number;
  lines: Spoken[];
}

/** A meeting on the disk: the record, the words, and one file for each part of the sound. */
export interface Meeting {
  recording: Recording;
  /** How many samples each part has. */
  sizes: number[];
}

const RECORDS = "recordings";
const nameOf = (id: string): string => `${RECORDS}/${id}`;
const wordsAt = (id: string): string => `recording-words/${id}`;
const soundAt = (id: string, part: number): string => `recording-sound/${id}-${part}`;

export const samplesIn = ({ sizes }: Meeting): number => sizes.reduce((sum, size) => sum + size, 0);

export function createKept(vault: Vault) {
  const words = (id: string): Words => vault.read<Words>(wordsAt(id)) ?? { read: 0, lines: [] };

  return {
    /** A window that was recording when Cocoon ended is no longer there. */
    all(): Meeting[] {
      return vault.list(RECORDS).flatMap((name) => {
        const one = vault.read<Meeting>(name);
        if (!one) return [];
        const { recording } = one;
        const left = recording.state === "recording" ? { state: "paused" as const, reason: "microphone" as const } : {};
        return [{ ...one, recording: { ...recording, ...left, lines: recording.state === "ready" ? recording.lines : words(recording.id).lines.length } }];
      });
    },
    keep: (one: Meeting): void => vault.keep(nameOf(one.recording.id), one),
    words,
    keepWords: (id: string, said: Words): void => vault.keep(wordsAt(id), said),

    /** Throws when the disk refuses it: a part is taken once it is there. */
    addSound: (id: string, part: number, wav: Buffer): void => vault.writeBytes(soundAt(id, part), wav),
    /** From one sample to another. A part that is damaged is a silence. */
    sound({ recording: { id }, sizes }: Meeting, from: number, to: number): Int16Array {
      const out = new Int16Array(to - from);
      let at = 0;
      for (const [part, size] of sizes.entries()) {
        const wav = at < to && at + size > from ? vault.readBytes(soundAt(id, part)) : null;
        const samples = wav && samplesOf(wav);
        if (samples) out.set(samples.subarray(Math.max(0, from - at), to - at), Math.max(0, at - from));
        at += size;
      }
      return out;
    },
    dropSound: ({ recording: { id }, sizes }: Meeting): void => sizes.forEach((_size, part) => vault.remove(soundAt(id, part))),
    remove(one: Meeting): void {
      this.dropSound(one);
      vault.remove(wordsAt(one.recording.id));
      vault.remove(nameOf(one.recording.id));
    },
  };
}

/** In seconds, to the tenth. */
export const second = (samples: number): number => Math.round((samples / SOUND.rate) * 10) / 10;
