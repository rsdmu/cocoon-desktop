import type {
  HardwareOverrides,
  HardwareProfile,
  MemoryCheckResult,
} from "@cocoon/hardware";
import type {
  AdapterExecutionMode,
  ChatMessage,
  ChatMessageRole,
  ChatToolChoice,
  ChatToolDefinition,
  ParsedToolCall,
  RawOpenAiToolCall,
  ReasoningEffort,
  TokenUsage,
} from "@cocoon/model-adapters";
import type { LocaleCode, TierId } from "@cocoon/shared";

export type RuntimeExecutionMode = AdapterExecutionMode;

export type ToolDefinition = ChatToolDefinition;
export type ToolChoice = ChatToolChoice;

export type {
  ChatMessage,
  ChatMessageRole,
  ParsedToolCall,
  RawOpenAiToolCall,
  ReasoningEffort,
  TokenUsage,
};

/**
 * Configuration options for starting a local {@link InferenceRuntime} instance.
 * Decouples Cocoon UI, desktop main process, and task orchestration from engine internals.
 */
export interface RuntimeStartOptions {
  /** Preferred Cocoon tier (`small`, `medium`, `large`). Auto-detected when omitted. */
  tier?: TierId;
  /** Optional variant id inside `manifests/models.v1.json` (e.g. `"q4_k_m"`, `"gsq_rco_q2_k_xl"`). */
  variantId?: string;
  /** Explicit absolute or relative path to a primary GGUF checkpoint. */
  modelPath?: string;
  /** Optional path to an external PLE / n-gram GGUF shard (e.g. Qwen4-35B-A3B lazy SSD PLE). */
  pleShardPath?: string;
  /** Optional path to a speculative-decoding draft GGUF model (e.g. dspark-Inkling-2-Mini). */
  draftModelPath?: string;
  /** Optional path to the training of the model, loaded beside it. Defaults to `COCOON_TUNING_PATH`. Empty: none. */
  tuningPath?: string;
  /** Explicit `@cocoon/model-adapters` adapter id override (e.g. `"nanbeige-4.3"`, `"qwen4-35b-a3b"`). */
  adapterId?: string;
  /** Optional model family hint used to pick a fallback adapter when `adapterId` is omitted. */
  modelFamily?: string;
  /** Path to a versioned model manifest (`manifests/models.v1.json`). */
  manifestPath?: string;
  /** Packaged Electron `resourcesPath` used to resolve bundled binaries and models. */
  resourcesPath?: string;
  /** Optional directory holding staged or downloaded GGUF models. */
  modelsDir?: string;
  /** Optional Cocoon state directory holding `active-models.json` managed by `@cocoon/model-manager`. */
  stateDir?: string;
  /** Explicit inference engine binary path (overrides auto-discovery and env vars). */
  binaryPath?: string;
  /** Loopback bind address. Must remain loopback (`127.0.0.1` / `localhost` / `::1`). Defaults to `127.0.0.1`. */
  host?: string;
  /** Explicit loopback port, or omit to allocate an ephemeral port automatically. */
  port?: number;
  /** Requested KV context length cap in tokens (`-c`). Clamped safely to host RAM bounds. */
  contextTokens?: number;
  /** Requested maximum output tokens (`-n`). */
  maxOutputTokens?: number;
  /** Requested CPU thread count (`-t`). Bounded to leave OS headroom. */
  threads?: number;
  /** Requested GPU layer offload count (`-ngl`) when running in GPU mode. Defaults to 99. */
  gpuLayers?: number;
  /** Force strict CPU-only execution (`-ngl 0`), bypassing GPU/Metal offload. */
  forceCpu?: boolean;
  /** Explicitly toggle lazy SSD mmap streaming (`--lazy-mode on`) when a PLE shard is present. */
  useLazyPleSsd?: boolean;
  /** Default reasoning effort for adapters that support it (`off` | `low` | `high` | `xhigh`). */
  reasoningEffort?: ReasoningEffort;
  /** Enable KV prompt caching (`--cache-prompt --cache-reuse 256`). Defaults to `true`. */
  cachePrompt?: boolean;
  /** Maximum milliseconds to wait for the local server `/health` endpoint to return 200. */
  startupTimeoutMs?: number;
  /** Deterministic hardware overrides for cross-machine simulation and automated testing. */
  hardwareOverrides?: HardwareOverrides;
  /** Skip OS probe subprocesses when constructing hardware profile (testing helper). */
  skipHardwareHostProbes?: boolean;
  /** Refuse launch when a lazy PLE shard resides on non-SSD storage. Defaults to `false` (warns). */
  strictSsdForLazyPle?: boolean;
  /** Override pre-flight memory failure block (for diagnostics only; defaults to `false`). */
  allowMemoryFitOverride?: boolean;
  /** Custom environment map for binary/model resolution (defaults to `process.env`). */
  env?: NodeJS.ProcessEnv;
}

/**
 * Engine-agnostic chat completion request routed through an {@link InferenceRuntime}.
 */
export interface ChatCompletionRequest {
  /** Ordered conversation messages (`system`, `user`, `assistant`, `tool`). */
  messages: ChatMessage[];
  /** Optional UI locale (`en` | `fr`) used for default system prompts when needed. */
  locale?: LocaleCode;
  /** Optional declared OpenAI-compatible function tools. */
  tools?: ToolDefinition[];
  /** Optional OpenAI `tool_choice` directive (`auto`, `none`, `required`, or named tool). */
  toolChoice?: ToolChoice;
  /** Optional per-request max output token cap. */
  maxTokens?: number;
  /** Sampling parameter overrides (fall back to the active model adapter's defaults). */
  temperature?: number;
  topP?: number;
  topK?: number;
  minP?: number;
  repeatPenalty?: number;
  presencePenalty?: number;
  frequencyPenalty?: number;
  /** Optional stop sequences. */
  stop?: string[];
  /** Optional deterministic RNG seed. */
  seed?: number;
  /** Optional per-request reasoning effort (`off` | `low` | `high` | `xhigh`). */
  reasoningEffort?: ReasoningEffort;
  /** Hint that this request expects a fast structured tool invocation. */
  structuredToolCall?: boolean;
  /** Additional template kwargs forwarded in `chat_template_kwargs`. */
  chatTemplateKwargs?: Record<string, unknown>;
  /** The longest silence, in milliseconds, besides the time to read the messages. Without streaming, the whole answer counts as one silence. */
  timeoutMs?: number;
  /** Request live SSE streaming (`stream: true`). Automatically enabled when `onToken` or `onReasoningToken` is provided. */
  stream?: boolean;
  /** Live callback invoked for each streamed assistant content token delta. */
  onToken?: (delta: string, accumulated: string) => void;
  /** Live callback invoked for each streamed model reasoning token delta. */
  onReasoningToken?: (delta: string, accumulated: string) => void;
  /** Optional external AbortSignal for immediate task cancellation. */
  signal?: AbortSignal;
}

/**
 * Measured prompt evaluation, generation throughput, and latency telemetry.
 */
export interface ChatCompletionTimings {
  promptTokens: number;
  completionTokens: number;
  promptMs: number;
  predictedMs: number;
  promptTokensPerSecond: number;
  tokensPerSecond: number;
  ttftMs: number;
  totalDurationMs: number;
}

/**
 * Normalized completion result returned by any {@link InferenceRuntime}.
 */
export interface ChatCompletionResult {
  /** Clean user-facing assistant content with thinking markup and extracted tool JSON stripped. */
  content: string;
  /** Separated model reasoning / thought trace, omitted when none was emitted. */
  reasoningContent?: string;
  /** Ordered list of parsed tool calls (native OpenAI and/or embedded JSON fallback). */
  toolCalls: ParsedToolCall[];
  /** Normalized finish reason (e.g. `stop`, `tool_calls`, `length`). */
  finishReason: string;
  /** Token usage accounting reported by the engine. */
  usage?: TokenUsage;
  /** Real throughput and latency timings for this completion. */
  timings: ChatCompletionTimings;
  /** Model identifier or filename that served this completion. */
  model: string;
  /** `@cocoon/model-adapters` adapter id used to format and normalize this turn. */
  adapterId: string;
  /** Actual execution backend that served this completion (`gpu` or `cpu`). */
  executionMode: RuntimeExecutionMode;
  /** Optional raw engine JSON payload for debugging or advanced inspection. */
  rawResponse?: unknown;
}

export type RuntimeStatus = "stopped" | "starting" | "ready" | "error";

/**
 * Live runtime health, hardware pre-flight summary, CPU fallback state, and RSS footprint.
 */
export interface RuntimeHealth {
  status: RuntimeStatus;
  engine: string;
  engineVersion: string;
  pid: number | null;
  host: string | null;
  port: number | null;
  baseUrl: string | null;
  tier: TierId | null;
  variantId: string | null;
  modelPath: string | null;
  modelFilename: string | null;
  pleShardPath: string | null;
  adapterId: string | null;
  executionMode: RuntimeExecutionMode;
  requestedExecutionMode: RuntimeExecutionMode;
  cpuFallbackTriggered: boolean;
  cpuFallbackReason?: string;
  useLazyPleSsd: boolean;
  contextTokens: number;
  maxOutputTokens: number;
  threads: number;
  gpuLayers: number;
  startupLatencyMs: number | null;
  rssMemoryMb: number | null;
  hardware?: HardwareProfile;
  memoryCheck?: MemoryCheckResult;
  launchArgs: string[];
  warnings: string[];
  lastError?: string;
}

/**
 * Result of a single qualitative/functional compatibility probe inside {@link BenchmarkReport}.
 */
export interface BenchmarkCompatibilityCheck {
  passed: boolean;
  latencyMs: number;
  summary: string;
  details?: Record<string, unknown>;
}

/**
 * Complete pre-flight, performance, memory, and compatibility report emitted by `runRuntimeBenchmark`.
 */
export interface BenchmarkReport {
  timestamp: string;
  engine: string;
  engineVersion: string;
  modelPath: string;
  modelFilename: string;
  adapterId: string;
  tier: TierId | null;
  variantId: string | null;
  executionMode: RuntimeExecutionMode;
  cpuFallbackTriggered: boolean;
  useLazyPleSsd: boolean;
  hardware: HardwareProfile;
  memoryCheck: MemoryCheckResult;
  coldStartupMs: number;
  ttftMs: number;
  promptTokens: number;
  completionTokens: number;
  promptTokensPerSecond: number;
  tokensPerSecond: number;
  peakRssMb: number | null;
  checks: {
    frenchDrafting: BenchmarkCompatibilityCheck;
    structuredToolCalling: BenchmarkCompatibilityCheck;
  };
  overallPassed: boolean;
}

/**
 * Stable inference runtime abstraction decoupling Cocoon's desktop app, task coordinator,
 * and benchmark suite from any concrete local inference engine (`llama-server` today).
 */
export interface InferenceRuntime {
  readonly engineName: string;
  readonly engineVersion: string;

  /**
   * Resolves hardware/model, executes pre-flight memory checks, starts the local engine
   * on loopback, and resolves once healthy. Rejects if `stop()` is called before that.
   */
  start(options?: RuntimeStartOptions): Promise<RuntimeHealth>;

  /**
   * Cancels any in-flight completion and terminates the local engine cleanly (`SIGTERM` -> `SIGKILL`).
   */
  stop(): Promise<void>;

  /**
   * Probes live engine health and returns current status, RSS memory, and fallback metadata.
   */
  health(): Promise<RuntimeHealth>;

  /**
   * Executes a single local chat completion with optional tool schemas and cancellation support.
   */
  chatCompletion(request: ChatCompletionRequest): Promise<ChatCompletionResult>;

  /**
   * Executes a single local chat completion using live SSE token streaming (`stream: true`),
   * forwarding content and reasoning deltas as they arrive and returning the normalized result.
   */
  streamChatCompletion(request: ChatCompletionRequest): Promise<ChatCompletionResult>;

  /**
   * Immediately aborts the currently active completion request if one is in flight.
   */
  cancelActiveRequest(): boolean;

  /**
   * Returns `true` when the local runtime process is alive and ready to serve completions.
   */
  isRunning(): boolean;
}
