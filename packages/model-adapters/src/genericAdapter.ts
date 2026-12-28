import { normalizeOpenAiCompletionResponse } from "./completionResponse.js";
import type {
  ChatPayloadParams,
  ModelAdapter,
  ModelLaunchContext,
  ReasoningEffort,
  SamplingDefaults,
} from "./types.js";

export const GENERIC_ADAPTER_ID = "generic-gguf";
export const GENERIC_FAMILY = "generic";
export const DEFAULT_GPU_LAYERS = 99;
export const DEFAULT_CACHE_REUSE_TOKENS = 256;

export interface CommonServerArgsOptions {
  readonly maxContextTokens?: number;
  readonly maxThreads?: number;
  readonly pleShardPath?: string;
  readonly lazyMode?: "on" | "off" | "auto";
  readonly draftModelPath?: string;
  readonly reasoningFormat?: "deepseek" | "none" | "deepseek-legacy";
  readonly reasoningEffortFlag?: ReasoningEffort;
}

export interface BuildPayloadOptions {
  /** As the template of the model names it. */
  readonly reasoningEffort?: ReasoningEffort | "none";
}

function normalizePositiveInt(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, Math.floor(value)));
}

function resolveGpuLayers(ctx: ModelLaunchContext): number {
  if (ctx.executionMode === "cpu") {
    return 0;
  }
  if (Number.isFinite(ctx.gpuLayers) && ctx.gpuLayers > 0) {
    return Math.floor(ctx.gpuLayers);
  }
  return DEFAULT_GPU_LAYERS;
}

/**
 * Constructs bounded, offline-first `llama-server` CLI arguments shared across Cocoon adapters.
 * Never emits `--no-mmap` when lazy PLE loading is enabled.
 */
export function buildCommonLlamaServerArgs(
  ctx: ModelLaunchContext,
  options: CommonServerArgsOptions = {},
): string[] {
  const modelPath = ctx.modelPath.trim();
  if (!modelPath) {
    throw new Error("ModelLaunchContext.modelPath must be a non-empty file path.");
  }

  const host = ctx.host.trim();
  if (!host) {
    throw new Error("ModelLaunchContext.host must be a non-empty bind address.");
  }

  const port = Math.floor(ctx.port);
  if (!Number.isFinite(ctx.port) || port < 1 || port > 65535) {
    throw new RangeError(`ModelLaunchContext.port must be between 1 and 65535 (got ${ctx.port}).`);
  }

  const maxCtx = options.maxContextTokens ?? 65536;
  const maxThreads = options.maxThreads ?? 32;
  const contextTokens = normalizePositiveInt(ctx.contextTokens, 512, maxCtx, 8192);
  const maxOutputTokens = normalizePositiveInt(ctx.maxOutputTokens, 64, contextTokens, 2048);
  const threads = normalizePositiveInt(ctx.threads, 1, maxThreads, 4);
  const gpuLayers = resolveGpuLayers(ctx);

  const args: string[] = ["-m", modelPath];

  const pleShardPath = options.pleShardPath?.trim();
  if (pleShardPath) {
    args.push("--ple", pleShardPath);
  }

  const draftModelPath = options.draftModelPath?.trim();
  if (draftModelPath) {
    args.push("--model-draft", draftModelPath, "-ngld", String(gpuLayers));
  }

  const tuningPath = ctx.tuningPath?.trim();
  if (tuningPath) {
    // The server reads a comma as the start of a second file, except between quotes.
    args.push("--lora", tuningPath.includes(",") ? `"${tuningPath.replaceAll('"', '""')}"` : tuningPath);
  }

  args.push(
    "--host",
    host,
    "--port",
    String(port),
    "-c",
    String(contextTokens),
    "-n",
    String(maxOutputTokens),
    "-t",
    String(threads),
    "-ngl",
    String(gpuLayers),
  );

  args.push("--parallel", "1", "--jinja");

  if (ctx.cachePrompt !== false) {
    args.push("--cache-prompt", "--cache-reuse", String(DEFAULT_CACHE_REUSE_TOKENS));
    if (ctx.cacheRamMib !== undefined) args.push("--cache-ram", String(Math.max(0, Math.floor(ctx.cacheRamMib))));
  } else {
    args.push("--no-cache-prompt");
  }

  args.push("--fit", "on", "--offline");

  if (options.lazyMode) {
    args.push("--lazy-mode", options.lazyMode);
  }

  if (options.reasoningFormat) {
    args.push("--reasoning-format", options.reasoningFormat);
    // Thoughts count in the room of the answer: they take half of it at most.
    if (options.reasoningFormat !== "none") args.push("--reasoning-budget", String(Math.floor(maxOutputTokens / 2)));
  }

  if (options.reasoningEffortFlag) {
    if (options.reasoningEffortFlag === "off") {
      args.push("--reasoning", "off");
    } else {
      args.push("--reasoning-effort", options.reasoningEffortFlag);
    }
  }

  args.push("--no-webui");
  return args;
}

/**
 * Builds an OpenAI-compatible `/v1/chat/completions` JSON request body.
 */
export function buildOpenAiChatPayload(
  params: ChatPayloadParams,
  defaults: SamplingDefaults,
  options: BuildPayloadOptions = {},
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    messages: params.messages,
    temperature: params.temperature ?? defaults.temperature,
    top_p: params.topP ?? defaults.topP,
    stream: params.stream ?? false,
  };

  if (params.model) {
    payload.model = params.model;
  }

  const topK = params.topK ?? defaults.topK;
  if (typeof topK === "number") {
    payload.top_k = topK;
  }

  const minP = params.minP ?? defaults.minP;
  if (typeof minP === "number") {
    payload.min_p = minP;
  }

  const repeatPenalty = params.repeatPenalty ?? defaults.repeatPenalty;
  if (typeof repeatPenalty === "number") {
    payload.repeat_penalty = repeatPenalty;
  }

  const presencePenalty = params.presencePenalty ?? defaults.presencePenalty;
  if (typeof presencePenalty === "number") {
    payload.presence_penalty = presencePenalty;
  }

  const frequencyPenalty = params.frequencyPenalty ?? defaults.frequencyPenalty;
  if (typeof frequencyPenalty === "number") {
    payload.frequency_penalty = frequencyPenalty;
  }

  if (typeof params.maxTokens === "number" && Number.isFinite(params.maxTokens)) {
    payload.max_tokens = Math.max(1, Math.floor(params.maxTokens));
  }

  if (params.tools && params.tools.length > 0) {
    payload.tools = params.tools;
    payload.tool_choice = params.toolChoice ?? "auto";
  } else if (params.toolChoice !== undefined) {
    payload.tool_choice = params.toolChoice;
  }

  if (params.stop && params.stop.length > 0) {
    payload.stop = params.stop;
  }

  if (typeof params.seed === "number" && Number.isFinite(params.seed)) {
    payload.seed = Math.floor(params.seed);
  }

  if (options.reasoningEffort) {
    payload.reasoning_effort = options.reasoningEffort;
  }

  if (params.chatTemplateKwargs && Object.keys(params.chatTemplateKwargs).length > 0) {
    payload.chat_template_kwargs = { ...params.chatTemplateKwargs };
  }

  return payload;
}

const GENERIC_SAMPLING_DEFAULTS: SamplingDefaults = {
  temperature: 0.6,
  topP: 0.95,
  topK: 40,
  minP: 0.05,
  repeatPenalty: 1.05,
};

/** Any other GGUF file, as a person with their own model gives it. */
export const genericAdapter: ModelAdapter = {
  id: GENERIC_ADAPTER_ID,
  family: GENERIC_FAMILY,
  supportsLazyPleSsd: false,
  buildServerArgs: (ctx) => buildCommonLlamaServerArgs(ctx, { draftModelPath: ctx.draftModelPath }),
  buildChatPayload: (params) => buildOpenAiChatPayload(params, GENERIC_SAMPLING_DEFAULTS),
  normalizeCompletionResponse: normalizeOpenAiCompletionResponse,
};
