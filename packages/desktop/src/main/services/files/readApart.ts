import { Worker } from "node:worker_threads";
import { TooLarge } from "./formats.js";
import { read, type Read } from "./readers.js";

const MOST = { ms: 60_000, mb: 1500 };
const AT_ONCE = 2;

type Said = { started: true } | { read: Read } | { failed: "large" | "damaged" };

let busy = 0;
const waiting: Array<() => void> = [];

/**
 * Reads a file in a thread of its own: a heavy one leaves the app free, and one made to take all the
 * time or all the memory of the computer is stopped, and called too large.
 */
export async function readApart(name: string, bytes: Buffer, key: string, most = MOST): Promise<Read> {
  if (busy >= AT_ONCE) await new Promise<void>((go) => waiting.push(go));
  busy += 1;
  try {
    return await inThread(name, bytes, key, most);
  } finally {
    busy -= 1;
    waiting.shift()?.();
  }
}

function inThread(name: string, bytes: Buffer, key: string, most: typeof MOST): Promise<Read> {
  return new Promise((resolve, reject) => {
    let started = false;
    const worker = new Worker(new URL("./readWorker.js", import.meta.url), {
      workerData: { name, bytes, key },
      resourceLimits: { maxOldGenerationSizeMb: most.mb },
    });
    const end = (settle: () => void) => {
      clearTimeout(timer);
      void worker.terminate();
      settle();
    };
    const timer = setTimeout(() => end(() => reject(new TooLarge())), most.ms);
    worker.on("message", (said: Said) => {
      if ("started" in said) started = true;
      else if ("failed" in said) end(() => reject(said.failed === "large" ? new TooLarge() : new Error("damaged")));
      else {
        const assets = said.read.assets?.map((one) => ({ ...one, bytes: Buffer.from(one.bytes) }));
        end(() => resolve({ ...said.read, ...(assets ? { assets } : {}) }));
      }
    });
    worker.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "ERR_WORKER_OUT_OF_MEMORY") return end(() => reject(new TooLarge()));
      // A computer where no thread starts reads the file as before.
      end(() => (started ? reject(error) : resolve(Promise.resolve().then(() => read(name, bytes, key)))));
    });
  });
}
