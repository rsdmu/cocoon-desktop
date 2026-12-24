"use strict";

/**
 * All that the page gets from the window, in a sandbox: which system it stands on, where a dropped
 * file is, and the commands of the menu. Everything else goes through the gateway, like in a browser.
 */
const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld(
  "cocoonHost",
  Object.freeze({
    platform: process.platform,
    pathForFile(file) {
      try {
        return webUtils.getPathForFile(file) || null;
      } catch {
        return null;
      }
    },
    onCommand(callback) {
      const listener = (_event, command) => callback(String(command));
      ipcRenderer.on("cocoon-command", listener);
      return () => ipcRenderer.removeListener("cocoon-command", listener);
    },
  }),
);
