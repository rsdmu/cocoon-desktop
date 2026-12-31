import type { ModelTierSpec, TierId } from "./types.js";

/** Cocoon Wing, Cocoon Silk, then Cocoon Leaf: where several would do, the larger one first. */
export const TIER_IDS: readonly TierId[] = ["large", "medium", "small"];

/** The file of each size, as Cocoon downloads it the first time. All versions, with their more precise files: `manifests/models.v1.json`. */
export const MODEL_TIERS: Record<TierId, ModelTierSpec> = {
  small: {
    id: "small",
    targetRamGb: 12,
    modelFamily: "gemma-4-e4b",
    adapterId: "gemma-4-e4b",
    quantization: "QAT Q4_0",
    modelFilename: "gemma-4-E4B-it-q4_0-exact.gguf",
    modelLicense: "Apache-2.0",
    modelSha256: "5462cc102b7d22c4748f9b8e82091f2ae064e10a45525151af6f9a7d0da7caf9",
    modelSizeBytes: 4_215_695_712,
    defaultContextTokens: 8192,
    maxOutputTokens: 2048,
  },
  medium: {
    id: "medium",
    targetRamGb: 16,
    defaultContextTokens: 12288,
    maxOutputTokens: 3072,
    modelFamily: "inkling-2-mini",
    adapterId: "inkling-2-mini",
    quantization: "GSQ-RCO Q2_K_XL",
    modelFilename: "Inkling-2-Mini-GSQ-RCO-Q2_K_XL.gguf",
    modelLicense: "Apache-2.0",
    modelSha256: "df264db473adf61660f1968726646a73599e295e882d6a120f675363bd8179e0",
    modelSizeBytes: 9_792_516_224,
  },
  large: {
    id: "large",
    targetRamGb: 24,
    defaultContextTokens: 16384,
    maxOutputTokens: 4096,
    modelFamily: "muse-glimmer-1.5",
    adapterId: "muse-glimmer-1.5",
    quantization: "GSQ-RCO IQ3_XXS",
    modelFilename: "Muse-Glimmer-1.5-30B-GSQ-RCO-IQ3_XXS.gguf",
    modelLicense: "Apache-2.0",
    modelSha256: "744d7b43e7b256047920671588dc3e6ad6fb23b99f5cc68e512cfc856c620762",
    modelSizeBytes: 12_627_774_976,
  },
};

/** The memory Cocoon asks for, as it is said and sold. */
export const LEAST_GB = 12;
/** What such a computer tells of it at least: its own parts keep some. The engine refuses under the same figure. */
export const LEAST_REPORTED_GB = 11.4;

export const BOUNDED_RUNTIME_LIMITS = {
  maxLoadedModels: 1,
  maxToolDescriptionChars: 12_000,
  /** Sixty pages of a scan are read in several minutes on a slow computer. */
  defaultToolTimeoutMs: 600_000,
} as const;
