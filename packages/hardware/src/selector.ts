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
 * Real 12/16/24/32 GB machines lose ~2-6% of physical RAM to BIOS/UEFI/kernel/iGPU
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

const weightOf = (variant: CatalogVariantLike): number => round2(variant.files.reduce((sum, file) => sum + file.sizeBytes, 0) / BYTES_PER_GIB);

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

  const weightsGb = weightOf(variant);
  const requiredDiskGb = options.alreadyInstalledOnDisk
    ? INSTALLED_RUNTIME_DISK_BUFFER_GB
    : round2(weightsGb + diskSafetyMarginGb);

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
    blockingReasons.push(
      `Insufficient free disk space: ${variant.quantization} requires ${requiredDiskGb} GB free disk, but only ${hardware.storage.freeDiskGb} GB is available at ${hardware.storage.targetDir}.`,
    );
  }

  const recommendedExecutionMode = evaluateExecutionMode(
    hardware,
    variant,
    weightsGb,
    warnings,
  );

  const fits = blockingReasons.length === 0;
  return {
    fits,
    recommendedExecutionMode,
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
 * one is offered afterwards. Cocoon Leaf is for a computer with less memory than Cocoon Silk asks for, and for
 * no other unless it is asked for: a full disk never leads to it. When nothing fits, it is the last size tried, with the reason why not.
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
    executionMode: memoryCheck.recommendedExecutionMode,
    memoryCheck,
  });

  const little = hardware.totalRamGb < effectiveMinSystemRamGb(manifest.tiers.medium.minSystemRamGb);
  const wanted = preferredTier ?? (little ? "small" : holdsLarge(hardware) ? "large" : "medium");
  // Cocoon Wing that does not fit gives way to Cocoon Silk. No other size gives way.
  const tiers: readonly TierId[] = wanted === "large" ? ["large", "medium"] : [wanted];

  for (const tierId of tiers) {
    const tierEntry = manifest.tiers[tierId];
    const defaultVariant = resolveDefaultVariant(tierEntry);
    // What a model learned for Cocoon counts for more than its precision.
    const rank = (variant: CatalogVariantLike) => 2 * Number(variant.files.some((file) => file.role === "tuning")) + Number(variant === defaultVariant);
    for (const variant of [...tierEntry.variants].sort((a, b) => rank(b) - rank(a) || b.precisionRank - a.precisionRank)) {
      const memoryCheck = checkMemoryFit(hardware, variant, options);
      if (memoryCheck.fits) return recommend(tierEntry, variant, memoryCheck);
    }
  }

  const last = manifest.tiers[tiers[tiers.length - 1]!];
  const variant = resolveDefaultVariant(last);
  return recommend(last, variant, checkMemoryFit(hardware, variant, options));
}
