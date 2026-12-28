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

export {
  INKLING_ADAPTER_ID,
  INKLING_MAX_CONTEXT_TOKENS,
  INKLING_MAX_THREADS,
  INKLING_SAMPLING_DEFAULTS,
  inklingAdapter,
} from "./inklingAdapter.js";

export {
  QWEN4_ADAPTER_ID,
  QWEN4_MAX_CONTEXT_TOKENS,
  QWEN4_MAX_THREADS,
  QWEN4_SAMPLING_DEFAULTS,
  qwen4Adapter,
} from "./qwen4Adapter.js";

export {
  ModelAdapterRegistry,
  createDefaultModelAdapterRegistry,
  defaultModelAdapterRegistry,
  type ModelAdapterRegistryOptions,
} from "./registry.js";
