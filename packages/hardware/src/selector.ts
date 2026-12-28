import { TIER_IDS, type TierId } from "@cocoon/shared";
import type {
  CatalogTierEntryLike,
  CatalogVariantLike,
  HardwareProfile,
  MemoryCheckOptions,
  MemoryCheckResult,
  TierCatalogLike,
  TierRecommendation,
} from "./types.js";

const BYTES_PER_GIB = 1024 ** 3;
const DEFAULT_DISK_SAFETY_MARGIN_GB = 1.5;
const DEFAULT_MIN_OS_HEADROOM_GB = 1.5;
const INSTALLED_RUNTIME_DISK_BUFFER_GB = 0.5;

/**
 * Real 16/24/32 GB machines lose ~2-6% of physical RAM to BIOS/UEFI/kernel/iGPU
 * reservations (e.g., a 16 GiB VM reports 15.61 GiB, a 32 GiB VM reports 31.33 GiB). Apply a bounded firmware-reservation tolerance
 * (`min(1.0, max(0.5, nominalMinRamGb * 0.05))`) while still strictly enforcing
 * real OS headroom (`availableHeadroomGb >= minOsHeadroomGb`).
 */
export function effectiveMinSystemRamGb(nominalMinRamGb: number): number {
  const firmwareToleranceGb = Math.min(1.0, Math.max(0.5, round2(nominalMinRamGb * 0.05)));
  return round2(Math.max(0, nominalMinRamGb - firmwareToleranceGb));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function hasLazyPleShard(variant: CatalogVariantLike): boolean {
  return (
    Boolean(variant.requiresSsdForLazyPle) ||
    variant.files.some((file) => file.role === "ple_ssd" || file.lazyMmapSsd === true)
  );
}

function computeVariantDiskGb(variant: CatalogVariantLike): {
  totalFilesGb: number;
  activeWeightsGb: number;
  pleShardGb: number;
} {
  let totalBytes = 0;
  let activeBytes = 0;
  let pleBytes = 0;

  for (const file of variant.files) {
    totalBytes += file.sizeBytes;
    if (file.role === "ple_ssd" || file.lazyMmapSsd === true) {
      pleBytes += file.sizeBytes;
    } else {
      activeBytes += file.sizeBytes;
    }
  }

  return {
    totalFilesGb: round2(totalBytes / BYTES_PER_GIB),
    activeWeightsGb: round2(activeBytes / BYTES_PER_GIB),
    pleShardGb: round2(pleBytes / BYTES_PER_GIB),
  };
}

function evaluateExecutionMode(
  hardware: HardwareProfile,
  variant: CatalogVariantLike,
  activeWeightsGb: number,
  warnings: string[],
): "gpu" | "cpu" {
  const { gpu } = hardware;
  if (!gpu.available || gpu.backend === "none") {
    warnings.push("No supported GPU accelerator detected; falling back to CPU execution mode.");
    return "cpu";
  }

  if (gpu.unifiedMemory) {
    const minUnifiedThreshold = Math.max(1.5, activeWeightsGb * 0.5);
    if (gpu.vramGb > 0 && gpu.vramGb < minUnifiedThreshold) {
      warnings.push(
        `Unified GPU memory budget (${gpu.vramGb} GB on ${gpu.name}) is below safe threshold for ${variant.quantization}; falling back to CPU execution mode.`,
      );
      return "cpu";
    }
    return "gpu";
  }

  const minDiscreteOffloadGb = Math.max(2, activeWeightsGb * 0.6);
  if (gpu.vramGb < minDiscreteOffloadGb) {
    warnings.push(
      `Discrete GPU VRAM (${gpu.vramGb} GB on ${gpu.name}) is insufficient to offload ${variant.quantization} (~${activeWeightsGb} GB active weights); falling back to CPU execution mode.`,
    );
    return "cpu";
  }

  if (gpu.vramGb < activeWeightsGb * 1.05) {
    warnings.push(
      `Discrete GPU VRAM (${gpu.vramGb} GB on ${gpu.name}) is smaller than full active weights (~${activeWeightsGb} GB); partial GPU/CPU layer offload will be used.`,
    );
  }

  return "gpu";
}

/**
 * Verify whether a specific model variant can safely fit in system RAM, GPU/CPU budget,
 * and target disk space.
 */
export function checkMemoryFit(
  hardware: HardwareProfile,
  variant: CatalogVariantLike,
  options: MemoryCheckOptions = {},
): MemoryCheckResult {
  const warnings: string[] = [];
  const blockingReasons: string[] = [];

  const estimatedRamRequiredGb = round2(variant.estimatedRuntimeRamGb);
  const availableHeadroomGb = round2(hardware.totalRamGb - estimatedRamRequiredGb);
  const minOsHeadroomGb = options.minOsHeadroomGb ?? DEFAULT_MIN_OS_HEADROOM_GB;
  const diskSafetyMarginGb = options.diskSafetyMarginGb ?? DEFAULT_DISK_SAFETY_MARGIN_GB;

  const useLazyPleSsd = hasLazyPleShard(variant);
  const { totalFilesGb, activeWeightsGb, pleShardGb } = computeVariantDiskGb(variant);
  const requiredDiskGb = options.alreadyInstalledOnDisk
    ? INSTALLED_RUNTIME_DISK_BUFFER_GB
    : round2(totalFilesGb + diskSafetyMarginGb);

  if (hardware.totalRamGb < effectiveMinSystemRamGb(variant.minSystemRamGb)) {
    blockingReasons.push(
      `Insufficient system RAM: ${variant.quantization} requires at least ${variant.minSystemRamGb} GB RAM, host has ${hardware.totalRamGb} GB.`,
    );
  } else if (availableHeadroomGb < minOsHeadroomGb) {
    blockingReasons.push(
      `Insufficient RAM headroom: ${variant.quantization} requires ~${estimatedRamRequiredGb} GB RAM, leaving only ${availableHeadroomGb} GB headroom (minimum ${minOsHeadroomGb} GB needed for OS stability).`,
    );
  }

  if (hardware.storage.freeDiskGb < requiredDiskGb) {
    const pleNote =
      useLazyPleSsd && pleShardGb > 0
        ? ` (including ${pleShardGb} GB lazy PLE SSD shard)`
        : "";
    blockingReasons.push(
      `Insufficient free disk space: ${variant.quantization}${pleNote} requires ${requiredDiskGb} GB free disk, but only ${hardware.storage.freeDiskGb} GB is available at ${hardware.storage.targetDir}.`,
    );
  }

  if (useLazyPleSsd && !hardware.storage.isSsd) {
    const ssdWarning = `Lazy PLE SSD shard for ${variant.quantization} would reside on non-SSD storage (${hardware.storage.targetDir}); inference speed will be severely degraded. Move models to an SSD or choose the Medium tier.`;
    warnings.push(ssdWarning);
    if (options.strictSsdForLazyPle) {
      blockingReasons.push(
        `SSD required for lazy PLE shard: target directory ${hardware.storage.targetDir} is on non-SSD storage.`,
      );
    }
  }

  const recommendedExecutionMode = evaluateExecutionMode(
    hardware,
    variant,
    activeWeightsGb,
    warnings,
  );

  const fits = blockingReasons.length === 0;
  return {
    fits,
    recommendedExecutionMode,
    useLazyPleSsd,
    estimatedRamRequiredGb,
    availableHeadroomGb,
    warnings,
    ...(fits ? {} : { blockingReason: blockingReasons.join(" ") }),
  };
}

/** Max waits minutes for its first word without a fast graphics part, and of all computers Cocoon uses only that of these Macs. */
const holdsLarge = ({ platformId, cpuModel }: HardwareProfile): boolean => platformId === "macos-arm64" && /\b(?:Pro|Max|Ultra)\b/.test(cpuModel);

function resolveDefaultVariant(tierEntry: CatalogTierEntryLike): CatalogVariantLike {
  const byId = tierEntry.variants.find((variant) => variant.id === tierEntry.defaultVariantId);
  if (byId) {
    return byId;
  }
  const sortedAsc = [...tierEntry.variants].sort((a, b) => a.precisionRank - b.precisionRank);
  if (sortedAsc.length === 0) {
    throw new Error(`Model catalog tier "${tierEntry.id}" contains no variants.`);
  }
  return sortedAsc[0];
}

/**
 * The size for this computer, and its version. The first one installed is the one that was measured: a more precise
 * one is offered afterwards. Without room for either, it is Cocoon with the reason why not.
 */
export function selectTierAndVariant(
  hardware: HardwareProfile,
  manifest: TierCatalogLike,
  preferredTier?: TierId,
  options: MemoryCheckOptions = {},
): TierRecommendation {
  const recommend = (tierEntry: CatalogTierEntryLike, variant: CatalogVariantLike, memoryCheck: MemoryCheckResult): TierRecommendation => ({
    tier: tierEntry.id,
    variantId: variant.id,
    modelFamily: tierEntry.modelFamily,
    adapterId: tierEntry.adapterId,
    quantization: variant.quantization,
    useLazyPleSsd: memoryCheck.useLazyPleSsd,
    executionMode: memoryCheck.recommendedExecutionMode,
    memoryCheck,
  });

  for (const tierId of (preferredTier ?? (holdsLarge(hardware) ? "large" : "medium")) === "large" ? TIER_IDS : ["medium" as const]) {
    const tierEntry = manifest.tiers[tierId];
    const defaultVariant = resolveDefaultVariant(tierEntry);
    // What a model learned for Cocoon counts for more than its precision.
    const rank = (variant: CatalogVariantLike) => 2 * Number(variant.files.some((file) => file.role === "tuning")) + Number(variant === defaultVariant);
    for (const variant of [...tierEntry.variants].sort((a, b) => rank(b) - rank(a) || b.precisionRank - a.precisionRank)) {
      const memoryCheck = checkMemoryFit(hardware, variant, options);
      if (memoryCheck.fits) return recommend(tierEntry, variant, memoryCheck);
    }
  }

  const variant = resolveDefaultVariant(manifest.tiers.medium);
  return recommend(manifest.tiers.medium, variant, checkMemoryFit(hardware, variant, options));
}
