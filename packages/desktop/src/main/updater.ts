import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export interface RollbackRecord {
  previousVersion: string;
  targetVersion: string;
  manifestSha256: string;
  recordedAt: string;
  stagedArtifactPath?: string;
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

/**
 * Explicit opt-in update manifest verifier with staged rollback record.
 *
 * Strictly offline by default:
 * - Disabled on install (optInEnabled: false)
 * - NEVER phones home on startup
 * - Zero references to upstream Goose updater or telemetry
 */
export class CocoonUpdater {
  private readonly statePath: string;
  private readonly currentVersion: string;
  private state: UpdaterState;

  constructor(dataDir: string, currentVersion: string) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.statePath = path.join(dataDir, "updater-state.json");
    this.currentVersion = currentVersion;
    this.state = this.loadState();
  }

  getStatus(): UpdaterState {
    return {
      ...this.state,
      rollbackHistory: this.state.rollbackHistory.map((r) => ({ ...r })),
    };
  }

  setOptIn(enabled: boolean): UpdaterState {
    this.state.optInEnabled = Boolean(enabled);
    this.saveState();
    return this.getStatus();
  }

  /**
   * Verifies a user-provided local release-manifest.json offline without network requests.
   */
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
    const manifestSha256 = crypto.createHash("sha256").update(raw).digest("hex");
    const parsed = JSON.parse(raw.toString("utf-8")) as { version?: string };
    const manifestVersion = typeof parsed.version === "string" ? parsed.version : "";

    this.state.lastCheckedAt = new Date().toISOString();
    this.state.lastCheckedManifestVersion = manifestVersion || null;
    this.saveState();

    const updateAvailable =
      Boolean(manifestVersion) && manifestVersion !== this.currentVersion;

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

  recordRollbackPoint(params: {
    targetVersion: string;
    manifestSha256: string;
    stagedArtifactPath?: string;
  }): RollbackRecord {
    const record: RollbackRecord = {
      previousVersion: this.currentVersion,
      targetVersion: params.targetVersion,
      manifestSha256: params.manifestSha256,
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
    if (!fs.existsSync(this.statePath)) {
      return defaults;
    }
    try {
      const parsed = JSON.parse(
        fs.readFileSync(this.statePath, "utf-8"),
      ) as Partial<UpdaterState>;
      return {
        optInEnabled: Boolean(parsed.optInEnabled),
        lastCheckedAt: parsed.lastCheckedAt ?? null,
        lastCheckedManifestVersion: parsed.lastCheckedManifestVersion ?? null,
        rollbackHistory: Array.isArray(parsed.rollbackHistory)
          ? parsed.rollbackHistory
          : [],
      };
    } catch {
      return defaults;
    }
  }

  private saveState(): void {
    const tmpPath = `${this.statePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.state, null, 2), "utf-8");
    fs.renameSync(tmpPath, this.statePath);
  }
}
