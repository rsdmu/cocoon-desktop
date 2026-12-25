export type {
  AdapterExecutionMode,
  ChatMessage,
  ChatMessageRole,
  ChatPayloadParams,
  ChatToolChoice,
  ChatToolDefinition,
  LocaleCode,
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
  buildCocoonSystemPrompt,
  buildCommonLlamaServerArgs,
  buildOpenAiChatPayload,
  createGenericAdapter,
  genericAdapter,
  type BuildPayloadOptions,
  type CommonServerArgsOptions,
  type LocalizedSpecialtyPrompt,
} from "./genericAdapter.js";

export {
  extractEmbeddedToolCalls,
  extractReasoningBlocks,
  normalizeOpenAiCompletionResponse,
} from "./completionResponse.js";

export {
  NANBEIGE_ADAPTER_ID,
  NANBEIGE_COMPACT_BATCH_SIZE,
  NANBEIGE_FAMILY,
  NANBEIGE_MAX_CONTEXT_TOKENS,
  NANBEIGE_MAX_THREADS,
  NANBEIGE_SAMPLING_DEFAULTS,
  createNanbeigeAdapter,
  nanbeigeAdapter,
} from "./nanbeigeAdapter.js";

export {
  INKLING_ADAPTER_ID,
  INKLING_FAMILY,
  INKLING_MAX_CONTEXT_TOKENS,
  INKLING_MAX_THREADS,
  INKLING_SAMPLING_DEFAULTS,
  createInklingAdapter,
  inklingAdapter,
} from "./inklingAdapter.js";

export {
  QWEN4_ADAPTER_ID,
  QWEN4_FAMILY,
  QWEN4_MAX_CONTEXT_TOKENS,
  QWEN4_MAX_THREADS,
  QWEN4_SAMPLING_DEFAULTS,
  QWEN4_VALID_REASONING_EFFORTS,
  createQwen4Adapter,
  qwen4Adapter,
  resolveQwen4ReasoningEffort,
} from "./qwen4Adapter.js";

export {
  ModelAdapterRegistry,
  createDefaultModelAdapterRegistry,
  defaultModelAdapterRegistry,
  type ModelAdapterRegistryOptions,
} from "./registry.js";
