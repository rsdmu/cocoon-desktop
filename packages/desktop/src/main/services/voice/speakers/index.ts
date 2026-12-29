import os from "node:os";
import { Worker } from "node:worker_threads";
import type { Turn } from "./grouping.js";
import type { VoiceFiles } from "./networks.js";

export type { Turn } from "./grouping.js";

type Said = { from: number; to: number } | { turns: Turn[] };

/** Half of the processors, four at most: the person goes on working. */
const THREADS = Math.max(1, Math.min(4, Math.floor(os.cpus().length / 2)));

/**
 * Who speaks when. Voices are told apart inside this sound only: what tells them apart is never written, and ends with the
 * thread. `sound` gives the samples from one place to another.
 */
export function whoSpeaks(files: VoiceFiles, total: number, sound: (from: number, to: number) => Int16Array, signal: AbortSignal): Promise<Turn[]> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const worker = new Worker(new URL("./worker.js", import.meta.url), { workerData: { files, total, threads: THREADS } });
    const end = (settle: () => void) => {
      signal.removeEventListener("abort", stop);
      void worker.terminate();
      settle();
    };
    const stop = () => end(() => reject(signal.reason));
    signal.addEventListener("abort", stop, { once: true });
    worker.on("error", (error) => end(() => reject(error)));
    worker.on("exit", () => end(() => reject(new Error("The thread of the voices ended."))));
    worker.on("message", (said: Said) => {
      if ("turns" in said) return end(() => resolve(said.turns));
      try {
        const samples = new Int16Array(said.to - said.from);
        const last = Math.min(said.to, total);
        if (last > said.from) samples.set(sound(said.from, last));
        worker.postMessage(samples, [samples.buffer]);
      } catch (error) {
        end(() => reject(error as Error));
      }
    });
  });
}
