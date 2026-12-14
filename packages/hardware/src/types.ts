import type { PlatformId, TierId } from "@cocoon/shared";

/**
 * CPU instruction set extension flags relevant for local GGUF / llama.cpp inference.
 */
export interface IsaFlags {
  avx2: boolean;
  fma: boolean;
  f16c: boolean;
  neon: boolean;
}

/**
 * Supported local GPU acceleration backends.
 */
export type GpuBackend = "metal" | "cuda" | "vulkan" | "none";

/**
 * Detected GPU capabilities and memory architecture.
 */
export interface GpuInfo {
  available: boolean;
  backend: GpuBackend;
  name: string;
  vramGb: number;
  unifiedMemory: boolean;
}

/**
 * Detected storage capabilities for the target model directory.
 */
export interface StorageInfo {
  targetDir: string;
  freeDiskGb: number;
  isSsd: boolean;
  detectionMethod: string;
}

/**
 * Complete cross-platform hardware profile of the host machine.
 */
export interface HardwareProfile {
  platformId: PlatformId;
  osName: string;
  arch: string;
  totalRamGb: number;
  freeRamGb: number;
  cpuModel: string;
  cpuCores: number;
  isaFlags: IsaFlags;
  gpu: GpuInfo;
  storage: StorageInfo;
}

/**
 * Deterministic partial overrides for cross-machine simulation and testing.
 */
export interface HardwareOverrides {
  platformId?: PlatformId;
  osName?: string;
  arch?: string;
  totalRamGb?: number;
  freeRamGb?: number;
  cpuModel?: string;
  cpuCores?: number;
  isaFlags?: Partial<IsaFlags>;
  gpu?: Partial<GpuInfo>;
  storage?: Partial<StorageInfo>;
}

/**
 * Options for `detectHardware`.
 */
export interface DetectHardwareOptions {
  /** Directory inspected for free disk space and SSD status. Defaults to `os.homedir()`. */
  targetDir?: string;
  /** Deterministic overrides merged on top of host probes (or used standalone when `skipHostProbes` is true). */
  overrides?: HardwareOverrides;
  /** Skip subprocess/filesystem probes and construct from defaults + overrides (useful in deterministic tests). */
  skipHostProbes?: boolean;
  /** Timeout in milliseconds for individual OS probe commands. Defaults to 2500 ms. */
  probeTimeoutMs?: number;
}

/**
 * Result of checking whether a specific model variant fits safely on a machine.
 */
export interface MemoryCheckResult {
  fits: boolean;
  recommendedExecutionMode: "gpu" | "cpu";
  useLazyPleSsd: boolean;
  estimatedRamRequiredGb: number;
  availableHeadroomGb: number;
  warnings: string[];
  blockingReason?: string;
}

/**
 * Recommended tier, precision variant, execution mode, and rationale for a host.
 */
export interface TierRecommendation {
  tier: TierId;
  variantId: string;
  modelFamily: string;
  adapterId: string;
  quantization: string;
  upgradedPrecision: boolean;
  useLazyPleSsd: boolean;
  executionMode: "gpu" | "cpu";
  memoryCheck: MemoryCheckResult;
  rationale: string;
}

/**
 * Minimal file specification shape compatible with `manifests/models.v1.json`.
 */
export interface CatalogFileLike {
  role: string;
  filename: string;
  sizeBytes: number;
  lazyMmapSsd?: boolean;
}

/**
 * Minimal variant specification shape compatible with `manifests/models.v1.json`.
 */
export interface CatalogVariantLike {
  id: string;
  quantization: string;
  precisionRank: number;
  minSystemRamGb: number;
  estimatedRuntimeRamGb: number;
  requiresSsdForLazyPle?: boolean;
  files: CatalogFileLike[];
}

/**
 * Minimal tier entry shape compatible with `manifests/models.v1.json`.
 */
export interface CatalogTierEntryLike {
  id: TierId;
  labelEn?: string;
  labelFr?: string;
  minSystemRamGb: number;
  recommendedRamGb?: number;
  modelFamily: string;
  adapterId: string;
  defaultVariantId: string;
  cpuCapable?: boolean;
  supportsLazyPleSsd?: boolean;
  variants: CatalogVariantLike[];
}

/**
 * Manifest-compatible model catalog interface consumed by the hardware selector.
 */
export interface TierCatalogLike {
  schemaVersion?: string;
  manifestVersion?: string;
  tiers: Record<TierId, CatalogTierEntryLike>;
}

/**
 * Tunable safety options for `checkMemoryFit`.
 */
export interface MemoryCheckOptions {
  /** If true, model files are already present on disk so download/install space is not required. */
  alreadyInstalledOnDisk?: boolean;
  /** Extra free disk buffer in GiB required beyond total variant file sizes. Defaults to 1.5 GiB. */
  diskSafetyMarginGb?: number;
  /** Minimum OS RAM headroom in GiB beyond `estimatedRuntimeRamGb`. Defaults to 1.5 GiB. */
  minOsHeadroomGb?: number;
  /** If true, refuse launch when a lazy PLE shard would reside on non-SSD storage. Defaults to false (warns clearly). */
  strictSsdForLazyPle?: boolean;
}
