import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { PlatformId, TierId } from "@cocoon/shared";
import {
  ManifestValidationError,
  type FineTunedCheckpointSpec,
  type ManifestCompatibility,
  type ModelFileRole,
  type ModelFileSpec,
  type ModelTierEntry,
  type ModelVariantSpec,
  type VersionedModelManifest,
} from "./types.js";

const REQUIRED_TIERS: readonly TierId[] = ["small", "medium", "large"];
const VALID_PLATFORMS = new Set<PlatformId>([
  "macos-arm64",
  "macos-x64",
  "windows-x64",
  "windows-arm64",
  "linux-x64",
  "linux-arm64",
]);
const VALID_ROLES = new Set<ModelFileRole>(["model", "ple_ssd", "mmproj", "tokenizer", "tuning"]);
const VALID_URL_PROTOCOLS = new Set(["https:", "http:", "file:"]);
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/i;

/**
 * Permissive open-source SPDX license identifiers accepted by Cocoon's model catalog.
 */
export const ALLOWED_PERMISSIVE_LICENSES = new Set<string>([
  "apache-2.0",
  "mit",
  "bsd-2-clause",
  "bsd-3-clause",
  "isc",
  "cc0-1.0",
  "0bsd",
  "unlicense",
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireNonEmptyString(value: unknown, fieldPath: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new ManifestValidationError(`${fieldPath} must be a non-empty string.`);
  }
  return value.trim();
}

function requirePositiveNumber(value: unknown, fieldPath: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new ManifestValidationError(`${fieldPath} must be a finite positive number.`);
  }
  return value;
}

function requirePositiveInteger(value: unknown, fieldPath: string): number {
  const num = requirePositiveNumber(value, fieldPath);
  if (!Number.isInteger(num)) {
    throw new ManifestValidationError(`${fieldPath} must be a positive integer.`);
  }
  return num;
}

function requireBoolean(value: unknown, fieldPath: string): boolean {
  if (typeof value !== "boolean") {
    throw new ManifestValidationError(`${fieldPath} must be a boolean.`);
  }
  return value;
}

/**
 * Return true when `value` is a valid 64-character hexadecimal SHA-256 digest.
 */
export function isValidSha256(value: unknown): value is string {
  return typeof value === "string" && SHA256_HEX_RE.test(value.trim());
}

/**
 * Validate that a license identifier is an approved permissive open-source license
 * (Apache-2.0, MIT, BSD-2/3-Clause, ISC, CC0-1.0, 0BSD, Unlicense).
 */
export function assertPermissiveLicense(license: unknown, fieldPath = "license"): string {
  const normalized = requireNonEmptyString(license, fieldPath);
  if (!ALLOWED_PERMISSIVE_LICENSES.has(normalized.toLowerCase())) {
    throw new ManifestValidationError(
      `${fieldPath} "${normalized}" is not an allowed permissive open-source license (allowed: Apache-2.0, MIT, BSD-2-Clause, BSD-3-Clause, ISC, CC0-1.0, 0BSD, Unlicense).`,
    );
  }
  return normalized;
}

/**
 * Validate that a model filename is a safe single basename without path traversal.
 */
export function assertSafeFilename(filename: unknown, fieldPath: string): string {
  const name = requireNonEmptyString(filename, fieldPath);
  if (
    name === "." ||
    name === ".." ||
    name.includes("/") ||
    name.includes("\\") ||
    name.includes("\0") ||
    name.includes("..")
  ) {
    throw new ManifestValidationError(`${fieldPath} "${name}" contains unsafe path characters.`);
  }
  return name;
}

function validateFileSpec(raw: unknown, fieldPath: string): ModelFileSpec {
  if (!isPlainObject(raw)) {
    throw new ManifestValidationError(`${fieldPath} must be an object.`);
  }
  const roleRaw = requireNonEmptyString(raw.role, `${fieldPath}.role`);
  if (!VALID_ROLES.has(roleRaw as ModelFileRole)) {
    throw new ManifestValidationError(
      `${fieldPath}.role "${roleRaw}" is invalid (expected model | ple_ssd | mmproj | tokenizer | tuning).`,
    );
  }
  const filename = assertSafeFilename(raw.filename, `${fieldPath}.filename`);
  const url = requireNonEmptyString(raw.url, `${fieldPath}.url`);
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw new ManifestValidationError(`${fieldPath}.url "${url}" is not a valid URL.`);
  }
  if (!VALID_URL_PROTOCOLS.has(parsedUrl.protocol)) {
    throw new ManifestValidationError(
      `${fieldPath}.url protocol "${parsedUrl.protocol}" is not permitted (expected https:, http:, or file:).`,
    );
  }

  const sizeBytes = requirePositiveInteger(raw.sizeBytes, `${fieldPath}.sizeBytes`);
  const sha256Raw = requireNonEmptyString(raw.sha256, `${fieldPath}.sha256`);
  if (!isValidSha256(sha256Raw)) {
    throw new ManifestValidationError(
      `${fieldPath}.sha256 "${sha256Raw}" must be a valid 64-character hexadecimal SHA-256 digest.`,
    );
  }

  const fileSpec: ModelFileSpec = {
    role: roleRaw as ModelFileRole,
    filename,
    url,
    sizeBytes,
    sha256: sha256Raw.toLowerCase(),
  };

  if (raw.lazyMmapSsd !== undefined) {
    fileSpec.lazyMmapSsd = requireBoolean(raw.lazyMmapSsd, `${fieldPath}.lazyMmapSsd`);
  }

  return fileSpec;
}

function validateFileList(rawFiles: unknown, fieldPath: string): ModelFileSpec[] {
  if (!Array.isArray(rawFiles) || rawFiles.length === 0) {
    throw new ManifestValidationError(`${fieldPath} must be a non-empty array.`);
  }
  const seenNames = new Set<string>();
  const files = rawFiles.map((entry, idx) => {
    const validated = validateFileSpec(entry, `${fieldPath}[${idx}]`);
    if (seenNames.has(validated.filename)) {
      throw new ManifestValidationError(
        `${fieldPath} contains duplicate filename "${validated.filename}".`,
      );
    }
    seenNames.add(validated.filename);
    return validated;
  });

  if (!files.some((file) => file.role === "model")) {
    throw new ManifestValidationError(`${fieldPath} must include at least one file with role "model".`);
  }
  if (files.filter((file) => file.role === "tuning").length > 1) {
    throw new ManifestValidationError(`${fieldPath} can include one file with role "tuning".`);
  }
  return files;
}

function validateVariantSpec(raw: unknown, fieldPath: string): ModelVariantSpec {
  if (!isPlainObject(raw)) {
    throw new ManifestValidationError(`${fieldPath} must be an object.`);
  }
  const variant: ModelVariantSpec = {
    id: requireNonEmptyString(raw.id, `${fieldPath}.id`),
    quantization: requireNonEmptyString(raw.quantization, `${fieldPath}.quantization`),
    precisionRank: requirePositiveInteger(raw.precisionRank, `${fieldPath}.precisionRank`),
    minSystemRamGb: requirePositiveNumber(raw.minSystemRamGb, `${fieldPath}.minSystemRamGb`),
    estimatedRuntimeRamGb: requirePositiveNumber(
      raw.estimatedRuntimeRamGb,
      `${fieldPath}.estimatedRuntimeRamGb`,
    ),
    repo: requireNonEmptyString(raw.repo, `${fieldPath}.repo`),
    revision: requireNonEmptyString(raw.revision, `${fieldPath}.revision`),
    files: validateFileList(raw.files, `${fieldPath}.files`),
  };

  if (raw.requiresSsdForLazyPle !== undefined) {
    variant.requiresSsdForLazyPle = requireBoolean(
      raw.requiresSsdForLazyPle,
      `${fieldPath}.requiresSsdForLazyPle`,
    );
  }
  return variant;
}

function validateTierEntry(raw: unknown, expectedTier: TierId): ModelTierEntry {
  const fieldPath = `tiers.${expectedTier}`;
  if (!isPlainObject(raw)) {
    throw new ManifestValidationError(`${fieldPath} must be an object.`);
  }
  const id = requireNonEmptyString(raw.id, `${fieldPath}.id`);
  if (id !== expectedTier) {
    throw new ManifestValidationError(`${fieldPath}.id must match "${expectedTier}", got "${id}".`);
  }

  if (!Array.isArray(raw.variants) || raw.variants.length === 0) {
    throw new ManifestValidationError(`${fieldPath}.variants must be a non-empty array.`);
  }

  const seenVariantIds = new Set<string>();
  const variants = raw.variants.map((entry, idx) => {
    const validated = validateVariantSpec(entry, `${fieldPath}.variants[${idx}]`);
    if (seenVariantIds.has(validated.id)) {
      throw new ManifestValidationError(
        `${fieldPath}.variants contains duplicate variant id "${validated.id}".`,
      );
    }
    seenVariantIds.add(validated.id);
    return validated;
  });

  const defaultVariantId = requireNonEmptyString(raw.defaultVariantId, `${fieldPath}.defaultVariantId`);
  if (!seenVariantIds.has(defaultVariantId)) {
    throw new ManifestValidationError(
      `${fieldPath}.defaultVariantId "${defaultVariantId}" does not match any variant in ${fieldPath}.variants.`,
    );
  }

  return {
    id: expectedTier,
    labelEn: requireNonEmptyString(raw.labelEn, `${fieldPath}.labelEn`),
    labelFr: requireNonEmptyString(raw.labelFr, `${fieldPath}.labelFr`),
    minSystemRamGb: requirePositiveNumber(raw.minSystemRamGb, `${fieldPath}.minSystemRamGb`),
    recommendedRamGb: requirePositiveNumber(raw.recommendedRamGb, `${fieldPath}.recommendedRamGb`),
    modelFamily: requireNonEmptyString(raw.modelFamily, `${fieldPath}.modelFamily`),
    adapterId: requireNonEmptyString(raw.adapterId, `${fieldPath}.adapterId`),
    license: assertPermissiveLicense(raw.license, `${fieldPath}.license`),
    baseModel: requireNonEmptyString(raw.baseModel, `${fieldPath}.baseModel`),
    defaultVariantId,
    defaultContextTokens: requirePositiveInteger(
      raw.defaultContextTokens,
      `${fieldPath}.defaultContextTokens`,
    ),
    maxOutputTokens: requirePositiveInteger(raw.maxOutputTokens, `${fieldPath}.maxOutputTokens`),
    cpuCapable: requireBoolean(raw.cpuCapable, `${fieldPath}.cpuCapable`),
    supportsLazyPleSsd: requireBoolean(raw.supportsLazyPleSsd, `${fieldPath}.supportsLazyPleSsd`),
    variants,
  };
}

/**
 * Strictly validate a fine-tuned checkpoint specification (provenance, permissive license, SHA-256).
 */
export function validateFineTunedCheckpointSpec(
  raw: unknown,
  fieldPath = "fineTunedCheckpoint",
): FineTunedCheckpointSpec {
  if (!isPlainObject(raw)) {
    throw new ManifestValidationError(`${fieldPath} must be an object.`);
  }
  const tierRaw = requireNonEmptyString(raw.tier, `${fieldPath}.tier`);
  if (!REQUIRED_TIERS.includes(tierRaw as TierId)) {
    throw new ManifestValidationError(
      `${fieldPath}.tier "${tierRaw}" is invalid (expected small | medium | large).`,
    );
  }

  const checkpoint: FineTunedCheckpointSpec = {
    id: requireNonEmptyString(raw.id, `${fieldPath}.id`),
    name: requireNonEmptyString(raw.name, `${fieldPath}.name`),
    tier: tierRaw as TierId,
    baseModel: requireNonEmptyString(raw.baseModel, `${fieldPath}.baseModel`),
    modelFamily: requireNonEmptyString(raw.modelFamily, `${fieldPath}.modelFamily`),
    adapterId: requireNonEmptyString(raw.adapterId, `${fieldPath}.adapterId`),
    license: assertPermissiveLicense(raw.license, `${fieldPath}.license`),
    quantization: requireNonEmptyString(raw.quantization, `${fieldPath}.quantization`),
    checkpointVersion: requireNonEmptyString(raw.checkpointVersion, `${fieldPath}.checkpointVersion`),
    minSystemRamGb: requirePositiveNumber(raw.minSystemRamGb, `${fieldPath}.minSystemRamGb`),
    estimatedRuntimeRamGb: requirePositiveNumber(
      raw.estimatedRuntimeRamGb,
      `${fieldPath}.estimatedRuntimeRamGb`,
    ),
    files: validateFileList(raw.files, `${fieldPath}.files`),
  };

  if (raw.requiresSsdForLazyPle !== undefined) {
    checkpoint.requiresSsdForLazyPle = requireBoolean(
      raw.requiresSsdForLazyPle,
      `${fieldPath}.requiresSsdForLazyPle`,
    );
  }
  if (raw.createdAt !== undefined) {
    const createdAt = requireNonEmptyString(raw.createdAt, `${fieldPath}.createdAt`);
    if (Number.isNaN(Date.parse(createdAt))) {
      throw new ManifestValidationError(`${fieldPath}.createdAt must be a valid ISO timestamp.`);
    }
    checkpoint.createdAt = createdAt;
  }
  if (raw.notes !== undefined) {
    if (typeof raw.notes !== "string") {
      throw new ManifestValidationError(`${fieldPath}.notes must be a string.`);
    }
    checkpoint.notes = raw.notes;
  }

  return checkpoint;
}

function validateCompatibility(raw: unknown): ManifestCompatibility {
  if (!isPlainObject(raw)) {
    throw new ManifestValidationError("compatibility must be an object.");
  }
  const minAppVersion = requireNonEmptyString(raw.minAppVersion, "compatibility.minAppVersion");
  const minLlamaCppBuild = requireNonEmptyString(
    raw.minLlamaCppBuild,
    "compatibility.minLlamaCppBuild",
  );
  if (!Array.isArray(raw.supportedPlatforms) || raw.supportedPlatforms.length === 0) {
    throw new ManifestValidationError("compatibility.supportedPlatforms must be a non-empty array.");
  }
  const supportedPlatforms = raw.supportedPlatforms.map((platform, idx) => {
    const p = requireNonEmptyString(platform, `compatibility.supportedPlatforms[${idx}]`);
    if (!VALID_PLATFORMS.has(p as PlatformId)) {
      throw new ManifestValidationError(
        `compatibility.supportedPlatforms[${idx}] "${p}" is not a supported Cocoon platform.`,
      );
    }
    return p as PlatformId;
  });

  return { minAppVersion, minLlamaCppBuild, supportedPlatforms };
}

/**
 * Strictly validate an in-memory object as a Cocoon `VersionedModelManifest`.
 */
export function validateModelManifest(raw: unknown): VersionedModelManifest {
  if (!isPlainObject(raw)) {
    throw new ManifestValidationError("Model manifest root must be a JSON object.");
  }
  const schemaVersion = requireNonEmptyString(raw.schemaVersion, "schemaVersion");
  if (!SEMVER_RE.test(schemaVersion) || !schemaVersion.startsWith("1.")) {
    throw new ManifestValidationError(
      `Unsupported schemaVersion "${schemaVersion}" (expected 1.x.y semver).`,
    );
  }
  const manifestVersion = requireNonEmptyString(raw.manifestVersion, "manifestVersion");
  const releasedAt = requireNonEmptyString(raw.releasedAt, "releasedAt");
  if (Number.isNaN(Date.parse(releasedAt))) {
    throw new ManifestValidationError(`releasedAt "${releasedAt}" is not a valid ISO-8601 date.`);
  }

  const compatibility = validateCompatibility(raw.compatibility);

  if (!isPlainObject(raw.tiers)) {
    throw new ManifestValidationError("tiers must be an object containing small, medium, and large.");
  }
  const tiers: Record<TierId, ModelTierEntry> = {
    small: validateTierEntry(raw.tiers.small, "small"),
    medium: validateTierEntry(raw.tiers.medium, "medium"),
    large: validateTierEntry(raw.tiers.large, "large"),
  };

  const rawCheckpoints = raw.fineTunedCheckpoints ?? [];
  if (!Array.isArray(rawCheckpoints)) {
    throw new ManifestValidationError("fineTunedCheckpoints must be an array.");
  }
  const seenCheckpointIds = new Set<string>();
  const fineTunedCheckpoints = rawCheckpoints.map((entry, idx) => {
    const validated = validateFineTunedCheckpointSpec(entry, `fineTunedCheckpoints[${idx}]`);
    if (seenCheckpointIds.has(validated.id)) {
      throw new ManifestValidationError(
        `fineTunedCheckpoints contains duplicate checkpoint id "${validated.id}".`,
      );
    }
    seenCheckpointIds.add(validated.id);
    return validated;
  });

  return {
    schemaVersion,
    manifestVersion,
    releasedAt,
    compatibility,
    tiers,
    fineTunedCheckpoints,
  };
}

/**
 * Resolve the default bundled `manifests/models.v1.json` path.
 */
export function resolveDefaultManifestPath(): string {
  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  const candidateFromPackage = path.resolve(moduleDir, "..", "..", "..", "manifests", "models.v1.json");
  if (fs.existsSync(candidateFromPackage)) {
    return candidateFromPackage;
  }
  return path.resolve(process.cwd(), "manifests", "models.v1.json");
}

function readJsonFile(filePath: string, label: string): unknown {
  let content: string;
  try {
    content = fs.readFileSync(filePath, "utf-8");
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new ManifestValidationError(`Unable to read ${label} at ${filePath}: ${msg}`);
  }
  try {
    return JSON.parse(content) as unknown;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new ManifestValidationError(`Invalid JSON in ${label} at ${filePath}: ${msg}`);
  }
}

/**
 * Load and strictly validate `manifests/models.v1.json` (or any newer versioned manifest file).
 */
export function loadModelManifest(manifestPath?: string): VersionedModelManifest {
  const targetPath = manifestPath ? path.resolve(manifestPath) : resolveDefaultManifestPath();
  const parsed = readJsonFile(targetPath, "model manifest");
  return validateModelManifest(parsed);
}

/**
 * Merge a newer custom manifest or fine-tuned checkpoint override file onto a base manifest
 * without modifying the app binary, strictly validating the resulting manifest.
 */
export function mergeCustomManifest(
  base: VersionedModelManifest,
  overridePath: string,
): VersionedModelManifest {
  const rawOverride = readJsonFile(path.resolve(overridePath), "custom manifest override");
  if (!isPlainObject(rawOverride)) {
    throw new ManifestValidationError("Custom manifest override root must be a JSON object.");
  }

  const mergedTiers: Record<string, unknown> = {
    small: structuredClone(base.tiers.small),
    medium: structuredClone(base.tiers.medium),
    large: structuredClone(base.tiers.large),
  };

  if (rawOverride.tiers !== undefined) {
    if (!isPlainObject(rawOverride.tiers)) {
      throw new ManifestValidationError("Override field tiers must be an object.");
    }
    for (const [tierKey, tierOverride] of Object.entries(rawOverride.tiers)) {
      if (!REQUIRED_TIERS.includes(tierKey as TierId)) {
        throw new ManifestValidationError(`Override contains unknown tier "${tierKey}".`);
      }
      if (!isPlainObject(tierOverride)) {
        throw new ManifestValidationError(`Override tiers.${tierKey} must be an object.`);
      }
      const existing = mergedTiers[tierKey] as Record<string, unknown>;
      mergedTiers[tierKey] = {
        ...existing,
        ...tierOverride,
      };
    }
  }

  const checkpointsById = new Map<string, unknown>();
  for (const existingCheckpoint of base.fineTunedCheckpoints) {
    checkpointsById.set(existingCheckpoint.id, structuredClone(existingCheckpoint));
  }
  if (rawOverride.fineTunedCheckpoints !== undefined) {
    if (!Array.isArray(rawOverride.fineTunedCheckpoints)) {
      throw new ManifestValidationError("Override field fineTunedCheckpoints must be an array.");
    }
    for (const entry of rawOverride.fineTunedCheckpoints) {
      if (isPlainObject(entry) && typeof entry.id === "string" && entry.id.trim().length > 0) {
        checkpointsById.set(entry.id.trim(), entry);
      } else {
        checkpointsById.set(`__invalid_${checkpointsById.size}`, entry);
      }
    }
  }

  const mergedRaw: Record<string, unknown> = {
    schemaVersion: rawOverride.schemaVersion ?? base.schemaVersion,
    manifestVersion: rawOverride.manifestVersion ?? base.manifestVersion,
    releasedAt: rawOverride.releasedAt ?? base.releasedAt,
    compatibility: isPlainObject(rawOverride.compatibility)
      ? { ...base.compatibility, ...rawOverride.compatibility }
      : structuredClone(base.compatibility),
    tiers: mergedTiers,
    fineTunedCheckpoints: Array.from(checkpointsById.values()),
  };

  return validateModelManifest(mergedRaw);
}

/**
 * Look up a variant by id within a validated model manifest.
 */
export function findVariantInManifest(
  manifest: VersionedModelManifest,
  tier: TierId,
  variantId?: string,
): ModelVariantSpec {
  const tierEntry = manifest.tiers[tier];
  const targetId = variantId ?? tierEntry.defaultVariantId;
  const variant = tierEntry.variants.find((item) => item.id === targetId);
  if (!variant) {
    throw new ManifestValidationError(
      `Variant "${targetId}" was not found in tier "${tier}" of manifest ${manifest.manifestVersion}.`,
    );
  }
  return variant;
}
