import { LEAST_REPORTED_GB, BOUNDED_RUNTIME_LIMITS, type TierId } from "@cocoon/shared";

const MAX_LOADED_CONVERSATIONAL_MODELS = BOUNDED_RUNTIME_LIMITS.maxLoadedModels;
export const MIN_CONTEXT_TOKENS = 2048;
const MIN_INFERENCE_THREADS = 2;
const MAX_INFERENCE_THREADS = 8;
const RESERVED_OS_CORES = 2;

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
   * Reserves the single model slot for a long-lived server process.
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
 * How much memory the server may keep for the prompts it read before: an eighth of what the computer has beyond 8 GB.
 * Left to itself it takes up to 8 GiB, half of what a computer with 16 has.
 */
export function computePromptCacheMib(totalRamGb: number): number {
  return Math.min(8192, Math.max(256, Math.floor((totalRamGb - 8) * 128)));
}

/**
 * Computes the RAM-safe ceiling on context tokens so KV cache + model weights
 * never starve the operating system or desktop UI.
 */
export function computeRamSafeContextCap(tier: TierId, totalRamGb: number): number {
  if (totalRamGb < LEAST_REPORTED_GB) {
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
