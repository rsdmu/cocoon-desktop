import { normalizeOpenAiCompletionResponse } from "./completionResponse.js";
import { buildCommonLlamaServerArgs, buildOpenAiChatPayload } from "./genericAdapter.js";
import type { ModelAdapter, SamplingDefaults } from "./types.js";

export const GEMMA_ADAPTER_ID = "gemma-4-e4b";

/** Google's own. What it does not name is said at its neutral value: the engine has another when it is left out. */
const GEMMA_SAMPLING_DEFAULTS: SamplingDefaults = { temperature: 1, topP: 0.95, topK: 64, minP: 0, repeatPenalty: 1 };

/** Cocoon Leaf: Gemma 4 E4B, trained by Google for 4 bits. */
export const gemmaAdapter: ModelAdapter = {
  id: GEMMA_ADAPTER_ID,
  family: GEMMA_ADAPTER_ID,
  buildServerArgs: (ctx) => buildCommonLlamaServerArgs(ctx, { maxContextTokens: 32_768, maxThreads: 12, reasoningFormat: "deepseek" }),
  /** It thinks first or not, and nothing between. Always said: the template and the engine do not agree on what is meant when it is not. */
  buildChatPayload: (params) =>
    buildOpenAiChatPayload({ ...params, chatTemplateKwargs: { enable_thinking: params.reasoningEffort !== "off", ...params.chatTemplateKwargs } }, GEMMA_SAMPLING_DEFAULTS),
  normalizeCompletionResponse: normalizeOpenAiCompletionResponse,
};
