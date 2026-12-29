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
  /** Deleted, though a file of it may still be there: the next start finishes. */
  deleted?: true;
}

const RECORDS = "recordings";
const nameOf = (id: string): string => `${RECORDS}/${id}`;
const wordsAt = (id: string): string => `recording-words/${id}`;
const soundAt = (id: string, part: number): string => `recording-sound/${id}-${part}`;

export const samplesIn = ({ sizes }: Meeting): number => sizes.reduce((sum, size) => sum + size, 0);

export function createKept(vault: Vault) {
  const words = (id: string): Words => vault.read<Words>(wordsAt(id)) ?? { read: 0, lines: [] };
  const dropSound = ({ recording: { id }, sizes }: Meeting): void => sizes.forEach((_size, part) => vault.remove(soundAt(id, part)));

  /** All of it, the record last. Windows may hold a file for a moment: the record then says that the meeting is gone. */
  const remove = (one: Meeting): void => {
    const { id } = one.recording;
    try {
      vault.keep(nameOf(id), { ...one, deleted: true });
      dropSound(one);
      vault.remove(wordsAt(id));
      vault.remove(nameOf(id));
    } catch (error) {
      console.error("[meetings] a file could not be deleted: the next start tries again", error);
    }
  };

  return {
    /** A window that was recording when Cocoon ended is no longer there. */
    all(): Meeting[] {
      return vault.list(RECORDS).flatMap((name) => {
        const one = vault.read<Meeting>(name);
        if (one?.deleted) remove(one);
        if (!one || one.deleted) return [];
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
    dropSound,
    remove,
  };
}

/** In seconds, to the tenth. */
export const second = (samples: number): number => Math.round((samples / SOUND.rate) * 10) / 10;
