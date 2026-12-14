export type {
  CatalogFileLike,
  CatalogTierEntryLike,
  CatalogVariantLike,
  DetectHardwareOptions,
  GpuBackend,
  GpuInfo,
  HardwareOverrides,
  HardwareProfile,
  IsaFlags,
  MemoryCheckOptions,
  MemoryCheckResult,
  StorageInfo,
  TierCatalogLike,
  TierRecommendation,
} from "./types.js";

export {
  detectHardware,
  parseLinuxCpuInfo,
  parseMacVmStatFreeBytes,
  parseNvidiaSmiOutput,
  resolvePlatformId,
} from "./detector.js";

export {
  checkMemoryFit,
  effectiveMinSystemRamGb,
  selectTierAndVariant,
} from "./selector.js";
