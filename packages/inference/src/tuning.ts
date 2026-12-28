import fs from "node:fs";
import path from "node:path";
import { existingFile } from "./localPaths.js";

/**
 * What a model learned in training, in a file of its own beside the model (a LoRA adapter in GGUF form).
 * Without it the model is the one that ships: this is also the way back.
 */
export function resolveTuning(wanted: string | undefined): string | undefined {
  const given = wanted?.trim();
  if (!given) return undefined;
  const file = path.resolve(given);
  if (!existingFile(file)) throw new Error(`Tuning file not found: ${file}`);
  if (!isGguf(file)) throw new Error(`Not a GGUF file, so not a tuning file: ${file}`);
  return file;
}

function isGguf(file: string): boolean {
  const start = Buffer.alloc(4);
  const open = fs.openSync(file, "r");
  try {
    fs.readSync(open, start, 0, start.length, 0);
  } finally {
    fs.closeSync(open);
  }
  return start.toString("latin1") === "GGUF";
}
