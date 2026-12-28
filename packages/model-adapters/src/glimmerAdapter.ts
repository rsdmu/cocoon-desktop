import { normalizeOpenAiCompletionResponse } from "./completionResponse.js";
import { buildCommonLlamaServerArgs, buildOpenAiChatPayload } from "./genericAdapter.js";
import type { ModelAdapter, ReasoningEffort, SamplingDefaults } from "./types.js";

export const GLIMMER_ADAPTER_ID = "muse-glimmer-1.5";
export const GLIMMER_MAX_CONTEXT_TOKENS = 65_536;
export const GLIMMER_MAX_THREADS = 16;

/** Those of the run that was measured, on 27 December 2026. */
export const GLIMMER_SAMPLING_DEFAULTS: SamplingDefaults = {
  temperature: 0.6,
  topP: 0.95,
  topK: 20,
  minP: 0.02,
  repeatPenalty: 1.02,
};

/** Always said: left out, the template asks for the longest thinking, and « off » is an error for it. */
const effortOf = (asked: ReasoningEffort = "low"): ReasoningEffort => (asked === "off" ? "low" : asked);

/** Cocoon Max: Muse Glimmer 1.5, 30B, dense, in one file. */
export const glimmerAdapter: ModelAdapter = {
  id: GLIMMER_ADAPTER_ID,
  family: GLIMMER_ADAPTER_ID,
  supportsLazyPleSsd: false,
  buildServerArgs: (ctx) =>
    buildCommonLlamaServerArgs(ctx, {
      maxContextTokens: GLIMMER_MAX_CONTEXT_TOKENS,
      maxThreads: GLIMMER_MAX_THREADS,
      reasoningFormat: "deepseek",
      reasoningEffortFlag: effortOf(ctx.reasoningEffort),
    }),
  buildChatPayload: (params) => buildOpenAiChatPayload(params, GLIMMER_SAMPLING_DEFAULTS, { reasoningEffort: effortOf(params.reasoningEffort) }),
  normalizeCompletionResponse: normalizeOpenAiCompletionResponse,
};
