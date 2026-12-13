"use strict";

/**
 * Sandboxed CommonJS preload script exposing ONLY Cocoon's typed IPC bridge.
 * contextIsolation: true, nodeIntegration: false, sandbox: true.
 * Zero raw shell, Node filesystem, or arbitrary IPC channel access is exposed.
 */
const { contextBridge, ipcRenderer } = require("electron");

const CHANNELS = Object.freeze({
  GET_STATE: "cocoon:get-state",
  SET_LOCALE: "cocoon:set-locale",
  PICK_FILES: "cocoon:pick-files",
  GRANT_FOLDER: "cocoon:grant-folder",
  REVOKE_GRANT: "cocoon:revoke-grant",
  LOAD_EXAMPLE: "cocoon:load-example",
  RUN_TASK: "cocoon:run-task",
  CANCEL_TASK: "cocoon:cancel-task",
  APPLY_PREVIEW: "cocoon:apply-preview",
  RESTORE_REVISION: "cocoon:restore-revision",
  LIST_REVISIONS: "cocoon:list-revisions",
  DECIDE_APPROVAL: "cocoon:decide-approval",
  LIST_CONNECTORS: "cocoon:list-connectors",
  TOGGLE_CONNECTOR: "cocoon:toggle-connector",
  GET_DIAGNOSTICS: "cocoon:get-diagnostics",
  GET_LICENSES: "cocoon:get-licenses",
  OPEN_PATH: "cocoon:open-path",
});

const cocoonApi = Object.freeze({
  getState: () => ipcRenderer.invoke(CHANNELS.GET_STATE),
  setLocale: (locale) => ipcRenderer.invoke(CHANNELS.SET_LOCALE, locale),
  pickFiles: () => ipcRenderer.invoke(CHANNELS.PICK_FILES),
  grantFolder: () => ipcRenderer.invoke(CHANNELS.GRANT_FOLDER),
  revokeGrant: (grantId) => ipcRenderer.invoke(CHANNELS.REVOKE_GRANT, grantId),
  loadExample: (exampleId) => ipcRenderer.invoke(CHANNELS.LOAD_EXAMPLE, exampleId),
  runTask: (request) => ipcRenderer.invoke(CHANNELS.RUN_TASK, request),
  cancelTask: (requestId) => ipcRenderer.invoke(CHANNELS.CANCEL_TASK, requestId),
  applyPreview: (requestId, outputPath) =>
    ipcRenderer.invoke(CHANNELS.APPLY_PREVIEW, requestId, outputPath),
  restoreRevision: (revisionId) =>
    ipcRenderer.invoke(CHANNELS.RESTORE_REVISION, revisionId),
  listRevisions: (targetPath) =>
    ipcRenderer.invoke(CHANNELS.LIST_REVISIONS, targetPath),
  decideApproval: (decision) =>
    ipcRenderer.invoke(CHANNELS.DECIDE_APPROVAL, decision),
  listConnectors: () => ipcRenderer.invoke(CHANNELS.LIST_CONNECTORS),
  toggleConnector: (connectorId, enabled) =>
    ipcRenderer.invoke(CHANNELS.TOGGLE_CONNECTOR, connectorId, enabled),
  getDiagnostics: () => ipcRenderer.invoke(CHANNELS.GET_DIAGNOSTICS),
  getLicenses: () => ipcRenderer.invoke(CHANNELS.GET_LICENSES),
  openPath: (filePath) => ipcRenderer.invoke(CHANNELS.OPEN_PATH, filePath),
});

contextBridge.exposeInMainWorld("cocoon", cocoonApi);
