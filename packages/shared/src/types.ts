/**
 * Core shared domain types for Cocoon.
 * Used across Electron main/renderer, Goose inference orchestration, and MCP adapters.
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

export type ActionSafetyClass =
  | "read_only"
  | "local_write_recoverable"
  | "external_action";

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

export interface PreviewArtifact {
  kind: "text" | "email" | "docx" | "xlsx" | "pptx" | "search_results" | "diff";
  title: string;
  summary: string;
  contentText: string;
  diffText?: string;
  proposedOutputPath?: string;
  citations: Citation[];
  unsupportedWarnings: string[];
  emailDraft?: {
    to: string[];
    cc: string[];
    subject: string;
    body: string;
    emlPath?: string;
  };
  pendingAction?: PendingApprovalRequest;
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

export interface ConnectorStatus {
  id: "google_workspace" | "microsoft_365" | "browser";
  nameEn: string;
  nameFr: string;
  connected: boolean;
  readOnly: boolean;
  accountHint?: string;
  optional: true;
  descriptionEn: string;
  descriptionFr: string;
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

export interface TaskRequest {
  id: string;
  prompt: string;
  shortcut?: TaskShortcut;
  locale: LocaleCode;
  selectedFiles: string[];
  outputDirectory?: string;
}

export interface TaskResult {
  requestId: string;
  status: "completed" | "needs_approval" | "cancelled" | "error";
  preview?: PreviewArtifact;
  receipt?: EditReceipt;
  errorMessage?: string;
  durationMs: number;
}

export type TaskStreamPhase =
  | "starting"
  | "thinking"
  | "streaming"
  | "tool_call"
  | "tool_result"
  | "finalizing"
  | "done"
  | "error";

export interface TaskStreamEvent {
  requestId: string;
  phase: TaskStreamPhase;
  tokenDelta?: string;
  accumulatedText?: string;
  toolName?: string;
  toolSummary?: string;
  turnIndex?: number;
  message?: string;
  timestamp: string;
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
}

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
  filename?: string;
  bytesDownloaded: number;
  totalBytes: number;
  percent: number;
  messageEn: string;
  messageFr: string;
}
