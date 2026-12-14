import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { app, BrowserWindow, dialog, ipcMain, session, shell } from "electron";
import {
  IPC_CHANNELS,
  type ApprovalDecision,
  type ConnectorStatus,
  type InitialAppState,
  type LocaleCode,
  type TaskRequest,
} from "@cocoon/shared";
import { AdapterBridge, resolveRuntimePaths } from "./adapterBridge.js";
import { loadBundledExamples } from "./examplesLoader.js";
import { LocalBackupManager } from "./localBackup.js";
import { ModelLifecycleService } from "./modelLifecycle.js";
import { PermissionStore } from "./permissions.js";
import { TaskCoordinator } from "./taskCoordinator.js";
import { CocoonUpdater } from "./updater.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const CSP_HEADER = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join("; ");

let mainWindow: BrowserWindow | null = null;
let permissions: PermissionStore;
let backups: LocalBackupManager;
let bridge: AdapterBridge;
let coordinator: TaskCoordinator;
let updater: CocoonUpdater;
let modelLifecycle: ModelLifecycleService;

function resolvePreloadPath(): string {
  const candidates = [
    path.join(__dirname, "preload.cjs"),
    path.resolve(__dirname, "../../src/main/preload.cjs"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return candidates[0];
}

function resolveRendererHtml(): string {
  const candidates = [
    path.resolve(__dirname, "../renderer/index.html"),
    path.resolve(__dirname, "../../dist/renderer/index.html"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return candidates[0];
}

function initServices(): void {
  const dataDir =
    process.env.COCOON_DATA_DIR ?? path.join(app.getPath("userData"), "cocoon-state");
  const resourcesPath =
    "resourcesPath" in process ? process.resourcesPath : undefined;
  const runtimePaths = resolveRuntimePaths(dataDir, resourcesPath);

  permissions = new PermissionStore(runtimePaths.dataDir, [runtimePaths.examplesDir]);
  backups = new LocalBackupManager(runtimePaths.dataDir);
  bridge = new AdapterBridge(runtimePaths);
  coordinator = new TaskCoordinator(permissions, backups, bridge);
  updater = new CocoonUpdater(runtimePaths.dataDir, app.getVersion());
  modelLifecycle = new ModelLifecycleService({
    dataDir: runtimePaths.dataDir,
    modelsDir: runtimePaths.modelsDir,
    manifestPath: runtimePaths.manifestPath,
    binDir: runtimePaths.binDir,
    cocoonRoot: runtimePaths.cocoonRoot,
  });
}

function installSecurityHeaders(): void {
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        "Content-Security-Policy": [CSP_HEADER],
      },
    });
  });
}

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1020,
    height: 740,
    minWidth: 780,
    minHeight: 580,
    title: "Cocoon",
    backgroundColor: "#f6f5f1",
    autoHideMenuBar: true,
    webPreferences: {
      preload: resolvePreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  // Never allow unexpected navigations or popup windows
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith("file://")) {
      event.preventDefault();
    }
  });

  win.on("closed", () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  const devUrl = process.env.COCOON_DEV_SERVER_URL;
  if (devUrl && devUrl.startsWith("http://127.0.0.1:")) {
    void win.loadURL(devUrl);
  } else {
    void win.loadFile(resolveRendererHtml());
  }

  return win;
}

function registerIpcHandlers(): void {
  ipcMain.handle(IPC_CHANNELS.GET_STATE, async (): Promise<InitialAppState> => {
    const locale = permissions.getLocale();
    return {
      locale,
      grants: permissions.listGrants(),
      connectors: permissions.listConnectors(),
      examples: loadBundledExamples(bridge.paths.examplesDir, locale),
      recentReceipts: permissions.getRecentReceipts(),
      firstRun: permissions.isFirstRun(),
      modelStatus: modelLifecycle.getStatus(),
    };
  });

  ipcMain.handle(
    IPC_CHANNELS.SET_LOCALE,
    async (_event, locale: LocaleCode): Promise<void> => {
      permissions.setLocale(locale);
    },
  );

  ipcMain.handle(IPC_CHANNELS.PICK_FILES, async (): Promise<string[]> => {
    const result = await dialog.showOpenDialog({
      properties: ["openFile", "multiSelections"],
      filters: [
        {
          name: "Documents",
          extensions: [
            "docx",
            "xlsx",
            "pptx",
            "pdf",
            "eml",
            "txt",
            "md",
            "csv",
            "png",
            "jpg",
            "jpeg",
            "tif",
            "tiff",
          ],
        },
        { name: "All Files", extensions: ["*"] },
      ],
    });
    if (result.canceled) return [];
    for (const filePath of result.filePaths) {
      permissions.grantPath(filePath, "file", false);
    }
    return result.filePaths;
  });

  ipcMain.handle(IPC_CHANNELS.GRANT_FOLDER, async () => {
    const result = await dialog.showOpenDialog({
      properties: ["openDirectory", "createDirectory"],
    });
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return permissions.grantPath(result.filePaths[0], "directory", false);
  });

  ipcMain.handle(
    IPC_CHANNELS.REVOKE_GRANT,
    async (_event, grantId: string): Promise<void> => {
      permissions.revokeGrant(grantId);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.LOAD_EXAMPLE,
    async (_event, exampleId: string): Promise<{ files: string[]; prompt: string }> => {
      const locale = permissions.getLocale();
      const examples = loadBundledExamples(bridge.paths.examplesDir, locale);
      const found = examples.find((e) => e.id === exampleId);
      if (!found) {
        throw new Error(`Bundled example "${exampleId}" not found.`);
      }
      permissions.markOnboardingComplete();
      return {
        files: [found.filePath],
        prompt: locale === "fr" ? found.suggestedPromptFr : found.suggestedPromptEn,
      };
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.RUN_TASK,
    async (event, request: TaskRequest) =>
      coordinator.runTask(request, (streamEvent) => {
        if (!event.sender.isDestroyed()) {
          event.sender.send(IPC_CHANNELS.TASK_STREAM, streamEvent);
        }
      }),
  );

  ipcMain.handle(
    IPC_CHANNELS.CANCEL_TASK,
    async (_event, requestId: string) => coordinator.cancelTask(requestId),
  );

  ipcMain.handle(
    IPC_CHANNELS.APPLY_PREVIEW,
    async (_event, requestId: string, outputPath?: string) =>
      coordinator.applyPreview(requestId, outputPath),
  );

  ipcMain.handle(
    IPC_CHANNELS.RESTORE_REVISION,
    async (_event, revisionId: string) => coordinator.restoreRevision(revisionId),
  );

  ipcMain.handle(
    IPC_CHANNELS.LIST_REVISIONS,
    async (_event, targetPath: string) => permissions.listRevisions(targetPath),
  );

  ipcMain.handle(
    IPC_CHANNELS.DECIDE_APPROVAL,
    async (_event, decision: ApprovalDecision) => coordinator.decideApproval(decision),
  );

  ipcMain.handle(IPC_CHANNELS.LIST_CONNECTORS, async () =>
    permissions.listConnectors(),
  );

  ipcMain.handle(
    IPC_CHANNELS.TOGGLE_CONNECTOR,
    async (_event, connectorId: ConnectorStatus["id"], enabled: boolean) =>
      permissions.toggleConnector(connectorId, enabled),
  );

  ipcMain.handle(IPC_CHANNELS.GET_DIAGNOSTICS, async () => {
    const anyConnected = permissions.listConnectors().some((c) => c.connected);
    const updaterStatus = updater.getStatus();
    const offlineMode = !anyConnected && !updaterStatus.optInEnabled;
    const approvedFolderCount = permissions
      .listGrants()
      .filter((g) => g.kind === "directory").length;
    return bridge.getDiagnostics(app.getVersion(), approvedFolderCount, offlineMode);
  });

  ipcMain.handle(IPC_CHANNELS.GET_LICENSES, async () =>
    bridge.readLicenseNotices(),
  );

  ipcMain.handle(
    IPC_CHANNELS.OPEN_PATH,
    async (_event, filePath: string): Promise<void> => {
      const allowed = permissions.assertPathAllowed(filePath, "read");
      shell.showItemInFolder(allowed);
    },
  );

  ipcMain.handle(IPC_CHANNELS.GET_MODEL_STATUS, async () =>
    modelLifecycle.getStatus(),
  );

  ipcMain.handle(
    IPC_CHANNELS.PREPARE_LOCAL_MODEL,
    async (event, options?: { upgrade?: boolean }) => {
      const status = await modelLifecycle.prepareLocalModel({
        upgrade: options?.upgrade,
        onProgress: (progress) => {
          if (!event.sender.isDestroyed()) {
            event.sender.send(IPC_CHANNELS.MODEL_PROGRESS, progress);
          }
        },
      });
      await bridge.dispose();
      return status;
    },
  );

  ipcMain.handle(IPC_CHANNELS.CANCEL_MODEL_PREPARE, async () => {
    modelLifecycle.cancelPrepare();
  });

  ipcMain.handle(IPC_CHANNELS.ROLLBACK_LOCAL_MODEL, async (event) => {
    const status = await modelLifecycle.rollbackLocalModel((progress) => {
      if (!event.sender.isDestroyed()) {
        event.sender.send(IPC_CHANNELS.MODEL_PROGRESS, progress);
      }
    });
    await bridge.dispose();
    return status;
  });
}

app.on("before-quit", () => {
  modelLifecycle?.cancelPrepare();
  void bridge?.dispose();
});

app.whenReady().then(() => {
  initServices();
  installSecurityHeaders();
  registerIpcHandlers();
  mainWindow = createMainWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
