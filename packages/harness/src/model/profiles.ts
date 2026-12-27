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
const NO_THINKING = { chat_template_kwargs: { enable_thinking: false } };

const SMALL: ModelProfile = {
  id: "nanbeige-4.3",
  family: "nanbeige",
  contextTokens: 8192,
  maxInputTokens: 2600,
  maxOutputTokens: 900,
  evidenceTokens: 1500,
  memoryTokens: 120,
  maxPassages: 3,
  thinking: { off: NO_THINKING },
  systemRole: "native",
  sampling: SAMPLING,
  languages: { en: "good", fr: "weak" },
  limits: { itemsPerStep: 1, sourcesPerStep: 3, wordsPerPiece: 90 },
};
const MEDIUM: ModelProfile = {
  ...SMALL,
  id: "inkling-2-mini",
  family: "inkling",
  contextTokens: 12_288,
  maxInputTokens: 6000,
  maxOutputTokens: 1600,
  evidenceTokens: 4000,
  memoryTokens: 250,
  maxPassages: 6,
  thinking: { off: { reasoning_effort: "none" }, on: { reasoning_effort: "low" }, budgetTokens: 512, opening: ["<|message_model|>", "<|content_text|>"] },
  limits: { itemsPerStep: 4, sourcesPerStep: 6, wordsPerPiece: 200 },
};
const LARGE: ModelProfile = {
  ...SMALL,
  id: "qwen4-35b-a3b",
  family: "qwen4",
  contextTokens: 16_384,
  maxInputTokens: 9000,
  maxOutputTokens: 2400,
  evidenceTokens: 6000,
  memoryTokens: 250,
  maxPassages: 8,
  // Named, not only switched off: the server is started with an effort of its own, and the template refuses the two together.
  thinking: { off: { reasoning_effort: "off" }, on: { chat_template_kwargs: { enable_thinking: true }, reasoning_effort: "low" }, budgetTokens: 768 },
  limits: { itemsPerStep: 6, sourcesPerStep: 8, wordsPerPiece: 250 },
};
const KNOWN: Array<[RegExp, ModelProfile]> = [[/nanbeige/i, SMALL], [/inkling/i, MEDIUM], [/qwen-?4/i, LARGE]];

/** By model id or file name. A model nobody knows is treated as a small one. */
export function profileFor(modelIdOrFile: string, live: { contextTokens?: number } = {}): ModelProfile {
  const base = KNOWN.find(([name]) => name.test(modelIdOrFile))?.[1] ?? { ...SMALL, id: modelIdOrFile, family: "unknown" };
  const context = live.contextTokens && live.contextTokens > 0 ? live.contextTokens : base.contextTokens;
  const output = Math.min(base.maxOutputTokens, Math.floor(context / 3));
  const input = Math.min(base.maxInputTokens, context - output - 64);
  return { ...base, contextTokens: context, maxOutputTokens: output, maxInputTokens: input, evidenceTokens: Math.min(base.evidenceTokens, Math.floor(input * 0.65)) };
}
