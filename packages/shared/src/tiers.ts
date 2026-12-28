import type { ModelTierSpec, TierId } from "./types.js";

/**
 * Official Cocoon Small (8 GB) / Medium (16 GB) / Large (24 GB+) GGUF tier defaults.
 * Authoritative versioned catalog with higher-precision upgrade ladders and fine-tuned
 * checkpoint slots lives in `manifests/models.v1.json` (managed by `@cocoon/model-manager`).
 *
 * All three tiers provide identical Cocoon features with Apache-2.0 local models:
 * - 8 GB  -> Nanbeige4.3-3B Q4_K_M (upgrades to Q6_K / Q8_0 when RAM permits)
 * - 16 GB -> Inkling-2-Mini GSQ-RCO Q2_K_XL (upgrades to IQ3_XXS / IQ3_S / UD-Q4_K_M)
 * - 24 GB+ -> Qwen4-35B-A3B GSQ-RCO IQ3_XXS + lazy SSD PLE loading (upgrades to IQ3_S / UD-IQ4_XS / UD-Q4_K_M)
 */
export const MODEL_TIERS: Record<TierId, ModelTierSpec> = {
  small: {
    id: "small",
    displayNameEn: "Small",
    displayNameFr: "Petit",
    targetRamGb: 8,
    defaultContextTokens: 8192,
    maxOutputTokens: 2048,
    modelFamily: "nanbeige4.3-3b",
    adapterId: "nanbeige-4.3",
    quantization: "Q4_K_M",
    modelRepo: "Nanbeige/Nanbeige4.3-3B-GGUF",
    modelRevision: "fe50591c889c2beeb957f0bc39a9bec23783846f",
    modelFilename: "Nanbeige4.3-3B-Q4_K_M.gguf",
    supportsLazyPleSsd: false,
    modelLicense: "Apache-2.0",
    modelSha256: "13e6af49c47760a4f05cb438ca6d0828ff351f937e9f3fd78ae87a54b23c67d8",
    modelSizeBytes: 2_793_675_360,
    estimatedDownloadBytes: {
      "macos-arm64": 3_120_000_000,
      "macos-x64": 3_100_000_000,
      "windows-x64": 3_140_000_000,
      "windows-arm64": 3_120_000_000,
      "linux-x64": 3_110_000_000,
      "linux-arm64": 3_100_000_000,
    },
    estimatedInstalledBytes: {
      "macos-arm64": 3_480_000_000,
      "macos-x64": 3_460_000_000,
      "windows-x64": 3_500_000_000,
      "windows-arm64": 3_480_000_000,
      "linux-x64": 3_460_000_000,
      "linux-arm64": 3_450_000_000,
    },
    cpuOnlyCapable: true,
    notesEn: "Fast everyday drafting, summaries, and office documents on 8 GB computers (upgrades to Q6_K/Q8_0 when extra RAM permits).",
    notesFr: "Rédaction rapide, résumés et documents bureautiques sur ordinateurs 8 Go (précision supérieure Q6_K/Q8_0 si la RAM le permet).",
  },
  medium: {
    id: "medium",
    displayNameEn: "Medium",
    displayNameFr: "Moyen",
    targetRamGb: 16,
    defaultContextTokens: 12288,
    maxOutputTokens: 3072,
    modelFamily: "inkling-2-mini",
    adapterId: "inkling-2-mini",
    quantization: "GSQ-RCO Q2_K_XL",
    modelRepo: "ISTA-DASLab/Inkling-2-Mini-GSQ-RCO-GGUF",
    modelRevision: "f0da1097633dd7c2f5733e4077cff861be122245",
    modelFilename: "Inkling-2-Mini-GSQ-RCO-Q2_K_XL.gguf",
    supportsLazyPleSsd: false,
    modelLicense: "Apache-2.0",
    modelSha256: "df264db473adf61660f1968726646a73599e295e882d6a120f675363bd8179e0",
    modelSizeBytes: 9_792_516_224,
    estimatedDownloadBytes: {
      "macos-arm64": 10_120_000_000,
      "macos-x64": 10_100_000_000,
      "windows-x64": 10_140_000_000,
      "windows-arm64": 10_120_000_000,
      "linux-x64": 10_110_000_000,
      "linux-arm64": 10_100_000_000,
    },
    estimatedInstalledBytes: {
      "macos-arm64": 10_480_000_000,
      "macos-x64": 10_460_000_000,
      "windows-x64": 10_500_000_000,
      "windows-arm64": 10_480_000_000,
      "linux-x64": 10_460_000_000,
      "linux-arm64": 10_450_000_000,
    },
    cpuOnlyCapable: true,
    notesEn: "Balanced 26.4B MoE reasoning for complex reports, multi-file search, and spreadsheets on 16 GB computers.",
    notesFr: "Raisonnement MoE 26,4B équilibré pour rapports complexes, recherche multi-fichiers et chiffriers sur 16 Go.",
  },
  large: {
    id: "large",
    displayNameEn: "Large",
    displayNameFr: "Grand",
    targetRamGb: 24,
    defaultContextTokens: 16384,
    maxOutputTokens: 4096,
    modelFamily: "qwen4-35b-a3b",
    adapterId: "qwen4-35b-a3b",
    quantization: "GSQ-RCO IQ3_XXS",
    modelRepo: "ISTA-DASLab/Qwen4-35B-A3B-GSQ-RCO-GGUF",
    modelRevision: "5ad37d0645bfce69cab202c1077fad1243e25bed",
    modelFilename: "Qwen4-35B-A3B-GSQ-RCO-IQ3_XXS-00001-of-00002.gguf",
    pleFilename: "Qwen4-35B-A3B-ngram-Q8_0.gguf",
    pleSha256: "537fac733dd303202d4d13e517fd27eb0726b4e6452a45ae6540fa5db067ba0e",
    pleSizeBytes: 21_760_487_616,
    supportsLazyPleSsd: true,
    modelLicense: "Apache-2.0",
    modelSha256: "6c9edd5ee7913f23bb57160408b0f9c7acf9d92354b84dcaba7bdbc0a0e5b033",
    modelSizeBytes: 15_537_914_144,
    estimatedDownloadBytes: {
      "macos-arm64": 37_630_000_000,
      "macos-x64": 37_610_000_000,
      "windows-x64": 37_650_000_000,
      "windows-arm64": 37_630_000_000,
      "linux-x64": 37_620_000_000,
      "linux-arm64": 37_610_000_000,
    },
    estimatedInstalledBytes: {
      "macos-arm64": 37_980_000_000,
      "macos-x64": 37_960_000_000,
      "windows-x64": 38_000_000_000,
      "windows-arm64": 37_980_000_000,
      "linux-x64": 37_960_000_000,
      "linux-arm64": 37_950_000_000,
    },
    cpuOnlyCapable: true,
    notesEn: "Flagship 35B-A3B local reasoning with lazy PLE SSD loading on 24 GB+ machines (upgrades to IQ3_S / UD-Q4_K_M on 32-48 GB+).",
    notesFr: "Raisonnement local phare 35B-A3B avec chargement PLE paresseux depuis SSD sur 24 Go+ (IQ3_S / UD-Q4_K_M sur 32-48 Go+).",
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
