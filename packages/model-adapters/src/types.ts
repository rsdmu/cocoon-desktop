import type { LocaleCode } from "@cocoon/shared";

/**
 * Execution backend for a local llama.cpp server instance.
 * - `"gpu"`: offload layers to Metal / CUDA / Vulkan according to `gpuLayers`.
 * - `"cpu"`: strict CPU-only fallback (`-ngl 0`), safe on hosts without GPU acceleration.
 */
export type AdapterExecutionMode = "gpu" | "cpu";

/**
 * Supported reasoning effort levels for models with controllable thinking budgets
 * (e.g. Qwen4-35B-A3B via llama.cpp's `reasoning_effort` request parameter).
 */
export type ReasoningEffort = "off" | "low" | "high" | "xhigh";

/**
 * Runtime launch parameters passed to a {@link ModelAdapter.buildServerArgs}
 * implementation to construct bounded, offline-first `llama-server` CLI arguments.
 */
export interface ModelLaunchContext {
  /** Absolute or resolved filesystem path to the primary GGUF checkpoint. */
  modelPath: string;
  /** Optional path to an external PLE / n-gram GGUF shard (e.g. Qwen4-35B-A3B PLE table). */
  pleShardPath?: string;
  /** Optional path to a speculative-decoding draft GGUF model (e.g. dspark-Inkling-2-Mini). */
  draftModelPath?: string;
  /** Optional path to what the model learned in training, a LoRA adapter in GGUF form (`--lora`). */
  tuningPath?: string;
  /** Bounded KV context length in tokens (`-c`). */
  contextTokens: number;
  /** Bounded maximum generated output tokens (`-n`). */
  maxOutputTokens: number;
  /** Bounded CPU thread count (`-t`). */
  threads: number;
  /** Target execution backend (`"gpu"` or `"cpu"`). */
  executionMode: AdapterExecutionMode;
  /** Number of layers to offload when `executionMode === "gpu"` (forced to `0` on `"cpu"`). */
  gpuLayers: number;
  /** Whether to enable lazy SSD mmap streaming (`--lazy-mode on`) for large PLE tables. */
  useLazyPleSsd: boolean;
  /** Optional default reasoning effort level (`"off" | "low" | "high" | "xhigh"`). */
  reasoningEffort?: ReasoningEffort;
  /** Loopback bind address (typically `"127.0.0.1"`). */
  host: string;
  /** Loopback TCP port (`1..65535`). */
  port: number;
  /** Whether to enable prompt caching (`--cache-prompt` + `--cache-reuse 256`). Defaults to `true`. */
  cachePrompt?: boolean;
  /** Most memory, in MiB, for the prompts that were read before (`--cache-ram`). Without it the server takes up to 8 GiB. */
  cacheRamMib?: number;
}

/**
 * Default sampling parameters tuned for a specific model family.
 */
export interface SamplingDefaults {
  temperature: number;
  topP: number;
  topK?: number;
  minP?: number;
  repeatPenalty?: number;
  presencePenalty?: number;
  frequencyPenalty?: number;
}

export type ChatMessageRole = "system" | "user" | "assistant" | "tool";

/**
 * OpenAI-compatible tool call object as returned or replayed in chat messages.
 */
export interface RawOpenAiToolCall {
  id?: string;
  type?: string;
  function?: {
    name?: string;
    arguments?: string | Record<string, unknown>;
  };
  name?: string;
  arguments?: string | Record<string, unknown>;
}

/**
 * Single OpenAI-compatible chat message.
 */
export interface ChatMessage {
  role: ChatMessageRole;
  content: string | null;
  name?: string;
  tool_call_id?: string;
  tool_calls?: RawOpenAiToolCall[];
}

/**
 * OpenAI-compatible function tool schema passed to `/v1/chat/completions`.
 */
export interface ChatToolDefinition {
  type: "function";
  function: {
    name: string;
    description?: string;
    parameters?: Record<string, unknown>;
  };
}

export type ChatToolChoice =
  | "auto"
  | "none"
  | "required"
  | {
      type: "function";
      function: { name: string };
    };

/**
 * Input parameters for {@link ModelAdapter.buildChatPayload}.
 */
export interface ChatPayloadParams {
  /** Optional model identifier forwarded in the OpenAI request body. */
  model?: string;
  /** Ordered conversation messages including system, user, assistant, and tool turns. */
  messages: ChatMessage[];
  /** Optional declared function tools available to the model. */
  tools?: ChatToolDefinition[];
  /** Optional OpenAI `tool_choice` directive. */
  toolChoice?: ChatToolChoice;
  /** Optional per-request max output token cap (`max_tokens`). */
  maxTokens?: number;
  /** Sampling overrides (fall back to `adapter.samplingDefaults`). */
  temperature?: number;
  topP?: number;
  topK?: number;
  minP?: number;
  repeatPenalty?: number;
  presencePenalty?: number;
  frequencyPenalty?: number;
  /** Optional stop sequences. */
  stop?: string[];
  /** Whether to request server-sent event streaming. */
  stream?: boolean;
  /** Optional deterministic RNG seed. */
  seed?: number;
  /** Optional per-request reasoning effort (`"off" | "low" | "high" | "xhigh"`). */
  reasoningEffort?: ReasoningEffort;
  /**
   * Optional hint that this turn requests a fast structured tool call.
   * Adapters supporting `reasoning_effort` may default to `"off"` when no explicit
   * `reasoningEffort` is supplied.
   */
  structuredToolCall?: boolean;
  /** Additional template kwargs merged into `chat_template_kwargs`. */
  chatTemplateKwargs?: Record<string, unknown>;
}

/**
 * Normalized function/tool call extracted from either native OpenAI `message.tool_calls`
 * or an embedded fallback JSON / `<tool_call>` block in assistant text.
 */
export interface ParsedToolCall {
  /** Call identifier (native `id` or deterministic generated fallback `call_<n>`). */
  id: string;
  /** Invoked tool / function name. */
  name: string;
  /** Parsed JSON arguments object. */
  arguments: Record<string, unknown>;
  /** Raw JSON string representation of the arguments. */
  rawArguments: string;
  /** Origin of the parsed tool call. */
  source: "openai" | "embedded_json";
}

/**
 * Normalized token accounting reported by llama.cpp / OpenAI completion responses.
 */
export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  reasoningTokens?: number;
}

/**
 * Normalized chat completion output returned by every Cocoon {@link ModelAdapter}.
 */
export interface NormalizedChatResponse {
  /** Clean user-facing assistant text with thinking markup and extracted tool blocks stripped. */
  content: string;
  /** Separated model reasoning / thought trace, omitted when none was emitted. */
  reasoningContent?: string;
  /** Ordered list of parsed tool calls (native OpenAI and/or fallback embedded JSON). */
  toolCalls: ParsedToolCall[];
  /** Normalized finish reason (e.g. `"stop"`, `"tool_calls"`, `"length"`). */
  finishReason: string;
  /** Optional token usage statistics. */
  usage?: TokenUsage;
}

/**
 * Stable contract implemented by every Cocoon model family adapter.
 *
 * Adapters isolate model-specific `llama-server` flags (PLE shards, lazy SSD mmap,
 * speculative draft models, reasoning formats), localized EN/FR system prompts,
 * request payload construction, and response/tool-call normalization so core Cocoon
 * runtime code stays model-agnostic and community/fine-tuned GGUF checkpoints can
 * plug in through {@link ModelAdapterRegistry}.
 */
export interface ModelAdapter {
  /** Unique stable adapter identifier (e.g. `"nanbeige-4.3"`, `"inkling-2-mini"`, `"qwen4-35b-a3b"`). */
  readonly id: string;
  /** Canonical model family key (e.g. `"nanbeige4.3-3b"`, `"inkling-2-mini"`, `"qwen4-35b-a3b"`). */
  readonly family: string;
  /** Human-readable model display name (for Diagnostics/About views only). */
  readonly displayName: string;
  /** Whether this model family supports structured tool / function calling. */
  readonly supportsToolCalling: boolean;
  /** Whether this model family supports lazy SSD PLE shard loading (`--ple` + `--lazy-mode on`). */
  readonly supportsLazyPleSsd: boolean;
  /** Whether this model family supports per-request `reasoning_effort` levels. */
  readonly supportsReasoningEffort: boolean;
  /** Recommended sampling defaults for this model family. */
  readonly samplingDefaults: SamplingDefaults;

  /** Builds bounded, offline-first `llama-server` CLI arguments for this model family. */
  buildServerArgs(ctx: ModelLaunchContext): string[];

  /** Builds a localized EN/FR Cocoon system prompt preserving privacy and untrusted-data invariants. */
  buildSystemPrompt(locale: LocaleCode, extraInstructions?: string): string;

  /** Builds an OpenAI-compatible `/v1/chat/completions` JSON payload for this model family. */
  buildChatPayload(params: ChatPayloadParams): Record<string, unknown>;

  /** Normalizes a raw OpenAI-compatible completion response into clean text, reasoning, and tool calls. */
  normalizeCompletionResponse(rawOpenAiResponse: unknown): NormalizedChatResponse;
}

export type { LocaleCode };
