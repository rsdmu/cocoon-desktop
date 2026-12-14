import os from "node:os";
import {
  BOUNDED_RUNTIME_LIMITS,
  MODEL_TIERS,
  type DiagnosticsInfo,
  type ModelTierSpec,
  type TierId,
} from "@cocoon/shared";

export type ExecutionMode = "cpu" | "auto_gpu";

export const GOOSE_RUNTIME_ENGINE = "goose-local-llamacpp";
export const GOOSE_RUNTIME_VERSION = "1.63.0";
export const LLAMA_SERVER_RUNTIME_ENGINE = "llama.cpp";
export const LLAMA_SERVER_RUNTIME_VERSION = "b13171";
export const MAX_LOADED_CONVERSATIONAL_MODELS = BOUNDED_RUNTIME_LIMITS.maxLoadedModels;
export const AUTO_GPU_LAYERS = 99;
export const CPU_ONLY_GPU_LAYERS = 0;
export const MIN_CONTEXT_TOKENS = 2048;
export const MIN_INFERENCE_THREADS = 2;
export const MAX_INFERENCE_THREADS = 8;
export const RESERVED_OS_CORES = 2;
export const DEFAULT_N_BATCH = 512;
export const LOW_RAM_N_BATCH = 256;

export interface HostHardwareProfile {
  platform: NodeJS.Platform;
  arch: string;
  totalRamGb: number;
  cpuCores: number;
  gpuAccelerationSupported: boolean;
}

export interface RuntimeGuardOptions {
  preferredExecutionMode?: ExecutionMode;
  requestedContextTokens?: number;
  requestedMaxOutputTokens?: number;
  gpuAvailableOverride?: boolean;
}

export interface BoundedRuntimeSettings {
  tier: TierId;
  modelSpec: ModelTierSpec;
  maxLoadedModels: 1;
  contextSize: number;
  maxOutputTokens: number;
  nThreads: number;
  executionMode: ExecutionMode;
  nGpuLayers: number;
  nBatch: number;
  enableThinking: false;
  warnings: string[];
}

export interface DiagnosticsBuildParams {
  appVersion: string;
  settings: BoundedRuntimeSettings;
  hardware?: HostHardwareProfile;
  modelLoaded: boolean;
  offlineMode?: boolean;
  approvedFolderCount?: number;
  runtimeEngine?: string;
  runtimeVersion?: string;
}

export class SingleModelInvariantError extends Error {
  public readonly activeModelPath: string;
  public readonly requestedModelPath: string;

  constructor(activeModelPath: string, requestedModelPath: string) {
    super(
      `Cocoon enforces maxLoadedModels=${MAX_LOADED_CONVERSATIONAL_MODELS}: ` +
        `cannot load "${requestedModelPath}" while "${activeModelPath}" is active.`,
    );
    this.name = "SingleModelInvariantError";
    this.activeModelPath = activeModelPath;
    this.requestedModelPath = requestedModelPath;
  }
}

/**
 * Enforces Cocoon's single conversational model invariant (maxLoadedModels = 1).
 * Tracks the currently active model path and active inference slot.
 */
export class SingleModelGuard {
  public readonly maxLoadedModels = MAX_LOADED_CONVERSATIONAL_MODELS;
  private activeModelPath: string | null = null;
  private persistentModelPath: string | null = null;
  private activeTaskCount = 0;

  public getActiveModelPath(): string | null {
    return this.activeModelPath ?? this.persistentModelPath;
  }

  public isBusy(): boolean {
    return this.activeTaskCount > 0;
  }

  public hasPersistentModel(): boolean {
    return this.persistentModelPath !== null;
  }

  public getLoadedModelCount(): number {
    return this.getActiveModelPath() ? 1 : 0;
  }

  /**
   * Claims the single loaded model slot. Rejects loading a different model while
   * another model is loaded, and rejects concurrent inference if already busy.
   */
  public acquire(modelPath: string, allowConcurrentSameModel = false): () => void {
    const current = this.getActiveModelPath();
    if (current !== null && current !== modelPath) {
      throw new SingleModelInvariantError(current, modelPath);
    }
    if (!allowConcurrentSameModel && this.activeTaskCount >= 1) {
      throw new Error(
        `An inference task is already active for "${current}". ` +
          "Cancel or await the active task before starting another.",
      );
    }
    this.activeModelPath = modelPath;
    this.activeTaskCount += 1;

    let released = false;
    return () => {
      if (released) {
        return;
      }
      released = true;
      this.activeTaskCount = Math.max(0, this.activeTaskCount - 1);
      if (this.activeTaskCount === 0) {
        this.activeModelPath = this.persistentModelPath;
      }
    };
  }

  /**
   * Reserves the single model slot for a long-lived server process (e.g., goose serve).
   */
  public bindPersistentModel(modelPath: string): void {
    const current = this.getActiveModelPath();
    if (current !== null && current !== modelPath) {
      throw new SingleModelInvariantError(current, modelPath);
    }
    this.persistentModelPath = modelPath;
    this.activeModelPath = modelPath;
  }

  public releasePersistentModel(modelPath?: string): void {
    if (!modelPath || this.persistentModelPath === modelPath) {
      this.persistentModelPath = null;
    }
    if (this.activeTaskCount === 0) {
      this.activeModelPath = this.persistentModelPath;
    }
  }
}

/**
 * Determines whether the host natively supports GPU offload (Apple Silicon Metal)
 * or an explicitly confirmed GPU accelerator.
 */
export function isDefaultGpuSupported(platform: NodeJS.Platform, arch: string): boolean {
  return platform === "darwin" && arch === "arm64";
}

/**
 * Inspects host OS, architecture, RAM (GB), and logical CPU cores.
 */
export function detectHostHardware(
  overrides: Partial<HostHardwareProfile> = {},
): HostHardwareProfile {
  const platform = overrides.platform ?? process.platform;
  const arch = overrides.arch ?? process.arch;
  const totalRamGb =
    overrides.totalRamGb ??
    Math.round((os.totalmem() / (1024 * 1024 * 1024)) * 10) / 10;
  const detectedCores = Math.max(1, os.cpus().length);
  const cpuCores = Math.max(1, Math.floor(overrides.cpuCores ?? detectedCores));
  const gpuAccelerationSupported =
    overrides.gpuAccelerationSupported ?? isDefaultGpuSupported(platform, arch);

  return {
    platform,
    arch,
    totalRamGb,
    cpuCores,
    gpuAccelerationSupported,
  };
}

/**
 * Computes bounded CPU thread count, reserving at least 2 cores for OS/UI on
 * multi-core machines and clamping to [2, 8] (or 1 on single-core hosts).
 */
export function computeBoundedThreads(cpuCores: number): number {
  const normalizedCores = Math.max(1, Math.floor(cpuCores));
  if (normalizedCores === 1) {
    return 1;
  }
  const availableForInference = normalizedCores - RESERVED_OS_CORES;
  return Math.max(
    MIN_INFERENCE_THREADS,
    Math.min(MAX_INFERENCE_THREADS, availableForInference),
  );
}

/**
 * Computes the RAM-safe ceiling on context tokens so KV cache + model weights
 * never starve the operating system or desktop UI.
 */
export function computeRamSafeContextCap(tier: TierId, totalRamGb: number): number {
  if (totalRamGb < 8) {
    return 4096;
  }
  if (totalRamGb < 12) {
    return tier === "small" ? 8192 : 4096;
  }
  if (totalRamGb < 24) {
    return tier === "large" ? 8192 : 12288;
  }
  return 16384;
}

/**
 * Recommends the best-fit Cocoon tier for the detected hardware RAM.
 */
export function recommendTierForHardware(hardware: HostHardwareProfile): TierId {
  if (hardware.totalRamGb >= 24) {
    return "large";
  }
  if (hardware.totalRamGb >= 14) {
    return "medium";
  }
  return "small";
}

/**
 * Computes bounded Goose local-inference settings for the given tier and host hardware.
 */
export function computeBoundedRuntimeSettings(
  tier: TierId,
  hardware: HostHardwareProfile = detectHostHardware(),
  options: RuntimeGuardOptions = {},
): BoundedRuntimeSettings {
  const modelSpec = MODEL_TIERS[tier];
  const warnings: string[] = [];

  if (hardware.totalRamGb < modelSpec.targetRamGb) {
    warnings.push(
      `Selected tier "${tier}" targets ${modelSpec.targetRamGb} GB RAM, ` +
        `but host reports ${hardware.totalRamGb} GB; applying tighter context bounds.`,
    );
  }

  const ramCap = computeRamSafeContextCap(tier, hardware.totalRamGb);
  let contextSize = Math.min(modelSpec.defaultContextTokens, ramCap);
  if (
    typeof options.requestedContextTokens === "number" &&
    Number.isFinite(options.requestedContextTokens)
  ) {
    contextSize = Math.min(contextSize, Math.floor(options.requestedContextTokens));
  }
  contextSize = Math.max(MIN_CONTEXT_TOKENS, contextSize);

  const halfContext = Math.max(512, Math.floor(contextSize / 2));
  let maxOutputTokens = Math.min(modelSpec.maxOutputTokens, halfContext);
  if (
    typeof options.requestedMaxOutputTokens === "number" &&
    Number.isFinite(options.requestedMaxOutputTokens)
  ) {
    maxOutputTokens = Math.min(
      maxOutputTokens,
      Math.max(64, Math.floor(options.requestedMaxOutputTokens)),
    );
  }

  const nThreads = computeBoundedThreads(hardware.cpuCores);
  const preferredMode: ExecutionMode =
    options.preferredExecutionMode ??
    (hardware.gpuAccelerationSupported ? "auto_gpu" : "cpu");
  const gpuAvailable =
    options.gpuAvailableOverride ?? hardware.gpuAccelerationSupported;

  let executionMode: ExecutionMode;
  let nGpuLayers: number;
  if (preferredMode === "auto_gpu" && gpuAvailable) {
    executionMode = "auto_gpu";
    nGpuLayers = AUTO_GPU_LAYERS;
  } else {
    executionMode = "cpu";
    nGpuLayers = CPU_ONLY_GPU_LAYERS;
    if (preferredMode === "auto_gpu" && !gpuAvailable) {
      warnings.push(
        `GPU offload requested on ${hardware.platform}/${hardware.arch}, ` +
          "but no supported GPU backend was detected; falling back cleanly to CPU mode.",
      );
    }
  }

  const nBatch = hardware.totalRamGb < 8 ? LOW_RAM_N_BATCH : DEFAULT_N_BATCH;

  return {
    tier,
    modelSpec,
    maxLoadedModels: MAX_LOADED_CONVERSATIONAL_MODELS,
    contextSize,
    maxOutputTokens,
    nThreads,
    executionMode,
    nGpuLayers,
    nBatch,
    enableThinking: false,
    warnings,
  };
}

/**
 * Builds the shared DiagnosticsInfo payload for UI & troubleshooting exports.
 */
export function buildDiagnosticsInfo(params: DiagnosticsBuildParams): DiagnosticsInfo {
  const hardware = params.hardware ?? detectHostHardware();
  return {
    appVersion: params.appVersion,
    tier: params.settings.tier,
    platform: hardware.platform,
    arch: hardware.arch,
    totalRamGb: hardware.totalRamGb,
    cpuCores: hardware.cpuCores,
    runtimeEngine: params.runtimeEngine ?? GOOSE_RUNTIME_ENGINE,
    runtimeVersion: params.runtimeVersion ?? GOOSE_RUNTIME_VERSION,
    modelFilename: params.settings.modelSpec.modelFilename,
    modelLicense: params.settings.modelSpec.modelLicense,
    modelLoaded: params.modelLoaded,
    executionMode: params.settings.executionMode,
    contextTokens: params.settings.contextSize,
    offlineMode: params.offlineMode ?? true,
    telemetryEnabled: false,
    approvedFolderCount: params.approvedFolderCount ?? 0,
  };
}
