import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type {
  ApprovalDecision,
  ConnectorStatus,
  EditReceipt,
  FileGrant,
  LocaleCode,
  PendingApprovalRequest,
} from "@cocoon/shared";

interface PersistedState {
  version: 1;
  locale: LocaleCode;
  firstRun: boolean;
  grants: FileGrant[];
  connectors: ConnectorStatus[];
  recentReceipts: EditReceipt[];
  revisions: Record<string, EditReceipt>;
}

const MAX_RECENT_RECEIPTS = 30;

export function createDefaultConnectors(): ConnectorStatus[] {
  return [
    {
      id: "google_workspace",
      nameEn: "Google Workspace",
      nameFr: "Google Workspace",
      connected: false,
      readOnly: true,
      optional: true,
      descriptionEn:
        "Optional read-only access to Gmail and Drive. Sending or sharing always asks for approval.",
      descriptionFr:
        "Accès facultatif en lecture seule à Gmail et Drive. L'envoi ou le partage demande toujours une approbation.",
    },
    {
      id: "microsoft_365",
      nameEn: "Microsoft 365",
      nameFr: "Microsoft 365",
      connected: false,
      readOnly: true,
      optional: true,
      descriptionEn:
        "Optional read-only access to Outlook and OneDrive. Sending or uploading always asks for approval.",
      descriptionFr:
        "Accès facultatif en lecture seule à Outlook et OneDrive. L'envoi ou le téléversement demande toujours une approbation.",
    },
    {
      id: "browser",
      nameEn: "Web Browser",
      nameFr: "Navigateur Web",
      connected: false,
      readOnly: true,
      optional: true,
      descriptionEn:
        "Optional read-only web lookup when you ask for it. Form submissions always ask for approval.",
      descriptionFr:
        "Consultation Web facultative en lecture seule à votre demande. Toute soumission demande une approbation.",
    },
  ];
}

const realpathNative = fs.realpathSync.native ?? fs.realpathSync;

function normalizePath(inputPath: string): string {
  const resolved = path.resolve(inputPath);
  try {
    return realpathNative(resolved);
  } catch {
    // Target may not exist yet (e.g., new file inside an existing approved parent folder)
    const parent = path.dirname(resolved);
    try {
      return path.join(realpathNative(parent), path.basename(resolved));
    } catch {
      return resolved;
    }
  }
}

function comparePathForPlatform(inputPath: string): string {
  return process.platform === "win32" ? inputPath.toLowerCase() : inputPath;
}

function isWithinDirectory(candidatePath: string, directoryPath: string): boolean {
  const rel = path.relative(
    comparePathForPlatform(directoryPath),
    comparePathForPlatform(candidatePath),
  );
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

export class PermissionStore {
  private readonly statePath: string;
  private readonly dataDir: string;
  private readonly bundledReadOnlyRoots: string[];
  private state: PersistedState;
  private readonly pendingApprovals = new Map<string, PendingApprovalRequest>();

  constructor(dataDir: string, bundledReadOnlyRoots: string[] = []) {
    this.dataDir = path.resolve(dataDir);
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.statePath = path.join(this.dataDir, "cocoon-permissions.json");
    this.bundledReadOnlyRoots = bundledReadOnlyRoots
      .filter((dir) => Boolean(dir))
      .map((dir) => normalizePath(dir));
    this.state = this.loadState();
  }

  getDataDir(): string {
    return this.dataDir;
  }

  getLocale(): LocaleCode {
    return this.state.locale;
  }

  setLocale(locale: LocaleCode): void {
    this.state.locale = locale === "fr" ? "fr" : "en";
    this.state.firstRun = false;
    this.saveState();
  }

  isFirstRun(): boolean {
    return this.state.firstRun;
  }

  markOnboardingComplete(): void {
    if (this.state.firstRun) {
      this.state.firstRun = false;
      this.saveState();
    }
  }

  listGrants(): FileGrant[] {
    return this.state.grants.map((grant) => ({ ...grant }));
  }

  grantPath(
    targetPath: string,
    kind: "file" | "directory",
    readOnly = false,
  ): FileGrant {
    const normalized = normalizePath(targetPath);
    const existing = this.state.grants.find(
      (g) =>
        comparePathForPlatform(normalizePath(g.path)) === comparePathForPlatform(normalized) &&
        g.kind === kind,
    );
    if (existing) {
      if (existing.readOnly && !readOnly) {
        existing.readOnly = false;
        this.saveState();
      }
      return { ...existing };
    }

    const grant: FileGrant = {
      id: `grant-${crypto.randomUUID()}`,
      path: normalized,
      kind,
      grantedAt: new Date().toISOString(),
      readOnly,
    };
    this.state.grants.push(grant);
    this.state.firstRun = false;
    this.saveState();
    return { ...grant };
  }

  revokeGrant(grantId: string): void {
    const before = this.state.grants.length;
    this.state.grants = this.state.grants.filter((g) => g.id !== grantId);
    if (this.state.grants.length !== before) {
      this.saveState();
    }
  }

  isPathAllowed(candidatePath: string, mode: "read" | "write" = "read"): boolean {
    if (!candidatePath || typeof candidatePath !== "string") {
      return false;
    }
    const normalized = normalizePath(candidatePath);

    if (mode === "read") {
      for (const root of this.bundledReadOnlyRoots) {
        if (isWithinDirectory(normalized, root)) {
          return true;
        }
      }
    }

    for (const grant of this.state.grants) {
      if (mode === "write" && grant.readOnly) {
        continue;
      }
      const grantPath = normalizePath(grant.path);
      if (
        grant.kind === "file" &&
        comparePathForPlatform(normalized) === comparePathForPlatform(grantPath)
      ) {
        return true;
      }
      if (grant.kind === "directory" && isWithinDirectory(normalized, grantPath)) {
        return true;
      }
    }

    // Also allow saving/restoring files inside Cocoon's own output directory
    const outputsDir = normalizePath(path.join(this.dataDir, "outputs"));
    if (isWithinDirectory(normalized, outputsDir)) {
      return true;
    }

    return false;
  }

  assertPathAllowed(candidatePath: string, mode: "read" | "write"): string {
    const normalized = normalizePath(candidatePath);
    if (!this.isPathAllowed(normalized, mode)) {
      const verb = mode === "write" ? "write to" : "read";
      throw new Error(
        `Access denied: Cocoon does not have permission to ${verb} "${normalized}". Allow this folder or file first.`,
      );
    }
    return normalized;
  }

  getDefaultOutputDirectory(): string {
    const firstWritableDir = this.state.grants.find(
      (g) => g.kind === "directory" && !g.readOnly,
    );
    if (firstWritableDir) {
      return firstWritableDir.path;
    }
    const outputsDir = path.join(this.dataDir, "outputs");
    fs.mkdirSync(outputsDir, { recursive: true });
    return outputsDir;
  }

  listConnectors(): ConnectorStatus[] {
    return this.state.connectors.map((c) => ({ ...c }));
  }

  toggleConnector(
    connectorId: ConnectorStatus["id"],
    enabled: boolean,
  ): ConnectorStatus {
    const found = this.state.connectors.find((c) => c.id === connectorId);
    if (!found) {
      throw new Error(`Unknown connector: ${connectorId}`);
    }
    found.connected = Boolean(enabled);
    // Connectors remain read-only by default; external actions always require explicit approval.
    found.readOnly = true;
    this.saveState();
    return { ...found };
  }

  createPendingApproval(
    input: Omit<PendingApprovalRequest, "id" | "createdAt">,
  ): PendingApprovalRequest {
    const request: PendingApprovalRequest = {
      ...input,
      id: `approval-${crypto.randomUUID()}`,
      createdAt: new Date().toISOString(),
    };
    this.pendingApprovals.set(request.id, request);
    return { ...request };
  }

  getPendingApproval(requestId: string): PendingApprovalRequest | undefined {
    const found = this.pendingApprovals.get(requestId);
    return found ? { ...found } : undefined;
  }

  consumePendingApproval(decision: ApprovalDecision): PendingApprovalRequest | null {
    const found = this.pendingApprovals.get(decision.requestId);
    if (!found) {
      return null;
    }
    this.pendingApprovals.delete(decision.requestId);
    return { ...found };
  }

  recordReceipt(receipt: EditReceipt): void {
    this.state.revisions[receipt.revisionId] = { ...receipt };
    this.state.recentReceipts = [
      { ...receipt },
      ...this.state.recentReceipts.filter((r) => r.revisionId !== receipt.revisionId),
    ].slice(0, MAX_RECENT_RECEIPTS);
    this.saveState();
  }

  getRevision(revisionId: string): EditReceipt | undefined {
    const found = this.state.revisions[revisionId];
    return found ? { ...found } : undefined;
  }

  listRevisions(targetPath: string): EditReceipt[] {
    const normalized = normalizePath(targetPath);
    return Object.values(this.state.revisions)
      .filter((r) => normalizePath(r.targetPath) === normalized)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  getRecentReceipts(): EditReceipt[] {
    return this.state.recentReceipts.map((r) => ({ ...r }));
  }

  private loadState(): PersistedState {
    const fallback: PersistedState = {
      version: 1,
      locale: "en",
      firstRun: true,
      grants: [],
      connectors: createDefaultConnectors(),
      recentReceipts: [],
      revisions: {},
    };

    if (!fs.existsSync(this.statePath)) {
      return fallback;
    }

    try {
      const raw = fs.readFileSync(this.statePath, "utf-8");
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      const defaults = createDefaultConnectors();
      const mergedConnectors = defaults.map((def) => {
        const saved = parsed.connectors?.find((c) => c.id === def.id);
        return saved
          ? {
              ...def,
              connected: Boolean(saved.connected),
              readOnly: true,
              accountHint: saved.accountHint,
            }
          : def;
      });
      return {
        version: 1,
        locale: parsed.locale === "fr" ? "fr" : "en",
        firstRun: typeof parsed.firstRun === "boolean" ? parsed.firstRun : true,
        grants: Array.isArray(parsed.grants) ? parsed.grants : [],
        connectors: mergedConnectors,
        recentReceipts: Array.isArray(parsed.recentReceipts)
          ? parsed.recentReceipts.slice(0, MAX_RECENT_RECEIPTS)
          : [],
        revisions:
          parsed.revisions && typeof parsed.revisions === "object"
            ? parsed.revisions
            : {},
      };
    } catch {
      return fallback;
    }
  }

  private saveState(): void {
    const tmpPath = `${this.statePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.state, null, 2), "utf-8");
    fs.renameSync(tmpPath, this.statePath);
  }
}
