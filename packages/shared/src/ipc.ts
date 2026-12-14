import type {
  ApprovalDecision,
  ConnectorStatus,
  DiagnosticsInfo,
  EditReceipt,
  FileGrant,
  LocaleCode,
  ModelReadinessStatus,
  ModelSetupProgressEvent,
  TaskRequest,
  TaskResult,
  TaskStreamEvent,
} from "./types.js";

/**
 * Typed Electron IPC contract between preload and main process.
 * Zero raw shell execution or technical model switches are exposed to the renderer.
 */
export const IPC_CHANNELS = {
  GET_STATE: "cocoon:get-state",
  SET_LOCALE: "cocoon:set-locale",
  PICK_FILES: "cocoon:pick-files",
  GRANT_FOLDER: "cocoon:grant-folder",
  REVOKE_GRANT: "cocoon:revoke-grant",
  LOAD_EXAMPLE: "cocoon:load-example",
  RUN_TASK: "cocoon:run-task",
  CANCEL_TASK: "cocoon:cancel-task",
  TASK_STREAM: "cocoon:task-stream",
  APPLY_PREVIEW: "cocoon:apply-preview",
  RESTORE_REVISION: "cocoon:restore-revision",
  LIST_REVISIONS: "cocoon:list-revisions",
  DECIDE_APPROVAL: "cocoon:decide-approval",
  LIST_CONNECTORS: "cocoon:list-connectors",
  TOGGLE_CONNECTOR: "cocoon:toggle-connector",
  GET_DIAGNOSTICS: "cocoon:get-diagnostics",
  GET_LICENSES: "cocoon:get-licenses",
  OPEN_PATH: "cocoon:open-path",
  GET_MODEL_STATUS: "cocoon:get-model-status",
  PREPARE_LOCAL_MODEL: "cocoon:prepare-local-model",
  CANCEL_MODEL_PREPARE: "cocoon:cancel-model-prepare",
  ROLLBACK_LOCAL_MODEL: "cocoon:rollback-local-model",
  MODEL_PROGRESS: "cocoon:model-progress",
} as const;

export interface InitialAppState {
  locale: LocaleCode;
  grants: FileGrant[];
  connectors: ConnectorStatus[];
  examples: Array<{
    id: string;
    titleEn: string;
    titleFr: string;
    shortcut: "email" | "word" | "excel" | "powerpoint" | "documents";
    filePath: string;
    suggestedPromptEn: string;
    suggestedPromptFr: string;
  }>;
  recentReceipts: EditReceipt[];
  firstRun: boolean;
  modelStatus?: ModelReadinessStatus;
}

export interface CocoonBridgeApi {
  getState: () => Promise<InitialAppState>;
  setLocale: (locale: LocaleCode) => Promise<void>;
  pickFiles: () => Promise<string[]>;
  grantFolder: () => Promise<FileGrant | null>;
  revokeGrant: (grantId: string) => Promise<void>;
  loadExample: (exampleId: string) => Promise<{ files: string[]; prompt: string }>;
  runTask: (request: TaskRequest) => Promise<TaskResult>;
  cancelTask: (requestId: string) => Promise<void>;
  onTaskStream: (listener: (event: TaskStreamEvent) => void) => () => void;
  applyPreview: (requestId: string, outputPath?: string) => Promise<EditReceipt>;
  restoreRevision: (revisionId: string) => Promise<EditReceipt>;
  listRevisions: (targetPath: string) => Promise<EditReceipt[]>;
  decideApproval: (decision: ApprovalDecision) => Promise<TaskResult>;
  listConnectors: () => Promise<ConnectorStatus[]>;
  toggleConnector: (
    connectorId: ConnectorStatus["id"],
    enabled: boolean,
  ) => Promise<ConnectorStatus>;
  getDiagnostics: () => Promise<DiagnosticsInfo>;
  getLicenses: () => Promise<string>;
  openPath: (filePath: string) => Promise<void>;
  getModelStatus: () => Promise<ModelReadinessStatus>;
  prepareLocalModel: (options?: { upgrade?: boolean }) => Promise<ModelReadinessStatus>;
  cancelModelPrepare: () => Promise<void>;
  rollbackLocalModel: () => Promise<ModelReadinessStatus>;
  onModelProgress: (listener: (event: ModelSetupProgressEvent) => void) => () => void;
}
