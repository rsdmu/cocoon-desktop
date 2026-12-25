import fs from "node:fs";
import path from "node:path";
import { sha256Buffer, timingSafeHexEqual } from "./updateChecksums.js";

export function stageVerifiedPayloadIntoDir(params: {
  artifactPath: string;
  artifactBytes: Buffer;
  stageDir: string;
  version: string;
  platform: string;
  tier: string;
  artifactSha256: string;
  manifestSha256: string;
}): void {
  const { artifactPath, artifactBytes, stageDir, version, platform, tier, artifactSha256, manifestSha256 } = params;
  fs.mkdirSync(stageDir, { recursive: true });
  const resolvedStage = path.resolve(stageDir);

  let parsedBundle: Record<string, unknown> | null = null;
  if (path.extname(artifactPath).toLowerCase() === ".json" || artifactBytes[0] === 0x7b) {
    try {
      const candidate = JSON.parse(artifactBytes.toString("utf-8"));
      if (
        candidate &&
        typeof candidate === "object" &&
        !Array.isArray(candidate) &&
        candidate.format === "cocoon-bundle-v1" &&
        candidate.files &&
        typeof candidate.files === "object" &&
        !Array.isArray(candidate.files)
      ) {
        parsedBundle = candidate as Record<string, unknown>;
      }
    } catch {
      parsedBundle = null;
    }
  }

  let wroteStagedManifest = false;
  if (parsedBundle) {
    for (const [rawRelPath, entry] of Object.entries(parsedBundle.files as Record<string, unknown>)) {
      if (!rawRelPath || rawRelPath.includes("\0") || path.isAbsolute(rawRelPath)) {
        throw new Error(`Unsafe relative path in update bundle: "${rawRelPath}".`);
      }
      const destPath = path.resolve(resolvedStage, rawRelPath);
      const relCheck = path.relative(resolvedStage, destPath);
      if (!relCheck || relCheck.startsWith("..") || path.isAbsolute(relCheck)) {
        throw new Error(`Path traversal rejected in update bundle: "${rawRelPath}".`);
      }
      fs.mkdirSync(path.dirname(destPath), { recursive: true });

      let fileBuf: Buffer;
      let fileMode: number | undefined;
      if (typeof entry === "string") {
        fileBuf = Buffer.from(entry, "utf-8");
      } else if (entry && typeof entry === "object") {
        const obj = entry as { content?: unknown; encoding?: unknown; mode?: unknown };
        if (typeof obj.content !== "string") throw new Error(`Invalid bundle entry for "${rawRelPath}".`);
        fileBuf = obj.encoding === "base64" ? Buffer.from(obj.content, "base64") : Buffer.from(obj.content, "utf-8");
        if (typeof obj.mode === "number") fileMode = obj.mode;
      } else {
        throw new Error(`Unsupported bundle entry type for "${rawRelPath}".`);
      }
      fs.writeFileSync(destPath, fileBuf);
      if (fileMode !== undefined) fs.chmodSync(destPath, fileMode);
      if (relCheck === "staged-manifest.json") wroteStagedManifest = true;
    }
  } else {
    const artifactDest = path.join(resolvedStage, path.basename(artifactPath));
    fs.writeFileSync(artifactDest, artifactBytes);
    if (!timingSafeHexEqual(artifactSha256, sha256Buffer(fs.readFileSync(artifactDest)))) {
      throw new Error("Staged artifact failed post-write SHA-256 verification.");
    }
  }

  if (!wroteStagedManifest) {
    fs.writeFileSync(
      path.join(resolvedStage, "staged-manifest.json"),
      JSON.stringify(
        {
          schemaVersion: 1,
          version,
          platform,
          tier,
          artifactFilename: path.basename(artifactPath),
          artifactSha256,
          manifestSha256,
          stagedAt: new Date().toISOString(),
        },
        null,
        2,
      ) + "\n",
      "utf-8",
    );
  }
}

export function atomicReplaceDirectory(targetDir: string, replacementStageDir: string, swapToken: string): void {
  const resolvedTarget = path.resolve(targetDir);
  const oldSwapDir = path.join(
    path.dirname(resolvedTarget),
    `.${path.basename(resolvedTarget)}.cocoon-old-${swapToken}`,
  );
  fs.renameSync(resolvedTarget, oldSwapDir);
  try {
    fs.renameSync(replacementStageDir, resolvedTarget);
  } catch (err) {
    try {
      fs.renameSync(oldSwapDir, resolvedTarget);
    } catch {
      // Preserve original error
    }
    throw err;
  }
  fs.rmSync(oldSwapDir, { recursive: true, force: true });
}
