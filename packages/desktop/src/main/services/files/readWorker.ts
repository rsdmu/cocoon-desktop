import { parentPort, workerData } from "node:worker_threads";
import { TooLarge } from "./formats.js";
import { read } from "./readers.js";

/** Reads one file beside the app, and ends. See `readApart.ts`. */
const { name, bytes, key } = workerData as { name: string; bytes: Uint8Array; key: string };
parentPort!.postMessage({ started: true });
try {
  parentPort!.postMessage({ read: read(name, Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), key) });
} catch (error) {
  parentPort!.postMessage({ failed: error instanceof TooLarge ? "large" : "damaged" });
}
