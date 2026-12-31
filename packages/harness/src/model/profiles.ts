/** What each model can carry. Sizes and sampling are starting values, to be moved by measurement. */
import type { ModelProfile, Sampling, StepKind } from "../types.js";

/** No repetition penalty where names and figures must come back as they were. */
const SAMPLING: Record<StepKind, Sampling> = {
  choose: { temperature: 0 },
  extract: { temperature: 0 },
  translate: { temperature: 0.2, topP: 0.9, minP: 0.05 },
  rewrite: { temperature: 0.2, topP: 0.9, minP: 0.05 },
  write: { temperature: 0.5, topP: 0.9, minP: 0.05 },
};

/** Cocoon Silk: Inkling-2-Mini. */
const COCOON: ModelProfile = {
  id: "inkling-2-mini",
  family: "inkling",
  contextTokens: 12_288,
  maxInputTokens: 6000,
  maxOutputTokens: 1600,
  evidenceTokens: 4000,
  memoryTokens: 250,
  maxPassages: 6,
  thinking: { off: { reasoning_effort: "none" }, on: { reasoning_effort: "low" }, budgetTokens: 512, opening: ["<|message_model|>", "<|content_text|>"] },
  sampling: SAMPLING,
  wordsPerPiece: 200,
};
/** Cocoon Wing: Muse Glimmer 1.5. Its template refuses « off », and takes a missing effort for the longest one: « low » is always said. */
const MAX: ModelProfile = {
  ...COCOON,
  id: "muse-glimmer-1.5",
  family: "glimmer",
  contextTokens: 16_384,
  maxInputTokens: 9000,
  maxOutputTokens: 2400,
  evidenceTokens: 6000,
  maxPassages: 8,
  thinking: { off: { reasoning_effort: "low" }, on: { reasoning_effort: "low" }, budgetTokens: 768, opening: [" to", "=user", "<|message|>"], stop: "<|start|>" },
  wordsPerPiece: 250,
};
/** Cocoon Leaf: Gemma 4 E4B. The room for a request and its answer is that of Cocoon Silk, in a smaller whole. */
const LEAF: ModelProfile = {
  ...COCOON,
  id: "gemma-4-e4b",
  family: "gemma",
  contextTokens: 8192,
  thinking: { off: { chat_template_kwargs: { enable_thinking: false } }, on: { chat_template_kwargs: { enable_thinking: true } }, budgetTokens: 512 },
};
const KNOWN: Array<[RegExp, ModelProfile]> = [
  [/inkling/i, COCOON],
  [/glimmer/i, MAX],
  [/gemma-?4-e4b/i, LEAF],
];
/** A model nobody knows gets what Cocoon gets, but for the tokens of its own template. */
const ANY: ModelProfile = { ...COCOON, family: "unknown", thinking: { off: { chat_template_kwargs: { enable_thinking: false } } } };

/** By model id or file name. */
export function profileFor(modelIdOrFile: string, live: { contextTokens?: number } = {}): ModelProfile {
  const base = KNOWN.find(([name]) => name.test(modelIdOrFile))?.[1] ?? { ...ANY, id: modelIdOrFile };
  const context = live.contextTokens && live.contextTokens > 0 ? live.contextTokens : base.contextTokens;
  const output = Math.min(base.maxOutputTokens, Math.floor(context / 3));
  const input = Math.min(base.maxInputTokens, context - output - 64);
  return { ...base, contextTokens: context, maxOutputTokens: output, maxInputTokens: input, evidenceTokens: Math.min(base.evidenceTokens, Math.floor(input * 0.65)) };
}
