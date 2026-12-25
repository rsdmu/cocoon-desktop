import fs from "node:fs";
import path from "node:path";
import { resolvePlatformId } from "@cocoon/hardware";
import type { PlatformId } from "@cocoon/shared";
import {
  existingDirectory,
  existingFile,
  getElectronResourcesPath,
  getWorkspaceCandidateRoots,
} from "./localPaths.js";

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

const MAX_RECURSIVE_SEARCH_DEPTH = 5;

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
