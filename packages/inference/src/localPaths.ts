import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function existingFile(candidate: string): boolean {
  try {
    return fs.existsSync(candidate) && fs.statSync(candidate).isFile();
  } catch {
    return false;
  }
}

export function existingDirectory(candidate: string): boolean {
  try {
    return fs.existsSync(candidate) && fs.statSync(candidate).isDirectory();
  } catch {
    return false;
  }
}

export function getElectronResourcesPath(): string | undefined {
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
