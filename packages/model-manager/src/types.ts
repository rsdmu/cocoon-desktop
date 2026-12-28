import type { PlatformId, SetupFailure, TierId } from "@cocoon/shared";

/**
 * Functional role of an individual GGUF/model artifact shard.
 * `tuning`: what the model learned for Cocoon, loaded beside it. Another training has another file name.
 */
export type ModelFileRole = "model" | "ple_ssd" | "mmproj" | "tokenizer" | "tuning";

/**
 * Single verified file shard belonging to a model variant or fine-tuned checkpoint.
 */
export interface ModelFileSpec {
  role: ModelFileRole;
  filename: string;
  url: string;
  sizeBytes: number;
  sha256: string;
  lazyMmapSsd?: boolean;
}

/**
 * Precision/quantization variant inside a tier's upgrade ladder.
 */
export interface ModelVariantSpec {
  id: string;
  quantization: string;
  precisionRank: number;
  minSystemRamGb: number;
  estimatedRuntimeRamGb: number;
  requiresSsdForLazyPle?: boolean;
  repo: string;
  revision: string;
  files: ModelFileSpec[];
}

/**
 * Tier catalog entry in `manifests/models.v1.json`.
 */
export interface ModelTierEntry {
  id: TierId;
  labelEn: string;
  labelFr: string;
  minSystemRamGb: number;
  recommendedRamGb: number;
  modelFamily: string;
  adapterId: string;
  license: string;
  baseModel: string;
  defaultVariantId: string;
  defaultContextTokens: number;
  maxOutputTokens: number;
  cpuCapable: boolean;
  supportsLazyPleSsd: boolean;
  variants: ModelVariantSpec[];
}

/**
 * Independent fine-tuned checkpoint entry that can be registered and activated
 * without modifying the Cocoon desktop application binary.
 */
export interface FineTunedCheckpointSpec {
  id: string;
  name: string;
  tier: TierId;
  baseModel: string;
  modelFamily: string;
  adapterId: string;
  license: string;
  quantization: string;
  checkpointVersion: string;
  minSystemRamGb: number;
  estimatedRuntimeRamGb: number;
  requiresSsdForLazyPle?: boolean;
  createdAt?: string;
  notes?: string;
  files: ModelFileSpec[];
}

/**
 * Compatibility metadata for a versioned model manifest.
 */
export interface ManifestCompatibility {
  minAppVersion: string;
  minLlamaCppBuild: string;
  supportedPlatforms: PlatformId[];
}

/**
 * Root schema for `manifests/models.v1.json` and newer versioned model catalogs.
 */
export interface VersionedModelManifest {
  schemaVersion: string;
  manifestVersion: string;
  releasedAt: string;
  compatibility: ManifestCompatibility;
  tiers: Record<TierId, ModelTierEntry>;
  fineTunedCheckpoints: FineTunedCheckpointSpec[];
}

/**
 * Verified local file on disk belonging to an installed model record.
 */
export interface InstalledModelFile {
  role: ModelFileRole;
  filename: string;
  path: string;
  sizeBytes: number;
  sha256: string;
  lazyMmapSsd?: boolean;
}

/**
 * Active or historical verified model installation record persisted in `active-models.json`.
 */
export interface InstalledModelRecord {
  tier: TierId;
  sourceKind: "manifest_variant" | "fine_tuned_checkpoint";
  variantId: string;
  manifestVersion: string;
  modelFamily: string;
  baseModel: string;
  adapterId: string;
  license: string;
  quantization: string;
  requiresSsdForLazyPle: boolean;
  files: InstalledModelFile[];
  activatedAt: string;
  checkpointId?: string;
  checkpointVersion?: string;
}

/**
 * Snapshot of a previously active model pushed onto a tier's rollback stack.
 */
export interface ModelRollbackRecord {
  rollbackId: string;
  tier: TierId;
  replacedAt: string;
  reason: string;
  record: InstalledModelRecord;
}

/**
 * Atomic persisted state in `<stateDir>/active-models.json`.
 */
export interface ActiveModelState {
  schemaVersion: "1.0.0";
  updatedAt: string;
  activeByTier: Partial<Record<TierId, InstalledModelRecord>>;
  rollbackStack: Record<TierId, ModelRollbackRecord[]>;
}

/**
 * Streaming download and verification progress notification.
 */
export interface DownloadProgress {
  filename: string;
  role: ModelFileRole;
  bytesDownloaded: number;
  totalBytes: number;
  resumedFromBytes: number;
  percent: number;
  phase: "downloading" | "verifying" | "complete";
}

/**
 * Options for `downloadVerifiedFile` and `downloadVariant`.
 */
export interface DownloadOptions {
  /** Other folders where a file may already lie: the model that came with the installer. It is checked, and used from there. */
  alsoIn?: readonly string[];
  /** Per-request inactivity timeout in milliseconds. Defaults to 30000 ms. */
  timeoutMs?: number;
  /** Maximum HTTP redirects to follow. Defaults to 5. */
  maxRedirects?: number;
  /** Optional abort signal to cancel an in-flight download cleanly. */
  signal?: AbortSignal;
  /** Optional progress callback. */
  onProgress?: (progress: DownloadProgress) => void;
}

/**
 * Result returned by `ModelRegistryStore.rollbackTier`.
 */
export interface ModelRollbackResult {
  restored: InstalledModelRecord;
  rolledBackFrom?: InstalledModelRecord;
  verifiedFiles: number;
}

/**
 * Thrown when a versioned model manifest or override fails strict schema, SHA-256, or license validation.
 */
export class ManifestValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ManifestValidationError";
  }
}

/**
 * Thrown when a downloaded or installed file fails SHA-256 checksum verification.
 */
export class ChecksumMismatchError extends Error {
  readonly filePath: string;
  readonly expectedSha256: string;
  readonly actualSha256: string;

  constructor(filePath: string, expectedSha256: string, actualSha256: string) {
    super(
      `SHA-256 checksum mismatch for ${filePath}: expected ${expectedSha256}, got ${actualSha256}.`,
    );
    this.name = "ChecksumMismatchError";
    this.filePath = filePath;
    this.expectedSha256 = expectedSha256;
    this.actualSha256 = actualSha256;
  }
}

/**
 * Thrown when a file download fails due to network, HTTP status, path safety, or cancellation errors.
 */
export class ModelDownloadError extends Error {
  readonly statusCode?: number;
  readonly why: SetupFailure;

  constructor(message: string, statusCode?: number, why: SetupFailure = "other") {
    super(message);
    this.name = "ModelDownloadError";
    this.statusCode = statusCode;
    this.why = why;
  }
}

/** The reason of a failure, as a person can act on it. A full disk is known by the code of the system. */
export function failureOf(error: unknown): SetupFailure {
  if (error instanceof ChecksumMismatchError) return "damaged";
  if (error instanceof ModelDownloadError) return error.why;
  const code = error instanceof Error && "code" in error ? error.code : undefined;
  return code === "ENOSPC" || code === "EDQUOT" ? "space" : "other";
}

/**
 * Thrown when model activation or rollback cannot proceed safely.
 */
export class ModelRollbackError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ModelRollbackError";
  }
}
