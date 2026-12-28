import type { ModelTierSpec, TierId } from "./types.js";

/** Cocoon Max, then Cocoon: where both would do, the larger one first. */
export const TIER_IDS: readonly TierId[] = ["large", "medium"];

/** The file of each size, as Cocoon downloads it the first time. All versions, with their more precise files: `manifests/models.v1.json`. */
export const MODEL_TIERS: Record<TierId, ModelTierSpec> = {
  medium: {
    id: "medium",
    targetRamGb: 16,
    defaultContextTokens: 12288,
    maxOutputTokens: 3072,
    modelFamily: "inkling-2-mini",
    adapterId: "inkling-2-mini",
    quantization: "GSQ-RCO Q2_K_XL",
    modelFilename: "Inkling-2-Mini-GSQ-RCO-Q2_K_XL.gguf",
    supportsLazyPleSsd: false,
    modelLicense: "Apache-2.0",
    modelSha256: "df264db473adf61660f1968726646a73599e295e882d6a120f675363bd8179e0",
    modelSizeBytes: 9_792_516_224,
  },
  large: {
    id: "large",
    targetRamGb: 24,
    defaultContextTokens: 16384,
    maxOutputTokens: 4096,
    modelFamily: "qwen4-35b-a3b",
    adapterId: "qwen4-35b-a3b",
    quantization: "GSQ-RCO IQ3_XXS",
    modelFilename: "Qwen4-35B-A3B-GSQ-RCO-IQ3_XXS-00001-of-00002.gguf",
    pleFilename: "Qwen4-35B-A3B-ngram-Q8_0.gguf",
    pleSizeBytes: 21_760_487_616,
    supportsLazyPleSsd: true,
    modelLicense: "Apache-2.0",
    modelSha256: "6c9edd5ee7913f23bb57160408b0f9c7acf9d92354b84dcaba7bdbc0a0e5b033",
    modelSizeBytes: 15_537_914_144,
  },
};

/** The memory Cocoon asks for, as it is said and sold. */
export const LEAST_GB = 16;
/** What such a computer tells of it at least: its own parts keep some. The engine refuses under the same figure. */
export const LEAST_REPORTED_GB = 15.2;

export const BOUNDED_RUNTIME_LIMITS = {
  maxLoadedModels: 1,
  maxToolDescriptionChars: 12_000,
  /** Sixty pages of a scan are read in several minutes on a slow computer. */
  defaultToolTimeoutMs: 600_000,
} as const;
