/**
 * Core shared domain types for Cocoon.
 * Used by the desktop, the local model packages and the document adapters.
 */

export type LocaleCode = "en" | "fr";

export type TierId = "small" | "medium" | "large";

export type PlatformId =
  | "macos-arm64"
  | "macos-x64"
  | "windows-x64"
  | "windows-arm64"
  | "linux-x64"
  | "linux-arm64";

export type TaskShortcut =
  | "email"
  | "word"
  | "excel"
  | "powerpoint"
  | "documents";

export interface ModelTierSpec {
  id: TierId;
  displayNameEn: string;
  displayNameFr: string;
  targetRamGb: number;
  defaultContextTokens: number;
  maxOutputTokens: number;
  modelRepo: string;
  modelRevision: string;
  modelFilename: string;
  modelFamily?: string;
  adapterId?: string;
  quantization?: string;
  pleFilename?: string;
  pleSha256?: string;
  pleSizeBytes?: number;
  supportsLazyPleSsd?: boolean;
  modelLicense: string;
  modelSha256: string;
  modelSizeBytes: number;
  estimatedDownloadBytes: Partial<Record<PlatformId, number>> & {
    "macos-arm64": number;
    "windows-x64": number;
  };
  estimatedInstalledBytes: Partial<Record<PlatformId, number>> & {
    "macos-arm64": number;
    "windows-x64": number;
  };
  cpuOnlyCapable: boolean;
  notesEn: string;
  notesFr: string;
}

export interface FileGrant {
  id: string;
  path: string;
  kind: "file" | "directory";
  grantedAt: string;
  readOnly: boolean;
}

export interface Citation {
  sourcePath: string;
  fileName: string;
  location: string; // e.g. "page 3, line 12" or "paragraph 5" or "Sheet1!B4"
  excerpt: string;
  confidence?: number;
  /** Said in a recording, at this second. `sourcePath` is then the id of the recording. */
  at?: number;
}

export interface EditReceipt {
  targetPath: string;
  backupPath: string | null;
  revisionId: string;
  previousSha256: string | null;
  newSha256: string;
  createdAt: string;
  summary: string;
  unsupportedWarnings: string[];
}

export interface PendingApprovalRequest {
  id: string;
  actionType: "send_email" | "upload_file" | "share_file" | "delete_file" | "browser_submit";
  connectorId: "local" | "google_workspace" | "microsoft_365" | "browser";
  title: string;
  summary: string;
  targetDescription: string;
  payloadPreview: string;
  createdAt: string;
}

export interface ApprovalDecision {
  requestId: string;
  approved: boolean;
  decidedAt: string;
  reason?: string;
}

export interface DiagnosticsInfo {
  appVersion: string;
  tier: TierId;
  platform: string;
  arch: string;
  totalRamGb: number;
  cpuCores: number;
  runtimeEngine: string;
  runtimeVersion: string;
  modelFilename: string;
  modelLicense: string;
  modelLoaded: boolean;
  executionMode: "cpu" | "auto_gpu";
  contextTokens: number;
  offlineMode: boolean;
  telemetryEnabled: false;
  approvedFolderCount: number;
}

export interface ModelReadinessStatus {
  ready: boolean;
  recommendedTier: TierId;
  recommendedVariantId: string;
  activeTier: TierId | null;
  activeVariantId: string | null;
  activeQuantization: string | null;
  installedModelPresent: boolean;
  runtimePresent: boolean;
  canUpgradePrecision: boolean;
  upgradeTargetQuantization: string | null;
  canRollback: boolean;
  rollbackCount: number;
  warningsEn: string[];
  warningsFr: string[];
  storageIsSsd: boolean;
  freeDiskGb: number;
  totalRamGb: number;
  /** What is already on the disk of the version for this computer: it is not downloaded twice. */
  keptBytes: number;
  /** Nothing here speeds up the answers: said before the download. */
  slow?: true;
  /**
   * What the model learned for Cocoon: « on » when it is used, « off » when it could be. Absent when there is none for this version.
   * An upgrade puts it on, and the way back puts it off.
   */
  training?: "on" | "off";
}

/** Why the files of the assistant did not arrive, by what the person can do about it. */
export type SetupFailure = "network" | "space" | "damaged" | "other";

export interface ModelSetupProgressEvent {
  operation: "install" | "upgrade" | "rollback";
  phase:
    | "checking"
    | "downloading"
    | "verifying"
    | "activating"
    | "done"
    | "error"
    | "cancelled";
  /** Only with the phase `error`. */
  why?: SetupFailure;
  filename?: string;
  bytesDownloaded: number;
  totalBytes: number;
  percent: number;
  messageEn: string;
  messageFr: string;
}
