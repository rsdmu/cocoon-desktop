import { normalizeOpenAiCompletionResponse } from "./completionResponse.js";
import { buildCommonLlamaServerArgs, buildOpenAiChatPayload } from "./genericAdapter.js";
import type { ChatPayloadParams, ModelAdapter, ReasoningEffort, SamplingDefaults } from "./types.js";

export const QWEN4_ADAPTER_ID = "qwen4-35b-a3b";
export const QWEN4_MAX_CONTEXT_TOKENS = 65_536;
export const QWEN4_MAX_THREADS = 16;

export const QWEN4_SAMPLING_DEFAULTS: SamplingDefaults = {
  temperature: 0.6,
  topP: 0.95,
  topK: 20,
  minP: 0.02,
  repeatPenalty: 1.02,
};

/** Left unsaid: none where a tool is to be called, and a short one elsewhere. */
const effortOf = ({ reasoningEffort, tools, toolChoice }: ChatPayloadParams): ReasoningEffort =>
  reasoningEffort ?? (tools?.length && toolChoice !== "none" ? "off" : "low");

/** Cocoon Max: Qwen4-35B-A3B, a mixture of experts, with a table of its own that stays on the disk. */
export const qwen4Adapter: ModelAdapter = {
  id: QWEN4_ADAPTER_ID,
  family: QWEN4_ADAPTER_ID,
  supportsLazyPleSsd: true,
  buildServerArgs: (ctx) =>
    buildCommonLlamaServerArgs(ctx, {
      maxContextTokens: QWEN4_MAX_CONTEXT_TOKENS,
      maxThreads: QWEN4_MAX_THREADS,
      pleShardPath: ctx.pleShardPath,
      lazyMode: ctx.useLazyPleSsd ? "on" : "off",
      draftModelPath: ctx.draftModelPath,
      reasoningFormat: "deepseek",
      reasoningEffortFlag: ctx.reasoningEffort ?? "low",
    }),
  buildChatPayload: (params) => buildOpenAiChatPayload(params, QWEN4_SAMPLING_DEFAULTS, { reasoningEffort: effortOf(params) }),
  normalizeCompletionResponse: normalizeOpenAiCompletionResponse,
};
