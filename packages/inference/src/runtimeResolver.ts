import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  detectHardware,
  resolvePlatformId,
  selectTierAndVariant,
  type HardwareOverrides,
  type HardwareProfile,
} from "@cocoon/hardware";
import { defaultModelAdapterRegistry } from "@cocoon/model-adapters";
import {
  findVariantInManifest,
  loadModelManifest,
  ModelRegistryStore,
  resolveDefaultManifestPath,
  type ModelFileSpec,
  type ModelTierEntry,
  type ModelVariantSpec,
  type VersionedModelManifest,
} from "@cocoon/model-manager";
import { MODEL_TIERS, type PlatformId, type TierId } from "@cocoon/shared";

export const LLAMA_CPP_RELEASE = "b13171";

export const SUPPORTED_RUNTIME_PLATFORMS: readonly PlatformId[] = [
  "macos-arm64",
  "macos-x64",
  "windows-x64",
  "windows-arm64",
  "linux-x64",
  "linux-arm64",
] as const;

export type BinaryResolutionSource =
  | "explicit"
  | "env"
  | "resources"
  | "workspace"
  | "path";

export type ModelResolutionSource =
  | "explicit"
  | "env"
  | "registry"
  | "manifest_local"
  | "tier_fallback";

export interface ResolveLlamaServerOptions {
  explicitPath?: string;
  resourcesPath?: string;
  platformId?: PlatformId;
  platform?: NodeJS.Platform;
  arch?: string;
  env?: NodeJS.ProcessEnv;
  workspaceRoots?: string[];
  release?: string;
  searchPath?: boolean;
}

export interface ResolvedLlamaServerBinary {
  path: string;
  source: BinaryResolutionSource;
  platformId: PlatformId;
  binaryName: string;
  release: string;
}

export interface ResolveManifestOptions {
  manifestPath?: string;
  resourcesPath?: string;
  env?: NodeJS.ProcessEnv;
  workspaceRoots?: string[];
}

export interface ResolveRuntimeModelOptions {
  tier?: TierId;
  variantId?: string;
  modelPath?: string;
  pleShardPath?: string;
  draftModelPath?: string;
  adapterId?: string;
  modelFamily?: string;
  manifestPath?: string;
  resourcesPath?: string;
  modelsDir?: string;
  stateDir?: string;
  hardware?: HardwareProfile;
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
  pleShardPath?: string;
  pleShardFilename?: string;
  draftModelPath?: string;
  defaultContextTokens: number;
  maxOutputTokens: number;
  useLazyPleSsd: boolean;
  variant: ModelVariantSpec;
  source: ModelResolutionSource;
  warnings: string[];
}

const MAX_RECURSIVE_SEARCH_DEPTH = 5;

function existingFile(candidate: string): boolean {
  try {
    return fs.existsSync(candidate) && fs.statSync(candidate).isFile();
  } catch {
    return false;
  }
}

function existingDirectory(candidate: string): boolean {
  try {
    return fs.existsSync(candidate) && fs.statSync(candidate).isDirectory();
  } catch {
    return false;
  }
}

function fileMeetsExpectedSize(candidate: string, expectedSizeBytes: number): boolean {
  try {
    const stat = fs.statSync(candidate);
    return stat.isFile() && stat.size >= expectedSizeBytes;
  } catch {
    return false;
  }
}

function getElectronResourcesPath(): string | undefined {
  const proc = process as NodeJS.Process & { resourcesPath?: string };
  return typeof proc.resourcesPath === "string" ? proc.resourcesPath : undefined;
}

/**
 * Returns deduplicated candidate roots covering dev workspaces and built package paths.
 */
export function getWorkspaceCandidateRoots(customRoots?: string[]): string[] {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const raw = [
    ...(customRoots ?? []),
    process.cwd(),
    path.resolve(process.cwd(), ".."),
    path.resolve(here, "..", "..", ".."),
    path.resolve(here, "..", "..", "..", ".."),
  ];
  return Array.from(new Set(raw.map((entry) => path.resolve(entry))));
}

/**
 * Returns the platform-appropriate `llama-server` executable filename across all 6 Cocoon platforms.
 */
export function getLlamaServerBinaryName(platformId: PlatformId): string {
  return platformId.startsWith("windows-") ? "llama-server.exe" : "llama-server";
}

/**
 * Recursively searches `rootDir` up to `maxDepth` for an exact filename match.
 * Required because upstream `llama.cpp b13171` archives extract into nested subfolders
 * (for example `data/runtime/llama-b13171/macos-arm64/llama-b13171/llama-server`).
 */
export function findFileRecursively(
  rootDir: string,
  targetFilename: string,
  maxDepth = MAX_RECURSIVE_SEARCH_DEPTH,
): string | null {
  if (!existingDirectory(rootDir)) {
    return null;
  }

  const queue: Array<{ dir: string; depth: number }> = [{ dir: rootDir, depth: 0 }];
  while (queue.length > 0) {
    const current = queue.shift()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current.dir, { withFileTypes: true });
    } catch {
      continue;
    }

    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      const fullPath = path.join(current.dir, entry.name);
      if (entry.name === targetFilename && existingFile(fullPath)) {
        return fullPath;
      }
    }

    if (current.depth < maxDepth) {
      for (const entry of entries) {
        if (entry.isDirectory() && !entry.name.startsWith(".")) {
          queue.push({ dir: path.join(current.dir, entry.name), depth: current.depth + 1 });
        }
      }
    }
  }

  return null;
}

/**
 * Resolves the bundled, dev-staged, or system `llama-server` (`llama.cpp b13171`) binary
 * across all 6 platforms (`macos-arm64`, `macos-x64`, `windows-x64`, `windows-arm64`,
 * `linux-x64`, `linux-arm64`) following Cocoon's strict precedence order:
 *   1. Explicit path / `COCOON_LLAMA_SERVER_BIN` env var
 *   2. Packaged `resources/bin/llama-server[.exe]`
 *   3. Dev workspace `../data/runtime/llama-b13171/<platformId>/** /llama-server[.exe]`
 *   4. System `PATH` fallback
 */
export function resolveLlamaServerBinary(
  options: ResolveLlamaServerOptions = {},
): ResolvedLlamaServerBinary {
  const env = options.env ?? process.env;
  const platformId =
    options.platformId ??
    resolvePlatformId(options.platform ?? process.platform, options.arch ?? process.arch);
  const binaryName = getLlamaServerBinaryName(platformId);
  const release = options.release ?? LLAMA_CPP_RELEASE;
  const checked: string[] = [];

  if (options.explicitPath) {
    const resolved = path.resolve(options.explicitPath);
    if (existingFile(resolved)) {
      return { path: resolved, source: "explicit", platformId, binaryName, release };
    }
    throw new Error(`Configured llama-server binary not found: ${resolved}`);
  }

  const fromEnv = env.COCOON_LLAMA_SERVER_BIN?.trim();
  if (fromEnv) {
    const resolved = path.resolve(fromEnv);
    if (existingFile(resolved)) {
      return { path: resolved, source: "env", platformId, binaryName, release };
    }
    throw new Error(`COCOON_LLAMA_SERVER_BIN does not exist: ${resolved}`);
  }

  const resourcesPath = options.resourcesPath ?? getElectronResourcesPath();
  if (resourcesPath) {
    const directCandidates = [
      path.join(resourcesPath, "bin", binaryName),
      path.join(resourcesPath, binaryName),
    ];
    for (const candidate of directCandidates) {
      checked.push(candidate);
      if (existingFile(candidate)) {
        return { path: candidate, source: "resources", platformId, binaryName, release };
      }
    }

    const nestedResourceDir = path.join(resourcesPath, "bin", platformId);
    checked.push(path.join(nestedResourceDir, "**", binaryName));
    const nestedFound = findFileRecursively(nestedResourceDir, binaryName);
    if (nestedFound) {
      return { path: nestedFound, source: "resources", platformId, binaryName, release };
    }
  }

  const releaseFolder = `llama-${release}`;
  for (const root of getWorkspaceCandidateRoots(options.workspaceRoots)) {
    const runtimeDirs = [
      path.join(root, "data", "runtime", releaseFolder, platformId),
      path.join(root, "resources", "bin"),
      path.join(root, "packaging", "bin"),
    ];
    for (const dir of runtimeDirs) {
      checked.push(path.join(dir, "**", binaryName));
      const found = findFileRecursively(dir, binaryName);
      if (found) {
        return { path: found, source: "workspace", platformId, binaryName, release };
      }
    }
  }

  if (options.searchPath !== false && typeof env.PATH === "string" && env.PATH.length > 0) {
    const pathSep = platformId.startsWith("windows-") && env.PATH.includes(";") ? ";" : path.delimiter;
    const dirs = env.PATH.split(pathSep).filter(Boolean);
    for (const dir of dirs) {
      const candidate = path.join(dir, binaryName);
      if (existingFile(candidate)) {
        return { path: candidate, source: "path", platformId, binaryName, release };
      }
    }
    checked.push(`PATH:${binaryName}`);
  }

  throw new Error(
    `llama-server (${release}, ${platformId}, expected ${binaryName}) not found. Checked: ${checked.join(", ")}`,
  );
}

/**
 * Convenience wrapper returning only the resolved `llama-server` executable path.
 */
export function resolveLlamaServerBinaryPath(
  options: ResolveLlamaServerOptions = {},
): string {
  return resolveLlamaServerBinary(options).path;
}

/**
 * Resolves the authoritative versioned model manifest (`manifests/models.v1.json`).
 */
export function resolveManifestPath(options: ResolveManifestOptions = {}): string | null {
  const env = options.env ?? process.env;
  if (options.manifestPath) {
    const resolved = path.resolve(options.manifestPath);
    if (existingFile(resolved)) {
      return resolved;
    }
    throw new Error(`Configured model manifest not found: ${resolved}`);
  }

  const fromEnv = env.COCOON_MODELS_MANIFEST?.trim();
  if (fromEnv) {
    const resolved = path.resolve(fromEnv);
    if (existingFile(resolved)) {
      return resolved;
    }
    throw new Error(`COCOON_MODELS_MANIFEST does not exist: ${resolved}`);
  }

  const candidates: string[] = [];
  const resourcesPath = options.resourcesPath ?? getElectronResourcesPath();
  if (resourcesPath) {
    candidates.push(path.join(resourcesPath, "manifests", "models.v1.json"));
    candidates.push(path.join(resourcesPath, "models.v1.json"));
  }
  for (const root of getWorkspaceCandidateRoots(options.workspaceRoots)) {
    candidates.push(path.join(root, "manifests", "models.v1.json"));
  }
  candidates.push(resolveDefaultManifestPath());

  for (const candidate of candidates) {
    if (existingFile(candidate)) {
      return candidate;
    }
  }
  return null;
}

/**
 * Loads `manifests/models.v1.json` via `@cocoon/model-manager` when available.
 */
export function tryLoadModelManifest(
  options: ResolveManifestOptions = {},
): { manifest: VersionedModelManifest; manifestPath: string } | null {
  const manifestPath = resolveManifestPath(options);
  if (!manifestPath) {
    return null;
  }
  return {
    manifest: loadModelManifest(manifestPath),
    manifestPath,
  };
}

function collectModelCandidateDirs(options: {
  modelsDir?: string;
  resourcesPath?: string;
  workspaceRoots?: string[];
  extraDir?: string;
}): string[] {
  const dirs: string[] = [];
  if (options.extraDir) {
    dirs.push(path.resolve(options.extraDir));
  }
  if (options.modelsDir) {
    dirs.push(path.resolve(options.modelsDir));
  }
  const resourcesPath = options.resourcesPath ?? getElectronResourcesPath();
  if (resourcesPath) {
    dirs.push(path.join(resourcesPath, "models"));
  }
  for (const root of getWorkspaceCandidateRoots(options.workspaceRoots)) {
    dirs.push(path.join(root, "data", "models"));
    dirs.push(path.join(root, "resources", "models"));
    dirs.push(path.join(root, "packaging", "models"));
  }
  return Array.from(new Set(dirs));
}

function findFileInDirs(
  dirs: string[],
  filename: string,
  expectedSizeBytes?: number,
): { foundPath: string | null; incompletePath: string | null } {
  let incompletePath: string | null = null;
  for (const dir of dirs) {
    const candidate = path.join(dir, filename);
    if (!existingFile(candidate)) {
      continue;
    }
    if (typeof expectedSizeBytes === "number" && expectedSizeBytes > 0) {
      if (fileMeetsExpectedSize(candidate, expectedSizeBytes)) {
        return { foundPath: candidate, incompletePath: null };
      }
      incompletePath = incompletePath ?? candidate;
    } else {
      return { foundPath: candidate, incompletePath: null };
    }
  }
  return { foundPath: null, incompletePath };
}

function findVariantByFilename(
  manifest: VersionedModelManifest,
  filename: string,
): { tierEntry: ModelTierEntry; variant: ModelVariantSpec } | null {
  const lower = filename.toLowerCase();
  for (const tierId of ["small", "medium", "large"] as const) {
    const tierEntry = manifest.tiers[tierId];
    for (const variant of tierEntry.variants) {
      const primary = variant.files.find((file) => file.role === "model");
      if (primary && primary.filename.toLowerCase() === lower) {
        return { tierEntry, variant };
      }
    }
  }
  return null;
}

function buildSyntheticVariantForExplicitFile(
  modelPath: string,
  tier: TierId,
  pleShardPath?: string,
): ModelVariantSpec {
  const stat = fs.statSync(modelPath);
  const sizeBytes = Math.max(1, stat.size);
  const sizeGb = sizeBytes / 1024 ** 3;
  const files: ModelFileSpec[] = [
    {
      role: "model",
      filename: path.basename(modelPath),
      url: `file://${modelPath}`,
      sizeBytes,
      sha256: "0".repeat(64),
    },
  ];
  let requiresSsdForLazyPle = false;
  if (pleShardPath && existingFile(pleShardPath)) {
    const pleStat = fs.statSync(pleShardPath);
    requiresSsdForLazyPle = true;
    files.push({
      role: "ple_ssd",
      filename: path.basename(pleShardPath),
      url: `file://${pleShardPath}`,
      sizeBytes: Math.max(1, pleStat.size),
      sha256: "0".repeat(64),
      lazyMmapSsd: true,
    });
  }

  const estimatedRuntimeRamGb = Math.max(1.5, Math.round((sizeGb * 1.25 + 1.0) * 10) / 10);
  const minSystemRamGb = Math.max(4, Math.ceil(estimatedRuntimeRamGb + 1.5));

  return {
    id: `local_${tier}`,
    quantization: inferQuantizationFromFilename(path.basename(modelPath)),
    precisionRank: 1,
    minSystemRamGb,
    estimatedRuntimeRamGb,
    requiresSsdForLazyPle,
    repo: "local/custom",
    revision: "local",
    files,
  };
}

function inferQuantizationFromFilename(filename: string): string {
  const match = filename.match(/(UD-IQ\d+_[A-Z0-9]+|UD-Q\d+_[A-Z0-9_]+|IQ\d+_[A-Z0-9]+|Q\d+_[A-Z0-9_]+)/i);
  return match ? match[1].toUpperCase() : "GGUF";
}

function inferAdapterIdFromFilename(filename: string, fallbackFamily?: string): {
  adapterId: string;
  modelFamily: string;
} {
  const lower = filename.toLowerCase();
  if (lower.includes("nanbeige")) {
    return { adapterId: "nanbeige-4.3", modelFamily: "nanbeige4.3-3b" };
  }
  if (lower.includes("inkling")) {
    return { adapterId: "inkling-2-mini", modelFamily: "inkling-2-mini" };
  }
  if (lower.includes("qwen4")) {
    return { adapterId: "qwen4-35b-a3b", modelFamily: "qwen4-35b-a3b" };
  }
  const resolved = defaultModelAdapterRegistry.resolveForFamily(fallbackFamily ?? filename);
  return {
    adapterId: resolved.id,
    modelFamily: fallbackFamily ?? resolved.family,
  };
}

function resolveVariantFilesOnDisk(
  tierEntry: ModelTierEntry,
  variant: ModelVariantSpec,
  candidateDirs: string[],
  requireComplete: boolean,
  explicitPlePath?: string,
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

  const pleSpec = variant.files.find((file) => file.role === "ple_ssd");
  let pleShardPath: string | undefined;
  let pleShardFilename: string | undefined;

  if (explicitPlePath) {
    const resolvedPle = path.resolve(explicitPlePath);
    if (!existingFile(resolvedPle)) {
      throw new Error(`Configured PLE shard not found: ${resolvedPle}`);
    }
    pleShardPath = resolvedPle;
    pleShardFilename = path.basename(resolvedPle);
  } else if (pleSpec) {
    const dirsWithModelDir = Array.from(
      new Set([path.dirname(primaryLookup.foundPath), ...candidateDirs]),
    );
    const pleLookup = findFileInDirs(
      dirsWithModelDir,
      pleSpec.filename,
      requireComplete ? pleSpec.sizeBytes : undefined,
    );
    if (!pleLookup.foundPath) {
      if (pleLookup.incompletePath) {
        warnings.push(
          `Skipping "${primarySpec.filename}" because companion lazy PLE shard "${pleSpec.filename}" is incomplete at ${pleLookup.incompletePath}.`,
        );
      }
      return { selection: null, warnings };
    }
    pleShardPath = pleLookup.foundPath;
    pleShardFilename = pleSpec.filename;
  }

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
      pleShardPath,
      pleShardFilename,
      draftModelPath: explicitDraftPath ? path.resolve(explicitDraftPath) : undefined,
      defaultContextTokens: tierEntry.defaultContextTokens,
      maxOutputTokens: tierEntry.maxOutputTokens,
      useLazyPleSsd: Boolean(pleShardPath && tierEntry.supportsLazyPleSsd),
      variant,
      source: "manifest_local",
      warnings,
    },
  };
}

/**
 * Resolves the active local GGUF model (and optional lazy PLE shard) via:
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
  const requireComplete = options.requireCompleteManifestFiles !== false;
  const candidateDirs = collectModelCandidateDirs({
    modelsDir: options.modelsDir,
    resourcesPath: options.resourcesPath,
    workspaceRoots: options.workspaceRoots,
  });

  // 1. Explicit modelPath or COCOON_MODEL_PATH
  const explicitOrEnvPath = options.modelPath ?? env.COCOON_MODEL_PATH?.trim();
  if (explicitOrEnvPath) {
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
    const dirsWithModelDir = Array.from(new Set([path.dirname(resolvedPath), ...candidateDirs]));
    const warnings: string[] = [];

    if (manifestMatch) {
      const { tierEntry, variant } = manifestMatch;
      const pleSpec = variant.files.find((file) => file.role === "ple_ssd");
      let pleShardPath: string | undefined;
      if (options.pleShardPath) {
        const resolvedPle = path.resolve(options.pleShardPath);
        if (!existingFile(resolvedPle)) {
          throw new Error(`Configured PLE shard not found: ${resolvedPle}`);
        }
        pleShardPath = resolvedPle;
      } else if (pleSpec) {
        const pleLookup = findFileInDirs(dirsWithModelDir, pleSpec.filename);
        if (pleLookup.foundPath) {
          pleShardPath = pleLookup.foundPath;
        } else {
          warnings.push(
            `Manifest variant "${variant.id}" references PLE shard "${pleSpec.filename}", which was not found on disk.`,
          );
        }
      }

      return {
        tier: options.tier ?? tierEntry.id,
        variantId: variant.id,
        modelFamily: options.modelFamily ?? tierEntry.modelFamily,
        adapterId: options.adapterId ?? tierEntry.adapterId,
        quantization: variant.quantization,
        license: tierEntry.license,
        modelPath: resolvedPath,
        modelFilename: basename,
        pleShardPath,
        pleShardFilename: pleShardPath ? path.basename(pleShardPath) : undefined,
        draftModelPath: options.draftModelPath ? path.resolve(options.draftModelPath) : undefined,
        defaultContextTokens: tierEntry.defaultContextTokens,
        maxOutputTokens: tierEntry.maxOutputTokens,
        useLazyPleSsd: Boolean(pleShardPath && tierEntry.supportsLazyPleSsd),
        variant,
        source,
        warnings,
      };
    }

    const tier = options.tier ?? "small";
    const tierSpec = MODEL_TIERS[tier];
    const resolvedPle = options.pleShardPath ? path.resolve(options.pleShardPath) : undefined;
    if (resolvedPle && !existingFile(resolvedPle)) {
      throw new Error(`Configured PLE shard not found: ${resolvedPle}`);
    }
    const inferred = inferAdapterIdFromFilename(basename, options.modelFamily);
    const variant = buildSyntheticVariantForExplicitFile(resolvedPath, tier, resolvedPle);

    return {
      tier,
      variantId: options.variantId ?? variant.id,
      modelFamily: options.modelFamily ?? inferred.modelFamily,
      adapterId: options.adapterId ?? inferred.adapterId,
      quantization: variant.quantization,
      license: tierSpec.modelLicense,
      modelPath: resolvedPath,
      modelFilename: basename,
      pleShardPath: resolvedPle,
      pleShardFilename: resolvedPle ? path.basename(resolvedPle) : undefined,
      draftModelPath: options.draftModelPath ? path.resolve(options.draftModelPath) : undefined,
      defaultContextTokens: tierSpec.defaultContextTokens,
      maxOutputTokens: tierSpec.maxOutputTokens,
      useLazyPleSsd: Boolean(resolvedPle),
      variant,
      source,
      warnings,
    };
  }

  // 2. Active installed model tracked in ModelRegistryStore
  if (options.stateDir) {
    const store = new ModelRegistryStore(options.stateDir);
    const tierSearchOrder: TierId[] = options.tier
      ? [options.tier]
      : ["large", "medium", "small"];
    for (const candidateTier of tierSearchOrder) {
      const active = store.getActiveModel(candidateTier);
      if (!active) {
        continue;
      }
      const primary = active.files.find((file) => file.role === "model");
      const ple = active.files.find((file) => file.role === "ple_ssd");
      if (!primary || !existingFile(primary.path)) {
        continue;
      }
      if (ple && !existingFile(ple.path)) {
        continue;
      }

      const tierSpec = MODEL_TIERS[active.tier];
      const manifestVariant =
        manifest && active.sourceKind === "manifest_variant"
          ? manifest.tiers[active.tier]?.variants.find((v) => v.id === active.variantId)
          : undefined;
      const variant =
        manifestVariant ??
        buildSyntheticVariantForExplicitFile(primary.path, active.tier, ple?.path);

      return {
        tier: active.tier,
        variantId: active.variantId,
        modelFamily: options.modelFamily ?? active.modelFamily,
        adapterId: options.adapterId ?? active.adapterId,
        quantization: active.quantization,
        license: active.license,
        modelPath: primary.path,
        modelFilename: primary.filename,
        pleShardPath: options.pleShardPath ? path.resolve(options.pleShardPath) : ple?.path,
        pleShardFilename: ple?.filename,
        draftModelPath: options.draftModelPath ? path.resolve(options.draftModelPath) : undefined,
        defaultContextTokens:
          manifest?.tiers[active.tier]?.defaultContextTokens ?? tierSpec.defaultContextTokens,
        maxOutputTokens:
          manifest?.tiers[active.tier]?.maxOutputTokens ?? tierSpec.maxOutputTokens,
        useLazyPleSsd: Boolean((options.pleShardPath || ple?.path) && active.requiresSsdForLazyPle),
        variant,
        source: "registry",
        warnings: [],
      };
    }
  }

  // 3. Manifest-backed local model resolution (using hardware recommendation when tier is omitted)
  const collectedWarnings: string[] = [];
  if (manifest) {
    const hardware =
      options.hardware ??
      detectHardware({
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
        options.pleShardPath,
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

    const tierOrder: TierId[] = options.tier
      ? [options.tier]
      : recommendation.tier === "large"
        ? ["large", "medium", "small"]
        : recommendation.tier === "medium"
          ? ["medium", "small"]
          : ["small"];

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
          options.pleShardPath,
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
  }

  // 4. Static MODEL_TIERS fallback
  const fallbackTier = options.tier ?? "small";
  const spec = MODEL_TIERS[fallbackTier];
  const primaryLookup = findFileInDirs(candidateDirs, spec.modelFilename);
  if (primaryLookup.foundPath) {
    const resolvedPle = options.pleShardPath
      ? path.resolve(options.pleShardPath)
      : spec.pleFilename
        ? findFileInDirs(candidateDirs, spec.pleFilename).foundPath ?? undefined
        : undefined;
    const variant = buildSyntheticVariantForExplicitFile(
      primaryLookup.foundPath,
      fallbackTier,
      resolvedPle,
    );
    return {
      tier: fallbackTier,
      variantId: variant.id,
      modelFamily: options.modelFamily ?? spec.modelFamily ?? "generic",
      adapterId: options.adapterId ?? spec.adapterId ?? "generic-gguf",
      quantization: spec.quantization ?? variant.quantization,
      license: spec.modelLicense,
      modelPath: primaryLookup.foundPath,
      modelFilename: spec.modelFilename,
      pleShardPath: resolvedPle,
      pleShardFilename: resolvedPle ? path.basename(resolvedPle) : undefined,
      draftModelPath: options.draftModelPath ? path.resolve(options.draftModelPath) : undefined,
      defaultContextTokens: spec.defaultContextTokens,
      maxOutputTokens: spec.maxOutputTokens,
      useLazyPleSsd: Boolean(resolvedPle && spec.supportsLazyPleSsd),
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
