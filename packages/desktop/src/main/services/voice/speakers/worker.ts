import { parentPort, workerData } from "node:worker_threads";
import { listen } from "./listen.js";
import { openNetworks, type VoiceFiles } from "./networks.js";

/** Finds who speaks beside the app, and ends. It asks for each piece of the sound. See `index.ts`. */
const { files, total, threads } = workerData as { files: VoiceFiles; total: number; threads: number };
const sound = (from: number, to: number): Promise<Int16Array> =>
  new Promise((resolve) => {
    parentPort!.once("message", resolve);
    parentPort!.postMessage({ from, to });
  });
parentPort!.postMessage({ turns: await listen(sound, total, await openNetworks(files, threads)) });
