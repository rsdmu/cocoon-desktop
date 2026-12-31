import os from "node:os";
import path from "node:path";
import {
  detectHardware,
  effectiveMinSystemRamGb,
  selectTierAndVariant,
  type HardwareOverrides,
} from "@cocoon/hardware";
import {
  findVariantInManifest,
  ModelRegistryStore,
  tuningFor,
  tuningOn,
  type ModelTierEntry,
  type ModelVariantSpec,
  type VersionedModelManifest,
} from "@cocoon/model-manager";
import { MODEL_TIERS, TIER_IDS, type TierId } from "@cocoon/shared";
import { existingDirectory, existingFile } from "./localPaths.js";
import {
  buildSyntheticVariantForExplicitFile,
  collectModelCandidateDirs,
  findFileInDirs,
  findVariantByFilename,
  inferAdapterIdFromFilename,
} from "./modelFiles.js";
import { tryLoadModelManifest } from "./modelManifest.js";

export type ModelResolutionSource =
  | "explicit"
  | "env"
  | "registry"
  | "manifest_local"
  | "tier_fallback";

export interface ResolveRuntimeModelOptions {
  tier?: TierId;
  variantId?: string;
  modelPath?: string;
  draftModelPath?: string;
  adapterId?: string;
  modelFamily?: string;
  manifestPath?: string;
  resourcesPath?: string;
  modelsDir?: string;
  stateDir?: string;
  hardwareOverrides?: HardwareOverrides;
  skipHardwareHostProbes?: boolean;
  env?: NodeJS.ProcessEnv;
  workspaceRoots?: string[];
  /** Require auto-discovered manifest files to meet manifest `sizeBytes` (defaults to `true`). */
  requireCompleteManifestFiles?: boolean;
}

export interface ResolvedModelSelection {
  tier: TierId;
  variantId: string;
  modelFamily: string;
  adapterId: string;
  quantization: string;
  license: string;
  modelPath: string;
  modelFilename: string;
  draftModelPath?: string;
  /** What the model learned for Cocoon, when it is there and on. */
  tuningPath?: string;
  defaultContextTokens: number;
  maxOutputTokens: number;
  variant: ModelVariantSpec;
  source: ModelResolutionSource;
  warnings: string[];
}

function resolveVariantFilesOnDisk(
  tierEntry: ModelTierEntry,
  variant: ModelVariantSpec,
  candidateDirs: string[],
  requireComplete: boolean,
  explicitDraftPath?: string,
): { selection: ResolvedModelSelection | null; warnings: string[] } {
  const warnings: string[] = [];
  const primarySpec = variant.files.find((file) => file.role === "model");
  if (!primarySpec) {
    return { selection: null, warnings };
  }

  const primaryLookup = findFileInDirs(
    candidateDirs,
    primarySpec.filename,
    requireComplete ? primarySpec.sizeBytes : undefined,
  );
  if (!primaryLookup.foundPath) {
    if (primaryLookup.incompletePath) {
      warnings.push(
        `Skipping incomplete model download "${primarySpec.filename}" at ${primaryLookup.incompletePath}.`,
      );
    }
    return { selection: null, warnings };
  }

  const tuning = tuningFor(variant);
  return {
    warnings,
    selection: {
      tier: tierEntry.id,
      variantId: variant.id,
      modelFamily: tierEntry.modelFamily,
      adapterId: tierEntry.adapterId,
      quantization: variant.quantization,
      license: tierEntry.license,
      modelPath: primaryLookup.foundPath,
      modelFilename: primarySpec.filename,
      draftModelPath: explicitDraftPath ? path.resolve(explicitDraftPath) : undefined,
      tuningPath: (tuning && findFileInDirs(candidateDirs, tuning.filename, tuning.sizeBytes).foundPath) ?? undefined,
      defaultContextTokens: tierEntry.defaultContextTokens,
      maxOutputTokens: tierEntry.maxOutputTokens,
      variant,
      source: "manifest_local",
      warnings,
    },
  };
}

/** The file named by the person or by the environment, matched with the manifest when it knows the name. */
function resolveExplicitModel(
  options: ResolveRuntimeModelOptions,
  explicitOrEnvPath: string,
  manifest: VersionedModelManifest | null,
  candidateDirs: string[],
): ResolvedModelSelection {
  const source: ModelResolutionSource = options.modelPath ? "explicit" : "env";
  const resolvedPath = path.resolve(explicitOrEnvPath);
  if (!existingFile(resolvedPath)) {
    throw new Error(
      source === "explicit"
        ? `Configured GGUF model not found: ${resolvedPath}`
        : `COCOON_MODEL_PATH does not exist: ${resolvedPath}`,
    );
  }

  const basename = path.basename(resolvedPath);
  const manifestMatch = manifest ? findVariantByFilename(manifest, basename) : null;
  const warnings: string[] = [];

  if (manifestMatch) {
    const { tierEntry, variant } = manifestMatch;
    return {
      tier: options.tier ?? tierEntry.id,
      variantId: variant.id,
      modelFamily: options.modelFamily ?? tierEntry.modelFamily,
      adapterId: options.adapterId ?? tierEntry.adapterId,
      quantization: variant.quantization,
      license: tierEntry.license,
      modelPath: resolvedPath,
      modelFilename: basename,
      draftModelPath: options.draftModelPath ? path.resolve(options.draftModelPath) : undefined,
      defaultContextTokens: tierEntry.defaultContextTokens,
      maxOutputTokens: tierEntry.maxOutputTokens,
      variant,
      source,
      warnings,
    };
  }

  const inferred = inferAdapterIdFromFilename(basename, options.modelFamily);
  // The file of Cocoon Leaf, given by hand, gets the room of Cocoon Leaf.
  const tier = options.tier ?? (inferred.adapterId === MODEL_TIERS.small.adapterId ? "small" : "medium");
  const tierSpec = MODEL_TIERS[tier];
  const variant = buildSyntheticVariantForExplicitFile(resolvedPath, tier);

  return {
    tier,
    variantId: options.variantId ?? variant.id,
    modelFamily: options.modelFamily ?? inferred.modelFamily,
    adapterId: options.adapterId ?? inferred.adapterId,
    quantization: variant.quantization,
    license: tierSpec.modelLicense,
    modelPath: resolvedPath,
    modelFilename: basename,
    draftModelPath: options.draftModelPath ? path.resolve(options.draftModelPath) : undefined,
    defaultContextTokens: tierSpec.defaultContextTokens,
    maxOutputTokens: tierSpec.maxOutputTokens,
    variant,
    source,
    warnings,
  };
}

function resolveActiveModel(
  options: ResolveRuntimeModelOptions,
  manifest: VersionedModelManifest | null,
): ResolvedModelSelection | null {
  if (options.stateDir) {
    const store = new ModelRegistryStore(options.stateDir);
    const ramGb = options.hardwareOverrides?.totalRamGb ?? os.totalmem() / 1024 ** 3;
    let tooBig: ResolvedModelSelection | null = null;
    const tierSearchOrder = options.tier ? [options.tier] : TIER_IDS;
    for (const candidateTier of tierSearchOrder) {
      const active = store.getActiveModel(candidateTier);
      if (!active) {
        continue;
      }
      const primary = active.files.find((file) => file.role === "model");
      if (!primary || !existingFile(primary.path)) {
        continue;
      }

      const tierSpec = MODEL_TIERS[active.tier];
      const manifestVariant = manifest?.tiers[active.tier]?.variants.find((v) => v.id === active.variantId);
      const variant = manifestVariant ?? buildSyntheticVariantForExplicitFile(primary.path, active.tier);

      const found: ResolvedModelSelection = {
        tier: active.tier,
        variantId: active.variantId,
        modelFamily: options.modelFamily ?? active.modelFamily,
        adapterId: options.adapterId ?? active.adapterId,
        quantization: active.quantization,
        license: active.license,
        modelPath: primary.path,
        modelFilename: primary.filename,
        draftModelPath: options.draftModelPath ? path.resolve(options.draftModelPath) : undefined,
        tuningPath: tuningOn(active.files)?.path,
        defaultContextTokens:
          manifest?.tiers[active.tier]?.defaultContextTokens ?? tierSpec.defaultContextTokens,
        maxOutputTokens:
          manifest?.tiers[active.tier]?.maxOutputTokens ?? tierSpec.maxOutputTokens,
        variant,
        source: "registry",
        warnings: [],
      };
      // A larger one that this computer refuses does not stand before a smaller one that starts.
      if (ramGb >= effectiveMinSystemRamGb(variant.minSystemRamGb)) return found;
      tooBig ??= found;
    }
    return tooBig;
  }
  return null;
}

/** The best variant of the manifest whose files are all on disk. Adds to `collectedWarnings` what it passes over. */
function resolveManifestModel(
  options: ResolveRuntimeModelOptions,
  manifest: VersionedModelManifest,
  candidateDirs: string[],
  collectedWarnings: string[],
): ResolvedModelSelection | null {
  const requireComplete = options.requireCompleteManifestFiles !== false;
  const hardware = detectHardware({
    targetDir: candidateDirs.find((dir) => existingDirectory(dir)) ?? process.cwd(),
    overrides: options.hardwareOverrides,
    skipHostProbes: options.skipHardwareHostProbes,
  });

  if (options.tier && options.variantId) {
    const tierEntry = manifest.tiers[options.tier];
    const exactVariant = findVariantInManifest(manifest, options.tier, options.variantId);
    const result = resolveVariantFilesOnDisk(
      tierEntry,
      exactVariant,
      candidateDirs,
      requireComplete,
      options.draftModelPath,
    );
    collectedWarnings.push(...result.warnings);
    if (result.selection) {
      return {
        ...result.selection,
        adapterId: options.adapterId ?? result.selection.adapterId,
        modelFamily: options.modelFamily ?? result.selection.modelFamily,
      };
    }
    throw new Error(
      `Manifest variant "${options.tier}/${options.variantId}" was not found locally in: ${candidateDirs.join(", ")}`,
    );
  }

  const recommendation = selectTierAndVariant(hardware, manifest, options.tier, {
    alreadyInstalledOnDisk: true,
  });

  // Without a size asked for, a smaller one that is installed is used rather than none.
  const tierOrder = options.tier ? [options.tier] : TIER_IDS.slice(TIER_IDS.indexOf(recommendation.tier));

  for (const tierId of tierOrder) {
    const tierEntry = manifest.tiers[tierId];
    // Prefer recommended variant first if matching tier, then highest precision installed variant.
    const orderedVariants = [...tierEntry.variants].sort((a, b) => {
      if (tierId === recommendation.tier) {
        if (a.id === recommendation.variantId) return -1;
        if (b.id === recommendation.variantId) return 1;
      }
      return b.precisionRank - a.precisionRank;
    });

    for (const variant of orderedVariants) {
      const result = resolveVariantFilesOnDisk(
        tierEntry,
        variant,
        candidateDirs,
        requireComplete,
        options.draftModelPath,
      );
      collectedWarnings.push(...result.warnings);
      if (result.selection) {
        return {
          ...result.selection,
          adapterId: options.adapterId ?? result.selection.adapterId,
          modelFamily: options.modelFamily ?? result.selection.modelFamily,
          warnings: collectedWarnings,
        };
      }
    }
  }
  return null;
}

function resolveTierFallback(
  options: ResolveRuntimeModelOptions,
  candidateDirs: string[],
  collectedWarnings: string[],
): ResolvedModelSelection {
  const fallbackTier = options.tier ?? "medium";
  const spec = MODEL_TIERS[fallbackTier];
  const primaryLookup = findFileInDirs(candidateDirs, spec.modelFilename);
  if (primaryLookup.foundPath) {
    const variant = buildSyntheticVariantForExplicitFile(primaryLookup.foundPath, fallbackTier);
    return {
      tier: fallbackTier,
      variantId: variant.id,
      modelFamily: options.modelFamily ?? spec.modelFamily,
      adapterId: options.adapterId ?? spec.adapterId,
      quantization: spec.quantization,
      license: spec.modelLicense,
      modelPath: primaryLookup.foundPath,
      modelFilename: spec.modelFilename,
      draftModelPath: options.draftModelPath ? path.resolve(options.draftModelPath) : undefined,
      defaultContextTokens: spec.defaultContextTokens,
      maxOutputTokens: spec.maxOutputTokens,
      variant,
      source: "tier_fallback",
      warnings: collectedWarnings,
    };
  }

  throw new Error(
    `No ready GGUF model found for tier "${fallbackTier}" (${spec.modelFilename}). ` +
      `Checked directories: ${candidateDirs.join(", ")}.` +
      (collectedWarnings.length > 0 ? ` Warnings: ${collectedWarnings.join(" ")}` : ""),
  );
}

/**
 * Resolves the active local GGUF model via:
 *   1. Explicit `modelPath` or `COCOON_MODEL_PATH`
 *   2. Active model recorded by `@cocoon/model-manager`'s `ModelRegistryStore` (if `stateDir` set)
 *   3. Versioned `manifests/models.v1.json` variants staged in `resources/models` or dev `../data/models/`
 *   4. Static `MODEL_TIERS` fallback
 */
export function resolveRuntimeModel(
  options: ResolveRuntimeModelOptions = {},
): ResolvedModelSelection {
  const env = options.env ?? process.env;
  const loadedManifest = tryLoadModelManifest({
    manifestPath: options.manifestPath,
    resourcesPath: options.resourcesPath,
    env,
    workspaceRoots: options.workspaceRoots,
  });
  const manifest = loadedManifest?.manifest ?? null;
  const candidateDirs = collectModelCandidateDirs({
    modelsDir: options.modelsDir,
    resourcesPath: options.resourcesPath,
    workspaceRoots: options.workspaceRoots,
    stateDir: options.stateDir,
  });

  // 1. Explicit modelPath or COCOON_MODEL_PATH
  const explicitOrEnvPath = options.modelPath ?? env.COCOON_MODEL_PATH?.trim();
  if (explicitOrEnvPath) {
    return resolveExplicitModel(options, explicitOrEnvPath, manifest, candidateDirs);
  }

  // 2. Active installed model tracked in ModelRegistryStore
  const active = resolveActiveModel(options, manifest);
  if (active) {
    return active;
  }

  // 3. Manifest-backed local model resolution (using hardware recommendation when tier is omitted)
  const collectedWarnings: string[] = [];
  if (manifest) {
    const installed = resolveManifestModel(options, manifest, candidateDirs, collectedWarnings);
    if (installed) {
      return installed;
    }
  }

  // 4. Static MODEL_TIERS fallback
  return resolveTierFallback(options, candidateDirs, collectedWarnings);
}
