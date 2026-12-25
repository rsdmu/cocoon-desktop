import path from "node:path";
import {
  loadModelManifest,
  resolveDefaultManifestPath,
  type VersionedModelManifest,
} from "@cocoon/model-manager";
import { existingFile, getElectronResourcesPath, getWorkspaceCandidateRoots } from "./localPaths.js";

export interface ResolveManifestOptions {
  manifestPath?: string;
  resourcesPath?: string;
  env?: NodeJS.ProcessEnv;
  workspaceRoots?: string[];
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
