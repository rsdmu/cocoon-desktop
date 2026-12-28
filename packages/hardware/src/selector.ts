import type { TierId } from "@cocoon/shared";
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
 * Real 8/16/24/32 GB machines lose ~2-6% of physical RAM to BIOS/UEFI/kernel/iGPU
 * reservations (e.g., an 8 GiB VM reports 7.75 GiB, a 16 GiB VM reports 15.61 GiB,
 * a 32 GiB VM reports 31.33 GiB). Apply a bounded firmware-reservation tolerance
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
 * and target disk space, including lazy PLE SSD requirements for Qwen4-35B-A3B.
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

function getTierCandidateOrder(
  hardware: HardwareProfile,
  manifest: TierCatalogLike,
  preferredTier?: TierId,
): { targetTier: TierId; order: TierId[] } {
  if (preferredTier) {
    if (preferredTier === "large") {
      return { targetTier: "large", order: ["large", "medium", "small"] };
    }
    if (preferredTier === "medium") {
      return { targetTier: "medium", order: ["medium", "small"] };
    }
    return { targetTier: "small", order: ["small"] };
  }

  const largeMin = effectiveMinSystemRamGb(manifest.tiers.large.minSystemRamGb);
  const mediumMin = effectiveMinSystemRamGb(manifest.tiers.medium.minSystemRamGb);
  if (hardware.totalRamGb >= largeMin) {
    return { targetTier: "large", order: ["large", "medium", "small"] };
  }
  if (hardware.totalRamGb >= mediumMin) {
    return { targetTier: "medium", order: ["medium", "small"] };
  }
  return { targetTier: "small", order: ["small"] };
}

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

function buildSelectionRationale(params: {
  tierEntry: CatalogTierEntryLike;
  variant: CatalogVariantLike;
  defaultVariant: CatalogVariantLike;
  upgradedPrecision: boolean;
  memoryCheck: MemoryCheckResult;
  hardware: HardwareProfile;
  targetTier: TierId;
  skippedTierReasons: string[];
}): string {
  const {
    tierEntry,
    variant,
    defaultVariant,
    upgradedPrecision,
    memoryCheck,
    hardware,
    targetTier,
    skippedTierReasons,
  } = params;

  const parts: string[] = [];

  if (!memoryCheck.fits) {
    parts.push(
      `Cannot safely fit any model tier on ${hardware.totalRamGb} GB RAM / ${hardware.storage.freeDiskGb} GB free disk.`,
    );
    if (memoryCheck.blockingReason) {
      parts.push(memoryCheck.blockingReason);
    }
    return parts.join(" ");
  }

  if (skippedTierReasons.length > 0 && tierEntry.id !== targetTier) {
    parts.push(
      `Downgraded from ${targetTier} to ${tierEntry.id} tier (${skippedTierReasons.join("; ")}).`,
    );
  }

  if (upgradedPrecision) {
    parts.push(
      `Selected ${tierEntry.id} tier (${tierEntry.modelFamily}) and upgraded precision from ${defaultVariant.quantization} to ${variant.quantization} for ${hardware.totalRamGb} GB RAM.`,
    );
  } else {
    parts.push(
      `Selected ${tierEntry.id} tier (${tierEntry.modelFamily} ${variant.quantization}) for ${hardware.totalRamGb} GB RAM.`,
    );
  }

  if (memoryCheck.useLazyPleSsd) {
    parts.push(
      hardware.storage.isSsd
        ? "Lazy SSD PLE loading enabled."
        : "Lazy PLE loading enabled on non-SSD storage (performance warning).",
    );
  }

  parts.push(
    memoryCheck.recommendedExecutionMode === "gpu"
      ? `GPU acceleration enabled (${hardware.gpu.backend}).`
      : "Running in CPU execution mode.",
  );

  return parts.join(" ");
}

/**
 * Automatically select the optimal Cocoon tier and highest safely fitting precision variant
 * for the detected hardware profile, with graceful downgrade when RAM or disk is constrained.
 */
export function selectTierAndVariant(
  hardware: HardwareProfile,
  manifest: TierCatalogLike,
  preferredTier?: TierId,
  options: MemoryCheckOptions = {},
): TierRecommendation {
  const { targetTier, order } = getTierCandidateOrder(hardware, manifest, preferredTier);
  const skippedTierReasons: string[] = [];

  for (const tierId of order) {
    const tierEntry = manifest.tiers[tierId];
    if (!tierEntry || tierEntry.variants.length === 0) {
      skippedTierReasons.push(`tier "${tierId}" has no configured variants`);
      continue;
    }

    const defaultVariant = resolveDefaultVariant(tierEntry);
    // What a model learned for Cocoon counts for more than its precision.
    const learned = (variant: CatalogVariantLike) => Number(variant.files.some((file) => file.role === "tuning"));
    const rankedVariants = [...tierEntry.variants].sort(
      (a, b) => learned(b) - learned(a) || b.precisionRank - a.precisionRank,
    );

    let defaultFailureReason: string | undefined;

    for (const variant of rankedVariants) {
      const memoryCheck = checkMemoryFit(hardware, variant, options);
      if (variant.id === defaultVariant.id && !memoryCheck.fits) {
        defaultFailureReason = memoryCheck.blockingReason;
      }
      if (!memoryCheck.fits) {
        continue;
      }

      const upgradedPrecision = variant.precisionRank > defaultVariant.precisionRank;
      const rationale = buildSelectionRationale({
        tierEntry,
        variant,
        defaultVariant,
        upgradedPrecision,
        memoryCheck,
        hardware,
        targetTier,
        skippedTierReasons,
      });

      return {
        tier: tierEntry.id,
        variantId: variant.id,
        modelFamily: tierEntry.modelFamily,
        adapterId: tierEntry.adapterId,
        quantization: variant.quantization,
        upgradedPrecision,
        useLazyPleSsd: memoryCheck.useLazyPleSsd,
        executionMode: memoryCheck.recommendedExecutionMode,
        memoryCheck,
        rationale,
      };
    }

    const fallbackCheck = checkMemoryFit(hardware, defaultVariant, options);
    skippedTierReasons.push(
      `${tierId} skipped: ${defaultFailureReason ?? fallbackCheck.blockingReason ?? "does not fit hardware constraints"}`,
    );
  }

  const smallEntry = manifest.tiers.small;
  const fallbackVariant = resolveDefaultVariant(smallEntry);
  const fallbackCheck = checkMemoryFit(hardware, fallbackVariant, options);
  const rationale = buildSelectionRationale({
    tierEntry: smallEntry,
    variant: fallbackVariant,
    defaultVariant: fallbackVariant,
    upgradedPrecision: false,
    memoryCheck: fallbackCheck,
    hardware,
    targetTier,
    skippedTierReasons,
  });

  return {
    tier: smallEntry.id,
    variantId: fallbackVariant.id,
    modelFamily: smallEntry.modelFamily,
    adapterId: smallEntry.adapterId,
    quantization: fallbackVariant.quantization,
    upgradedPrecision: false,
    useLazyPleSsd: fallbackCheck.useLazyPleSsd,
    executionMode: fallbackCheck.recommendedExecutionMode,
    memoryCheck: fallbackCheck,
    rationale,
  };
}
