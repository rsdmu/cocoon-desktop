import type { Embedder, EvidencePort } from "../types.js";
import { facts } from "./facts.js";
import { prepare } from "./prepare.js";
import { terms } from "./terms.js";
import { detect, sentences } from "./text.js";

/** Finds, counts and packs, so that the model only has to write. */
export function createEvidence({ embedder }: { embedder?: Embedder } = {}): EvidencePort {
  return { facts, terms, detect, sentences, prepare: (input) => prepare(input, embedder) };
}
