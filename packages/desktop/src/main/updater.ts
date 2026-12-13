import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export interface RollbackRecord {
  id?: string;
  previousVersion: string;
  targetVersion: string;
  manifestSha256: string;
  artifactSha256?: string;
  backupDir?: string;
  targetInstallDir?: string;
  platform?: string;
  tier?: string;
  backupFileHashes?: Record<string, string>;
  recordedAt: string;
  stagedArtifactPath?: string;
  rolledBackAt?: string;
}

export interface UpdaterState {
  optInEnabled: false | boolean;
  lastCheckedAt: string | null;
  lastCheckedManifestVersion: string | null;
  rollbackHistory: RollbackRecord[];
}

export interface LocalUpdateCheckResult {
  checked: boolean;
  updateAvailable: boolean;
  currentVersion: string;
  manifestVersion?: string;
  manifestSha256?: string;
  reason: string;
}

export interface StageUpdateParams {
  manifestPath: string;
  artifactPath: string;
  targetInstallDir: string;
  platform: string;
  tier: string;
}

export interface StageUpdateResult {
  ok: boolean;
  staged: boolean;
  previousVersion: string;
  targetVersion?: string;
  manifestSha256?: string;
  artifactSha256?: string;
  backupDir?: string;
  rollbackRecord?: RollbackRecord;
  reason: string;
}

export interface RollbackResult {
  ok: boolean;
  restored: boolean;
  restoredVersion?: string;
  fromVersion?: string;
  backupDir?: string;
  verifiedFiles: number;
  reason: string;
}

type ManifestValidation =
  | { ok: true; version: string; expectedSha256: string }
  | { ok: false; reason: string };

const SHA256_HEX_RE = /^[0-9a-f]{64}$/i;

function sha256Buffer(data: Buffer): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function timingSafeHexEqual(expectedHex: string, actualHex: string): boolean {
  const a = expectedHex.toLowerCase();
  const b = actualHex.toLowerCase();
  if (!SHA256_HEX_RE.test(a) || !SHA256_HEX_RE.test(b) || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

function isWithinDir(candidatePath: string, rootDir: string): boolean {
  const rel = path.relative(path.resolve(rootDir), path.resolve(candidatePath));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function hashDirectoryTree(rootDir: string): Record<string, string> {
  const result: Record<string, string> = {};
  const resolvedRoot = path.resolve(rootDir);
  const walk = (currentDir: string): void => {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      const relPosix = path.relative(resolvedRoot, fullPath).split(path.sep).join("/");
      if (entry.isSymbolicLink()) {
        result[relPosix] = `symlink:${fs.readlinkSync(fullPath)}`;
      } else if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile()) {
        result[relPosix] = sha256Buffer(fs.readFileSync(fullPath));
      }
    }
  };
  walk(resolvedRoot);
  return result;
}

function compareDirectoryHashes(
  expected: Record<string, string>,
  actual: Record<string, string>,
): { match: boolean; mismatchDetail?: string } {
  const expectedKeys = Object.keys(expected).sort();
  const actualKeys = Object.keys(actual).sort();
  if (expectedKeys.length !== actualKeys.length) {
    return {
      match: false,
      mismatchDetail: `File count mismatch (expected ${expectedKeys.length}, found ${actualKeys.length}).`,
    };
  }
  for (let i = 0; i < expectedKeys.length; i += 1) {
    const key = expectedKeys[i];
    if (key !== actualKeys[i]) {
      return { match: false, mismatchDetail: `File set mismatch: expected "${key}", found "${actualKeys[i]}".` };
    }
    if (expected[key] !== actual[key]) {
      return { match: false, mismatchDetail: `Checksum mismatch for "${key}".` };
    }
  }
  return { match: true };
}

function parseAndValidateManifest(
  rawBytes: Buffer,
  platform: string,
  tier: string,
): ManifestValidation {
  let parsed: Record<string, unknown>;
  try {
    const candidate = JSON.parse(rawBytes.toString("utf-8"));
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
      return { ok: false, reason: "Manifest JSON must be an object." };
    }
    parsed = candidate as Record<string, unknown>;
  } catch (err) {
    return { ok: false, reason: `Invalid manifest JSON: ${err instanceof Error ? err.message : String(err)}` };
  }

  if (parsed.schemaVersion !== 1) {
    return { ok: false, reason: `Unsupported manifest schemaVersion: expected 1, got ${String(parsed.schemaVersion)}.` };
  }
  const version = typeof parsed.version === "string" ? parsed.version.trim() : "";
  if (!version) return { ok: false, reason: "Manifest is missing a valid version string." };

  if (Array.isArray(parsed.tiers)) {
    if (parsed.platforms && typeof parsed.platforms === "object") {
      if (!Object.prototype.hasOwnProperty.call(parsed.platforms, platform)) {
        return { ok: false, reason: `Manifest does not support platform "${platform}".` };
      }
    }
    const tierEntry = (parsed.tiers as Array<Record<string, unknown>>).find((e) => e && e.id === tier);
    if (!tierEntry) return { ok: false, reason: `Manifest does not contain tier "${tier}".` };
    const artifacts = tierEntry.artifacts as Record<string, Record<string, unknown>> | undefined;
    const artifactEntry = artifacts?.[platform];
    if (!artifactEntry || typeof artifactEntry !== "object") {
      return { ok: false, reason: `Manifest tier "${tier}" has no artifact entry for platform "${platform}".` };
    }
    const expectedSha256 = typeof artifactEntry.sha256 === "string" ? artifactEntry.sha256.trim() : "";
    if (!SHA256_HEX_RE.test(expectedSha256)) {
      return { ok: false, reason: `Manifest artifact for ${platform}/${tier} is missing a valid 64-character SHA-256 digest.` };
    }
    return { ok: true, version, expectedSha256: expectedSha256.toLowerCase() };
  }

  if (parsed.platform !== platform) {
    return { ok: false, reason: `Manifest platform mismatch: expected "${platform}", got "${String(parsed.platform ?? "")}".` };
  }
  if (parsed.tier !== tier) {
    return { ok: false, reason: `Manifest tier mismatch: expected "${tier}", got "${String(parsed.tier ?? "")}".` };
  }
  const expectedSha256 = typeof parsed.sha256 === "string" ? parsed.sha256.trim() : "";
  if (!SHA256_HEX_RE.test(expectedSha256)) {
    return { ok: false, reason: "Manifest is missing a valid 64-character SHA-256 digest." };
  }
  return { ok: true, version, expectedSha256: expectedSha256.toLowerCase() };
}

function stageVerifiedPayloadIntoDir(params: {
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

function atomicReplaceDirectory(targetDir: string, replacementStageDir: string, swapToken: string): void {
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

/**
 * Explicit opt-in update manifest verifier with staged verification and atomic rollback.
 * Strictly offline by default (optInEnabled: false), never phones home, zero telemetry.
 */
export class CocoonUpdater {
  private readonly dataDir: string;
  private readonly statePath: string;
  private currentVersion: string;
  private state: UpdaterState;

  constructor(dataDir: string, currentVersion: string) {
    this.dataDir = path.resolve(dataDir);
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.statePath = path.join(this.dataDir, "updater-state.json");
    this.currentVersion = currentVersion;
    this.state = this.loadState();
  }

  getStatus(): UpdaterState {
    return {
      ...this.state,
      rollbackHistory: this.state.rollbackHistory.map((r) => ({
        ...r,
        ...(r.backupFileHashes ? { backupFileHashes: { ...r.backupFileHashes } } : {}),
      })),
    };
  }

  setOptIn(enabled: boolean): UpdaterState {
    this.state.optInEnabled = Boolean(enabled);
    this.saveState();
    return this.getStatus();
  }

  verifyLocalManifest(manifestPath: string): LocalUpdateCheckResult {
    if (!this.state.optInEnabled) {
      return {
        checked: false,
        updateAvailable: false,
        currentVersion: this.currentVersion,
        reason: "Update checks are disabled in offline mode.",
      };
    }

    const resolved = path.resolve(manifestPath);
    if (!fs.existsSync(resolved)) {
      return {
        checked: false,
        updateAvailable: false,
        currentVersion: this.currentVersion,
        reason: `Manifest file not found: ${resolved}`,
      };
    }

    const raw = fs.readFileSync(resolved);
    const manifestSha256 = sha256Buffer(raw);
    let parsed: { version?: string };
    try {
      parsed = JSON.parse(raw.toString("utf-8")) as { version?: string };
    } catch (err) {
      return {
        checked: false,
        updateAvailable: false,
        currentVersion: this.currentVersion,
        reason: `Invalid manifest JSON: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
    const manifestVersion = typeof parsed.version === "string" ? parsed.version : "";

    this.state.lastCheckedAt = new Date().toISOString();
    this.state.lastCheckedManifestVersion = manifestVersion || null;
    this.saveState();

    const updateAvailable = Boolean(manifestVersion) && manifestVersion !== this.currentVersion;
    return {
      checked: true,
      updateAvailable,
      currentVersion: this.currentVersion,
      manifestVersion: manifestVersion || undefined,
      manifestSha256,
      reason: updateAvailable
        ? `Version ${manifestVersion} verified locally and ready for manual staging.`
        : `Cocoon ${this.currentVersion} matches the local manifest.`,
    };
  }

  stageVerifiedUpdate(params: StageUpdateParams): StageUpdateResult {
    const fail = (reason: string, extra?: Partial<StageUpdateResult>): StageUpdateResult => ({
      ok: false,
      staged: false,
      previousVersion: this.currentVersion,
      ...extra,
      reason,
    });

    if (!this.state.optInEnabled) {
      return fail("Updates are disabled in offline mode. Opt in explicitly before staging.");
    }

    const resolvedManifest = path.resolve(params.manifestPath);
    const resolvedArtifact = path.resolve(params.artifactPath);
    const resolvedTargetDir = path.resolve(params.targetInstallDir);

    if (!fs.existsSync(resolvedManifest) || !fs.statSync(resolvedManifest).isFile()) {
      return fail(`Manifest file not found: ${resolvedManifest}`);
    }
    if (!fs.existsSync(resolvedArtifact) || !fs.statSync(resolvedArtifact).isFile()) {
      return fail(`Update artifact not found: ${resolvedArtifact}`);
    }
    if (!fs.existsSync(resolvedTargetDir) || !fs.statSync(resolvedTargetDir).isDirectory()) {
      return fail(`Target install directory not found: ${resolvedTargetDir}`);
    }
    if (isWithinDir(this.dataDir, resolvedTargetDir)) {
      return fail("Refusing to stage update because updater state directory resides inside targetInstallDir.");
    }

    const manifestBytes = fs.readFileSync(resolvedManifest);
    const manifestSha256 = sha256Buffer(manifestBytes);
    const validation = parseAndValidateManifest(manifestBytes, params.platform, params.tier);
    if (!validation.ok) return fail(validation.reason, { manifestSha256 });

    const artifactBytes = fs.readFileSync(resolvedArtifact);
    const actualArtifactSha256 = sha256Buffer(artifactBytes);
    if (!timingSafeHexEqual(validation.expectedSha256, actualArtifactSha256)) {
      return fail(
        `Artifact SHA-256 mismatch: expected ${validation.expectedSha256}, got ${actualArtifactSha256}.`,
        { targetVersion: validation.version, manifestSha256, artifactSha256: actualArtifactSha256 },
      );
    }

    const updateId = `upd-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    const rollbackRoot = path.join(this.dataDir, "rollback");
    fs.mkdirSync(rollbackRoot, { recursive: true });
    const backupTmpDir = path.join(rollbackRoot, `.${updateId}.tmp`);
    const backupDir = path.join(rollbackRoot, updateId);
    const stageDir = path.join(
      path.dirname(resolvedTargetDir),
      `.${path.basename(resolvedTargetDir)}.cocoon-stage-${updateId}`,
    );

    try {
      const originalHashes = hashDirectoryTree(resolvedTargetDir);
      fs.cpSync(resolvedTargetDir, backupTmpDir, {
        recursive: true,
        preserveTimestamps: true,
        verbatimSymlinks: true,
      });
      const backupCheck = compareDirectoryHashes(originalHashes, hashDirectoryTree(backupTmpDir));
      if (!backupCheck.match) {
        throw new Error(`Backup snapshot verification failed: ${backupCheck.mismatchDetail ?? "mismatch"}`);
      }
      fs.renameSync(backupTmpDir, backupDir);

      stageVerifiedPayloadIntoDir({
        artifactPath: resolvedArtifact,
        artifactBytes,
        stageDir,
        version: validation.version,
        platform: params.platform,
        tier: params.tier,
        artifactSha256: actualArtifactSha256,
        manifestSha256,
      });
      atomicReplaceDirectory(resolvedTargetDir, stageDir, updateId);

      const previousVersion = this.currentVersion;
      const record: RollbackRecord = {
        id: updateId,
        previousVersion,
        targetVersion: validation.version,
        manifestSha256,
        artifactSha256: actualArtifactSha256,
        backupDir,
        targetInstallDir: resolvedTargetDir,
        platform: params.platform,
        tier: params.tier,
        backupFileHashes: originalHashes,
        recordedAt: new Date().toISOString(),
        stagedArtifactPath: resolvedArtifact,
      };
      this.state.lastCheckedAt = record.recordedAt;
      this.state.lastCheckedManifestVersion = validation.version;
      this.state.rollbackHistory = [record, ...this.state.rollbackHistory].slice(0, 10);
      this.currentVersion = validation.version;
      this.saveState();

      return {
        ok: true,
        staged: true,
        previousVersion,
        targetVersion: validation.version,
        manifestSha256,
        artifactSha256: actualArtifactSha256,
        backupDir,
        rollbackRecord: { ...record, backupFileHashes: { ...originalHashes } },
        reason: `Verified and staged Cocoon ${validation.version} (${params.platform}/${params.tier}) with atomic backup at ${backupDir}.`,
      };
    } catch (err) {
      return fail(`Failed to stage update: ${err instanceof Error ? err.message : String(err)}`, {
        targetVersion: validation.version,
        manifestSha256,
        artifactSha256: actualArtifactSha256,
      });
    } finally {
      if (fs.existsSync(backupTmpDir)) fs.rmSync(backupTmpDir, { recursive: true, force: true });
      if (fs.existsSync(stageDir)) fs.rmSync(stageDir, { recursive: true, force: true });
    }
  }

  rollbackLastUpdate(targetInstallDir: string): RollbackResult {
    const fail = (reason: string, backupDir?: string): RollbackResult => ({
      ok: false,
      restored: false,
      ...(backupDir ? { backupDir } : {}),
      verifiedFiles: 0,
      reason,
    });

    const resolvedTargetDir = path.resolve(targetInstallDir);
    const record =
      this.state.rollbackHistory.find(
        (r) =>
          !r.rolledBackAt &&
          Boolean(r.backupDir) &&
          (!r.targetInstallDir || path.resolve(r.targetInstallDir) === resolvedTargetDir),
      ) ?? this.state.rollbackHistory.find((r) => !r.rolledBackAt && Boolean(r.backupDir));

    if (!record || !record.backupDir) return fail("No rollback backup snapshot is available to restore.");
    const backupDir = path.resolve(record.backupDir);
    if (!fs.existsSync(backupDir) || !fs.statSync(backupDir).isDirectory()) {
      return fail(`Rollback backup directory not found: ${backupDir}`, backupDir);
    }

    const backupHashes = hashDirectoryTree(backupDir);
    if (record.backupFileHashes) {
      const integrity = compareDirectoryHashes(record.backupFileHashes, backupHashes);
      if (!integrity.match) {
        return fail(`Rollback backup integrity check failed: ${integrity.mismatchDetail ?? "mismatch"}`, backupDir);
      }
    }

    const swapToken = `rb-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    const restoreStageDir = path.join(
      path.dirname(resolvedTargetDir),
      `.${path.basename(resolvedTargetDir)}.cocoon-restore-${swapToken}`,
    );

    try {
      fs.cpSync(backupDir, restoreStageDir, {
        recursive: true,
        preserveTimestamps: true,
        verbatimSymlinks: true,
      });
      if (fs.existsSync(resolvedTargetDir)) {
        atomicReplaceDirectory(resolvedTargetDir, restoreStageDir, swapToken);
      } else {
        fs.mkdirSync(path.dirname(resolvedTargetDir), { recursive: true });
        fs.renameSync(restoreStageDir, resolvedTargetDir);
      }

      const restoredHashes = hashDirectoryTree(resolvedTargetDir);
      const verification = compareDirectoryHashes(backupHashes, restoredHashes);
      if (!verification.match) {
        throw new Error(`Post-rollback verification failed: ${verification.mismatchDetail ?? "mismatch"}`);
      }

      const fromVersion = record.targetVersion;
      record.rolledBackAt = new Date().toISOString();
      this.currentVersion = record.previousVersion;
      this.saveState();

      return {
        ok: true,
        restored: true,
        restoredVersion: record.previousVersion,
        fromVersion,
        backupDir,
        verifiedFiles: Object.keys(restoredHashes).length,
        reason: `Atomically rolled back from ${fromVersion} to ${record.previousVersion} (${Object.keys(restoredHashes).length} verified file(s)).`,
      };
    } catch (err) {
      return fail(`Rollback failed: ${err instanceof Error ? err.message : String(err)}`, backupDir);
    } finally {
      if (fs.existsSync(restoreStageDir)) fs.rmSync(restoreStageDir, { recursive: true, force: true });
    }
  }

  recordRollbackPoint(params: {
    targetVersion: string;
    manifestSha256: string;
    stagedArtifactPath?: string;
    backupDir?: string;
    artifactSha256?: string;
  }): RollbackRecord {
    const record: RollbackRecord = {
      id: `rb-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
      previousVersion: this.currentVersion,
      targetVersion: params.targetVersion,
      manifestSha256: params.manifestSha256,
      artifactSha256: params.artifactSha256,
      backupDir: params.backupDir,
      recordedAt: new Date().toISOString(),
      stagedArtifactPath: params.stagedArtifactPath,
    };
    this.state.rollbackHistory = [record, ...this.state.rollbackHistory].slice(0, 10);
    this.saveState();
    return { ...record };
  }

  private loadState(): UpdaterState {
    const defaults: UpdaterState = {
      optInEnabled: false,
      lastCheckedAt: null,
      lastCheckedManifestVersion: null,
      rollbackHistory: [],
    };
    if (!fs.existsSync(this.statePath)) return defaults;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.statePath, "utf-8")) as Partial<UpdaterState>;
      return {
        optInEnabled: Boolean(parsed.optInEnabled),
        lastCheckedAt: parsed.lastCheckedAt ?? null,
        lastCheckedManifestVersion: parsed.lastCheckedManifestVersion ?? null,
        rollbackHistory: Array.isArray(parsed.rollbackHistory) ? parsed.rollbackHistory : [],
      };
    } catch {
      return defaults;
    }
  }

  private saveState(): void {
    const tmpPath = `${this.statePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.state, null, 2), "utf-8");
    fs.renameSync(tmpPath, this.statePath);
  }
}
