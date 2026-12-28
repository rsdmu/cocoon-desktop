import path from "node:path";
import {
  checkMemoryFit,
  detectHardware,
  type HardwareProfile,
  type MemoryCheckResult,
} from "@cocoon/hardware";
import {
  DEFAULT_GPU_LAYERS,
  defaultModelAdapterRegistry,
  type ModelAdapter,
  type ModelAdapterRegistry,
  type ModelLaunchContext,
} from "@cocoon/model-adapters";
import {
  computeBoundedThreads,
  computePromptCacheMib,
  computeRamSafeContextCap,
  MIN_CONTEXT_TOKENS,
} from "./runtimeGuard.js";
import type { RuntimeExecutionMode, RuntimeStartOptions } from "./runtimeInterface.js";
import { resolveRuntimeModel, type ResolvedModelSelection } from "./runtimeResolver.js";
import { resolveTuning } from "./tuning.js";
import { resolveLlamaServerBinary, type ResolvedLlamaServerBinary } from "./serverBinary.js";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);

/**
 * Thrown before launching `llama-server` when `@cocoon/hardware`'s pre-flight
 * RAM/storage check reports that the requested model variant cannot fit safely.
 */
export class MemoryPreflightError extends Error {
  public readonly hardware: HardwareProfile;
  public readonly memoryCheck: MemoryCheckResult;
  public readonly modelPath: string;

  constructor(
    modelPath: string,
    hardware: HardwareProfile,
    memoryCheck: MemoryCheckResult,
  ) {
    super(
      `Pre-flight memory/storage check failed for "${path.basename(modelPath)}": ` +
        (memoryCheck.blockingReason ?? "Insufficient memory or disk headroom."),
    );
    this.name = "MemoryPreflightError";
    this.modelPath = modelPath;
    this.hardware = hardware;
    this.memoryCheck = memoryCheck;
  }
}

export interface LlamaServerLaunchPlan {
  binary: ResolvedLlamaServerBinary;
  model: ResolvedModelSelection;
  adapter: ModelAdapter;
  hardware: HardwareProfile;
  memoryCheck: MemoryCheckResult;
  launchContext: ModelLaunchContext;
  args: string[];
  warnings: string[];
}

export function assertLoopbackHost(host: string): string {
  const trimmed = host.trim();
  if (!LOOPBACK_HOSTS.has(trimmed)) {
    throw new Error(
      `Refusing to bind llama-server to non-loopback host "${trimmed}". ` +
        `Cocoon requires loopback-only binding (${Array.from(LOOPBACK_HOSTS).join(", ")}).`,
    );
  }
  return trimmed;
}

export function ensureSafeServerArgs(args: string[], ctx: ModelLaunchContext): string[] {
  const finalArgs = [...args];

  // Guarantee lazy PLE SSD flags when a PLE shard is present and never emit --no-mmap.
  if (ctx.pleShardPath) {
    const hasPleFlag = finalArgs.includes("--ple") || finalArgs.includes("--shard");
    if (!hasPleFlag) {
      finalArgs.push("--ple", ctx.pleShardPath);
    }
    if (ctx.useLazyPleSsd && !finalArgs.includes("--lazy-mode")) {
      finalArgs.push("--lazy-mode", "on");
    }
    if (ctx.useLazyPleSsd && finalArgs.includes("--no-mmap")) {
      throw new Error(
        "Safety invariant violated: --no-mmap must never be enabled alongside lazy PLE SSD streaming.",
      );
    }
  }

  if (!finalArgs.includes("--offline")) {
    finalArgs.push("--offline");
  }
  if (!finalArgs.includes("--no-webui")) {
    finalArgs.push("--no-webui");
  }

  return finalArgs;
}

/**
 * Resolves binary, model, adapter, hardware pre-flight check, and exact `llama-server` CLI args
 * without spawning a process. Useful for dry-run inspection, diagnostics, and unit tests.
 */
export function buildLlamaServerLaunchPlan(
  options: RuntimeStartOptions = {},
  adapterRegistry: ModelAdapterRegistry = defaultModelAdapterRegistry,
  portOverride?: number,
): LlamaServerLaunchPlan {
  const env = options.env ?? process.env;
  const host = assertLoopbackHost(options.host ?? "127.0.0.1");
  const port = portOverride ?? options.port ?? 8080;

  const binary = resolveLlamaServerBinary({
    explicitPath: options.binaryPath,
    resourcesPath: options.resourcesPath,
    env,
  });

  // Initial hardware probe for model selection if needed.
  const initialHardware = detectHardware({
    targetDir: options.modelsDir ?? options.resourcesPath ?? process.cwd(),
    overrides: options.hardwareOverrides,
    skipHostProbes: options.skipHardwareHostProbes,
  });

  const model = resolveRuntimeModel({
    tier: options.tier,
    variantId: options.variantId,
    modelPath: options.modelPath,
    pleShardPath: options.pleShardPath,
    draftModelPath: options.draftModelPath,
    adapterId: options.adapterId,
    modelFamily: options.modelFamily,
    manifestPath: options.manifestPath,
    resourcesPath: options.resourcesPath,
    modelsDir: options.modelsDir,
    stateDir: options.stateDir,
    hardware: initialHardware,
    hardwareOverrides: options.hardwareOverrides,
    skipHardwareHostProbes: options.skipHardwareHostProbes,
    env,
  });

  // Re-probe storage specifically on the actual directory containing the resolved model file.
  const hardware = detectHardware({
    targetDir: path.dirname(model.modelPath),
    overrides: options.hardwareOverrides,
    skipHostProbes: options.skipHardwareHostProbes,
  });

  const memoryCheck = checkMemoryFit(hardware, model.variant, {
    alreadyInstalledOnDisk: true,
    strictSsdForLazyPle: options.strictSsdForLazyPle,
  });

  const adapter =
    (options.adapterId ? adapterRegistry.get(options.adapterId) : undefined) ??
    adapterRegistry.get(model.adapterId) ??
    adapterRegistry.resolveForFamily(model.modelFamily);

  const ramContextCap = computeRamSafeContextCap(model.tier, hardware.totalRamGb);
  let contextTokens = Math.min(model.defaultContextTokens, ramContextCap);
  if (typeof options.contextTokens === "number" && Number.isFinite(options.contextTokens)) {
    contextTokens = Math.min(contextTokens, Math.floor(options.contextTokens));
  }
  contextTokens = Math.max(MIN_CONTEXT_TOKENS, contextTokens);

  const halfContext = Math.max(256, Math.floor(contextTokens / 2));
  let maxOutputTokens = Math.min(model.maxOutputTokens, halfContext);
  if (
    typeof options.maxOutputTokens === "number" &&
    Number.isFinite(options.maxOutputTokens)
  ) {
    maxOutputTokens = Math.min(
      maxOutputTokens,
      Math.max(64, Math.floor(options.maxOutputTokens)),
    );
  }

  const boundedThreads = computeBoundedThreads(hardware.cpuCores);
  const threads =
    typeof options.threads === "number" && Number.isFinite(options.threads)
      ? Math.max(1, Math.min(boundedThreads, Math.floor(options.threads)))
      : boundedThreads;

  const executionMode: RuntimeExecutionMode =
    options.forceCpu === true
      ? "cpu"
      : memoryCheck.recommendedExecutionMode === "gpu"
        ? "gpu"
        : "cpu";

  const gpuLayers =
    executionMode === "cpu"
      ? 0
      : typeof options.gpuLayers === "number" && Number.isFinite(options.gpuLayers)
        ? Math.max(0, Math.floor(options.gpuLayers))
        : DEFAULT_GPU_LAYERS;

  const useLazyPleSsd = Boolean(
    model.pleShardPath &&
      (options.useLazyPleSsd ?? (model.useLazyPleSsd || adapter.supportsLazyPleSsd)),
  );

  const launchContext: ModelLaunchContext = {
    modelPath: model.modelPath,
    pleShardPath: model.pleShardPath,
    draftModelPath: model.draftModelPath,
    tuningPath: resolveTuning(options.tuningPath ?? env.COCOON_TUNING_PATH ?? model.tuningPath),
    contextTokens,
    maxOutputTokens,
    threads,
    executionMode,
    gpuLayers,
    useLazyPleSsd,
    reasoningEffort: options.reasoningEffort,
    host,
    port,
    cachePrompt: options.cachePrompt ?? true,
    cacheRamMib: computePromptCacheMib(hardware.totalRamGb),
  };

  const args = ensureSafeServerArgs(adapter.buildServerArgs(launchContext), launchContext);
  const warnings = [...model.warnings, ...memoryCheck.warnings];

  return {
    binary,
    model,
    adapter,
    hardware,
    memoryCheck,
    launchContext,
    args,
    warnings,
  };
}
