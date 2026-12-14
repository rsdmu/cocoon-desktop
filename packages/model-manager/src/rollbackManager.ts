import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { TierId } from "@cocoon/shared";
import { computeFileSha256, verifyFileSha256 } from "./downloader.js";
import { assertPermissiveLicense, validateFineTunedCheckpointSpec } from "./manifestStore.js";
import {
  ChecksumMismatchError,
  ModelRollbackError,
  type ActiveModelState,
  type FineTunedCheckpointSpec,
  type InstalledModelFile,
  type InstalledModelRecord,
  type ModelFileSpec,
  type ModelRollbackRecord,
  type ModelRollbackResult,
  type ModelVariantSpec,
} from "./types.js";

const DEFAULT_MAX_ROLLBACK_ENTRIES = 10;

export interface ActivateVariantMetadata {
  modelFamily?: string;
  baseModel?: string;
  adapterId?: string;
  license?: string;
}

export interface RegisterCheckpointOptions {
  manifestVersion?: string;
  activate?: boolean;
}

export type LocalCheckpointFilesInput =
  | InstalledModelFile[]
  | Record<string, string>
  | string[];

function createEmptyState(): ActiveModelState {
  return {
    schemaVersion: "1.0.0",
    updatedAt: new Date().toISOString(),
    activeByTier: {},
    rollbackStack: {
      small: [],
      medium: [],
      large: [],
    },
  };
}

function normalizeState(raw: unknown): ActiveModelState {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return createEmptyState();
  }
  const obj = raw as Partial<ActiveModelState>;
  const stack = obj.rollbackStack ?? ({} as Partial<Record<TierId, ModelRollbackRecord[]>>);
  return {
    schemaVersion: "1.0.0",
    updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : new Date().toISOString(),
    activeByTier: obj.activeByTier && typeof obj.activeByTier === "object" ? { ...obj.activeByTier } : {},
    rollbackStack: {
      small: Array.isArray(stack.small) ? [...stack.small] : [],
      medium: Array.isArray(stack.medium) ? [...stack.medium] : [],
      large: Array.isArray(stack.large) ? [...stack.large] : [],
    },
  };
}

function resolveLocalFilePaths(
  expectedFiles: ModelFileSpec[],
  localFiles: LocalCheckpointFilesInput,
): Map<string, string> {
  const byFilename = new Map<string, string>();
  if (Array.isArray(localFiles)) {
    for (const item of localFiles) {
      if (typeof item === "string") {
        byFilename.set(path.basename(item), path.resolve(item));
      } else {
        byFilename.set(item.filename, path.resolve(item.path));
      }
    }
  } else {
    for (const [key, value] of Object.entries(localFiles)) {
      byFilename.set(key, path.resolve(value));
    }
  }

  for (const spec of expectedFiles) {
    if (!byFilename.has(spec.filename)) {
      throw new ModelRollbackError(
        `Missing required model file "${spec.filename}" (role=${spec.role}).`,
      );
    }
  }
  return byFilename;
}

async function verifyExpectedShards(
  expectedFiles: ModelFileSpec[],
  resolvedPaths: Map<string, string>,
): Promise<InstalledModelFile[]> {
  const verifiedFiles: InstalledModelFile[] = [];

  for (const spec of expectedFiles) {
    const filePath = resolvedPaths.get(spec.filename);
    if (!filePath) {
      throw new ModelRollbackError(`Missing required shard "${spec.filename}".`);
    }
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      throw new ModelRollbackError(
        `Model shard "${spec.filename}" does not exist on disk at ${filePath}.`,
      );
    }

    const expectedSha = spec.sha256.toLowerCase();
    const actualSha = await computeFileSha256(filePath);
    if (actualSha !== expectedSha) {
      throw new ChecksumMismatchError(filePath, expectedSha, actualSha);
    }

    const stat = fs.statSync(filePath);
    verifiedFiles.push({
      role: spec.role,
      filename: spec.filename,
      path: filePath,
      sizeBytes: stat.size,
      sha256: expectedSha,
      ...(spec.lazyMmapSsd !== undefined ? { lazyMmapSsd: spec.lazyMmapSsd } : {}),
    });
  }

  return verifiedFiles;
}

/**
 * Atomic registry tracking active local models and verified rollback history per tier,
 * persisted in `<stateDir>/active-models.json`.
 */
export class ModelRegistryStore {
  readonly stateDir: string;
  readonly stateFilePath: string;
  readonly maxRollbackEntries: number;

  constructor(stateDir: string, options: { maxRollbackEntries?: number } = {}) {
    this.stateDir = path.resolve(stateDir);
    this.stateFilePath = path.join(this.stateDir, "active-models.json");
    this.maxRollbackEntries = Math.max(1, options.maxRollbackEntries ?? DEFAULT_MAX_ROLLBACK_ENTRIES);
  }

  /**
   * Load the current persisted registry state (or return a clean initial state if absent).
   */
  loadState(): ActiveModelState {
    if (!fs.existsSync(this.stateFilePath)) {
      return createEmptyState();
    }
    let rawText: string;
    try {
      rawText = fs.readFileSync(this.stateFilePath, "utf-8");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new ModelRollbackError(`Unable to read model registry at ${this.stateFilePath}: ${msg}`);
    }
    try {
      return normalizeState(JSON.parse(rawText) as unknown);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new ModelRollbackError(`Corrupted JSON in model registry at ${this.stateFilePath}: ${msg}`);
    }
  }

  private saveStateAtomically(state: ActiveModelState): void {
    fs.mkdirSync(this.stateDir, { recursive: true });
    state.updatedAt = new Date().toISOString();
    const tmpPath = path.join(
      this.stateDir,
      `.active-models.${process.pid}.${crypto.randomUUID()}.tmp`,
    );
    const payload = `${JSON.stringify(state, null, 2)}\n`;
    try {
      fs.writeFileSync(tmpPath, payload, "utf-8");
      fs.renameSync(tmpPath, this.stateFilePath);
    } catch (err) {
      fs.rmSync(tmpPath, { force: true });
      const msg = err instanceof Error ? err.message : String(err);
      throw new ModelRollbackError(`Failed to atomically persist ${this.stateFilePath}: ${msg}`);
    }
  }

  /**
   * Return the currently active model record for a tier, or null if none is activated.
   */
  getActiveModel(tier: TierId): InstalledModelRecord | null {
    const state = this.loadState();
    return state.activeByTier[tier] ?? null;
  }

  /**
   * Return the rollback history stack for a tier (most recent previous model first).
   */
  getRollbackStack(tier: TierId): ModelRollbackRecord[] {
    const state = this.loadState();
    return [...(state.rollbackStack[tier] ?? [])];
  }

  private pushRollbackSnapshot(
    state: ActiveModelState,
    tier: TierId,
    previous: InstalledModelRecord,
    reason: string,
  ): void {
    const snapshot: ModelRollbackRecord = {
      rollbackId: `rb-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`,
      tier,
      replacedAt: new Date().toISOString(),
      reason,
      record: structuredClone(previous),
    };
    const nextStack = [snapshot, ...(state.rollbackStack[tier] ?? [])].slice(
      0,
      this.maxRollbackEntries,
    );
    state.rollbackStack[tier] = nextStack;
  }

  /**
   * Verify existence and SHA-256 of every shard in `variant`, snapshot any previous active
   * model onto the tier's rollback stack (up to 10 entries), and atomically flip the active pointer.
   */
  async activateVariant(
    tier: TierId,
    variant: ModelVariantSpec,
    installedFiles: InstalledModelFile[],
    manifestVersion: string,
    metadata: ActivateVariantMetadata = {},
  ): Promise<InstalledModelRecord> {
    if (!manifestVersion || manifestVersion.trim().length === 0) {
      throw new ModelRollbackError("manifestVersion must be a non-empty string.");
    }
    const license = assertPermissiveLicense(metadata.license ?? "Apache-2.0", "license");

    const fileMap = new Map<string, string>();
    for (const installed of installedFiles) {
      fileMap.set(installed.filename, path.resolve(installed.path));
    }
    for (const spec of variant.files) {
      if (!fileMap.has(spec.filename)) {
        throw new ModelRollbackError(
          `Cannot activate variant "${variant.id}": missing installed file "${spec.filename}".`,
        );
      }
    }

    const verifiedFiles = await verifyExpectedShards(variant.files, fileMap);

    const record: InstalledModelRecord = {
      tier,
      sourceKind: "manifest_variant",
      variantId: variant.id,
      manifestVersion: manifestVersion.trim(),
      modelFamily: metadata.modelFamily ?? variant.repo,
      baseModel: metadata.baseModel ?? variant.repo,
      adapterId: metadata.adapterId ?? tier,
      license,
      quantization: variant.quantization,
      requiresSsdForLazyPle:
        Boolean(variant.requiresSsdForLazyPle) ||
        verifiedFiles.some((file) => file.role === "ple_ssd" || file.lazyMmapSsd === true),
      files: verifiedFiles,
      activatedAt: new Date().toISOString(),
    };

    const state = this.loadState();
    const previous = state.activeByTier[tier];
    if (previous) {
      this.pushRollbackSnapshot(
        state,
        tier,
        previous,
        `Replaced by manifest variant ${variant.id} (${manifestVersion.trim()})`,
      );
    }
    state.activeByTier[tier] = record;
    this.saveStateAtomically(state);
    return record;
  }

  /**
   * Validate a fine-tuned checkpoint's provenance, permissive license, and local shard SHA-256s,
   * then activate it independently of Cocoon application releases.
   */
  async registerFineTunedCheckpoint(
    checkpointSpec: FineTunedCheckpointSpec,
    localFiles: LocalCheckpointFilesInput,
    options: RegisterCheckpointOptions = {},
  ): Promise<InstalledModelRecord> {
    const validated = validateFineTunedCheckpointSpec(checkpointSpec, "checkpointSpec");
    const resolvedPaths = resolveLocalFilePaths(validated.files, localFiles);
    const verifiedFiles = await verifyExpectedShards(validated.files, resolvedPaths);

    const record: InstalledModelRecord = {
      tier: validated.tier,
      sourceKind: "fine_tuned_checkpoint",
      variantId: validated.id,
      manifestVersion: options.manifestVersion ?? `checkpoint:${validated.checkpointVersion}`,
      modelFamily: validated.modelFamily,
      baseModel: validated.baseModel,
      adapterId: validated.adapterId,
      license: validated.license,
      quantization: validated.quantization,
      requiresSsdForLazyPle:
        Boolean(validated.requiresSsdForLazyPle) ||
        verifiedFiles.some((file) => file.role === "ple_ssd" || file.lazyMmapSsd === true),
      files: verifiedFiles,
      activatedAt: new Date().toISOString(),
      checkpointId: validated.id,
      checkpointVersion: validated.checkpointVersion,
    };

    if (options.activate === false) {
      return record;
    }

    const state = this.loadState();
    const previous = state.activeByTier[validated.tier];
    if (previous) {
      this.pushRollbackSnapshot(
        state,
        validated.tier,
        previous,
        `Replaced by fine-tuned checkpoint ${validated.id} (${validated.checkpointVersion})`,
      );
    }
    state.activeByTier[validated.tier] = record;
    this.saveStateAtomically(state);
    return record;
  }

  /**
   * Atomically restore the previous verified model/checkpoint for a tier after verifying
   * every restored shard on disk against its recorded SHA-256 digest.
   */
  async rollbackTier(tier: TierId): Promise<ModelRollbackResult> {
    const state = this.loadState();
    const stack = state.rollbackStack[tier] ?? [];
    if (stack.length === 0) {
      throw new ModelRollbackError(`No rollback history available for tier "${tier}".`);
    }

    const candidate = stack[0];
    if (!candidate.record.files || candidate.record.files.length === 0) {
      throw new ModelRollbackError(
        `Rollback entry ${candidate.rollbackId} for tier "${tier}" has no recorded model files.`,
      );
    }

    for (const file of candidate.record.files) {
      if (!fs.existsSync(file.path) || !fs.statSync(file.path).isFile()) {
        throw new ModelRollbackError(
          `Cannot roll back tier "${tier}": previous model file "${file.filename}" is missing at ${file.path}.`,
        );
      }
      const actualSha = await computeFileSha256(file.path);
      if (actualSha !== file.sha256.toLowerCase()) {
        throw new ChecksumMismatchError(file.path, file.sha256.toLowerCase(), actualSha);
      }
    }

    const previousActive = state.activeByTier[tier];
    state.rollbackStack[tier] = stack.slice(1);
    state.activeByTier[tier] = candidate.record;
    this.saveStateAtomically(state);

    return {
      restored: candidate.record,
      ...(previousActive ? { rolledBackFrom: previousActive } : {}),
      verifiedFiles: candidate.record.files.length,
    };
  }

  /**
   * Verify every shard of the currently active model for a tier on disk.
   */
  async verifyActiveTier(
    tier: TierId,
  ): Promise<{ ok: boolean; record: InstalledModelRecord | null; failedFiles: string[] }> {
    const record = this.getActiveModel(tier);
    if (!record) {
      return { ok: false, record: null, failedFiles: [] };
    }
    const failedFiles: string[] = [];
    for (const file of record.files) {
      const valid = await verifyFileSha256(file.path, file.sha256);
      if (!valid) {
        failedFiles.push(file.filename);
      }
    }
    return {
      ok: failedFiles.length === 0,
      record,
      failedFiles,
    };
  }
}
