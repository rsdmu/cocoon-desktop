export type {
  AdapterExecutionMode,
  ChatMessage,
  ChatMessageRole,
  ChatPayloadParams,
  ChatToolChoice,
  ChatToolDefinition,
  ModelAdapter,
  ModelLaunchContext,
  NormalizedChatResponse,
  ParsedToolCall,
  RawOpenAiToolCall,
  ReasoningEffort,
  SamplingDefaults,
  TokenUsage,
} from "./types.js";

export {
  DEFAULT_CACHE_REUSE_TOKENS,
  DEFAULT_GPU_LAYERS,
  GENERIC_ADAPTER_ID,
  GENERIC_FAMILY,
  buildCommonLlamaServerArgs,
  buildOpenAiChatPayload,
  genericAdapter,
  type BuildPayloadOptions,
  type CommonServerArgsOptions,
} from "./genericAdapter.js";

export {
  extractEmbeddedToolCalls,
  extractReasoningBlocks,
  normalizeOpenAiCompletionResponse,
} from "./completionResponse.js";

export { GEMMA_ADAPTER_ID, gemmaAdapter } from "./gemmaAdapter.js";

export {
  INKLING_ADAPTER_ID,
  INKLING_MAX_CONTEXT_TOKENS,
  INKLING_MAX_THREADS,
  INKLING_SAMPLING_DEFAULTS,
  inklingAdapter,
} from "./inklingAdapter.js";

export {
  GLIMMER_ADAPTER_ID,
  GLIMMER_MAX_CONTEXT_TOKENS,
  GLIMMER_MAX_THREADS,
  GLIMMER_SAMPLING_DEFAULTS,
  glimmerAdapter,
} from "./glimmerAdapter.js";

export {
  ModelAdapterRegistry,
  createDefaultModelAdapterRegistry,
  defaultModelAdapterRegistry,
  type ModelAdapterRegistryOptions,
} from "./registry.js";
