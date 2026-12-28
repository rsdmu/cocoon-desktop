import { normalizeOpenAiCompletionResponse } from "./completionResponse.js";
import { buildCommonLlamaServerArgs, buildOpenAiChatPayload } from "./genericAdapter.js";
import type { ChatPayloadParams, ModelAdapter, ReasoningEffort, SamplingDefaults } from "./types.js";

export const INKLING_ADAPTER_ID = "inkling-2-mini";
export const INKLING_MAX_CONTEXT_TOKENS = 32_768;
export const INKLING_MAX_THREADS = 12;

export const INKLING_SAMPLING_DEFAULTS: SamplingDefaults = {
  temperature: 0.6,
  topP: 0.95,
  topK: 40,
  minP: 0.05,
  repeatPenalty: 1.05,
};

/**
 * Said with each request: left out, the template asks for « high », and the person waits a minute or
 * more for the first word. The template has no « off »: its lowest effort is « none », and it may still think.
 */
const effortOf = ({ reasoningEffort = "low" }: ChatPayloadParams): ReasoningEffort | "none" => (reasoningEffort === "off" ? "none" : reasoningEffort);

/** Cocoon: Inkling-2-Mini, 26.4B, a mixture of experts. It may be given a second, small model that guesses ahead. */
export const inklingAdapter: ModelAdapter = {
  id: INKLING_ADAPTER_ID,
  family: INKLING_ADAPTER_ID,
  supportsLazyPleSsd: false,
  buildServerArgs: (ctx) =>
    buildCommonLlamaServerArgs(ctx, {
      maxContextTokens: INKLING_MAX_CONTEXT_TOKENS,
      maxThreads: INKLING_MAX_THREADS,
      draftModelPath: ctx.draftModelPath,
      reasoningFormat: "deepseek",
    }),
  buildChatPayload: (params) => buildOpenAiChatPayload(params, INKLING_SAMPLING_DEFAULTS, { reasoningEffort: effortOf(params) }),
  normalizeCompletionResponse: normalizeOpenAiCompletionResponse,
};
