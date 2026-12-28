import fs from "node:fs";
import path from "node:path";
import { defaultModelAdapterRegistry } from "@cocoon/model-adapters";
import type {
  ModelFileSpec,
  ModelTierEntry,
  ModelVariantSpec,
  VersionedModelManifest,
} from "@cocoon/model-manager";
import type { TierId } from "@cocoon/shared";
import { existingFile, getElectronResourcesPath, getWorkspaceCandidateRoots } from "./localPaths.js";

function fileMeetsExpectedSize(candidate: string, expectedSizeBytes: number): boolean {
  try {
    const stat = fs.statSync(candidate);
    return stat.isFile() && stat.size >= expectedSizeBytes;
  } catch {
    return false;
  }
}

export function collectModelCandidateDirs(options: {
  modelsDir?: string;
  resourcesPath?: string;
  workspaceRoots?: string[];
  stateDir?: string;
}): string[] {
  const dirs: string[] = [];
  // Where the app downloads them, first as it does itself: they may lie there while no record says so.
  if (options.stateDir) {
    dirs.push(path.resolve(options.stateDir, "models"));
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

export function findFileInDirs(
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

export function findVariantByFilename(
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

export function buildSyntheticVariantForExplicitFile(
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

export function inferAdapterIdFromFilename(filename: string, fallbackFamily?: string): {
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
