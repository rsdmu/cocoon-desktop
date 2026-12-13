import type { ModelTierSpec, TierId } from "./types.js";

/**
 * Official Cocoon Small / Medium / Large tier manifests.
 * All three tiers share identical features; only model capacity and hardware targets differ.
 * Models are Apache-2.0 Qwen3.5 GGUF Q4_K_M artifacts with pinned HuggingFace revisions and SHA-256 hashes.
 *
 * Unresolved alternatives (LookAtMyQuant custom builds, Inkling licence ambiguity) are
 * intentionally excluded from default bundled assets per Cocoon specification.
 */
export const MODEL_TIERS: Record<TierId, ModelTierSpec> = {
  small: {
    id: "small",
    displayNameEn: "Small",
    displayNameFr: "Petit",
    targetRamGb: 8,
    defaultContextTokens: 8192,
    maxOutputTokens: 2048,
    modelRepo: "unsloth/Qwen3.5-2B-GGUF",
    modelRevision: "f6d5376be1edb4d416d56da11e5397a961aca8ae",
    modelFilename: "Qwen3.5-2B-Q4_K_M.gguf",
    modelLicense: "Apache-2.0",
    modelSha256: "aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223",
    modelSizeBytes: 1_280_835_840,
    estimatedDownloadBytes: {
      "macos-arm64": 1_550_000_000,
      "windows-x64": 1_590_000_000,
    },
    estimatedInstalledBytes: {
      "macos-arm64": 1_850_000_000,
      "windows-x64": 1_900_000_000,
    },
    cpuOnlyCapable: true,
    notesEn: "Fast everyday drafting, summaries, and office documents on 8 GB laptops.",
    notesFr: "Rédaction rapide, résumés et documents bureautiques sur ordinateurs 8 Go.",
  },
  medium: {
    id: "medium",
    displayNameEn: "Medium",
    displayNameFr: "Moyen",
    targetRamGb: 16,
    defaultContextTokens: 12288,
    maxOutputTokens: 3072,
    modelRepo: "unsloth/Qwen3.5-4B-GGUF",
    modelRevision: "e87f176479d0855a907a41277aca2f8ee7a09523",
    modelFilename: "Qwen3.5-4B-Q4_K_M.gguf",
    modelLicense: "Apache-2.0",
    modelSha256: "00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4",
    modelSizeBytes: 2_740_937_888,
    estimatedDownloadBytes: {
      "macos-arm64": 3_010_000_000,
      "windows-x64": 3_050_000_000,
    },
    estimatedInstalledBytes: {
      "macos-arm64": 3_350_000_000,
      "windows-x64": 3_400_000_000,
    },
    cpuOnlyCapable: true,
    notesEn: "Balanced reasoning for complex reports, multi-file search, and spreadsheets on 16 GB computers.",
    notesFr: "Raisonnement équilibré pour rapports complexes, recherche multi-fichiers et feuilles de calcul sur 16 Go.",
  },
  large: {
    id: "large",
    displayNameEn: "Large",
    displayNameFr: "Grand",
    targetRamGb: 32,
    defaultContextTokens: 16384,
    maxOutputTokens: 4096,
    modelRepo: "unsloth/Qwen3.5-9B-GGUF",
    modelRevision: "3885219b6810b007914f3a7950a8d1b469d598a5",
    modelFilename: "Qwen3.5-9B-Q4_K_M.gguf",
    modelLicense: "Apache-2.0",
    modelSha256: "03b74727a860a56338e042c4420bb3f04b2fec5734175f4cb9fa853daf52b7e8",
    modelSizeBytes: 5_680_522_464,
    estimatedDownloadBytes: {
      "macos-arm64": 5_960_000_000,
      "windows-x64": 6_000_000_000,
    },
    estimatedInstalledBytes: {
      "macos-arm64": 6_350_000_000,
      "windows-x64": 6_400_000_000,
    },
    cpuOnlyCapable: true,
    notesEn: "Highest local reasoning quality for long documents and detailed analysis on 32 GB machines.",
    notesFr: "Meilleure qualité de raisonnement local pour longs documents et analyses détaillées sur 32 Go.",
  },
};

export const BOUNDED_RUNTIME_LIMITS = {
  maxLoadedModels: 1,
  maxToolDescriptionChars: 12_000,
  maxOcrPagesPerBatch: 10,
  maxConcurrentWritersPerFile: 1,
  maxSearchResultsPerQuery: 25,
  maxIndexedChunkChars: 1_200,
  defaultToolTimeoutMs: 120_000,
} as const;
