import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { app, BrowserWindow, dialog, powerMonitor, safeStorage, session, shell, type OpenDialogOptions, type Session } from "electron";
import { safeExternal, startApart } from "./hostNode.js";
import { createRemoval, type Removal } from "./removal.js";
import { createFileKeeper, GatewayError, type HostPort, type KeyKeeper } from "@cocoon/gateway";

const FILE_TYPES = ["docx", "xlsx", "pptx", "pdf", "eml", "txt", "md", "csv", "png", "jpg", "jpeg", "tif", "tiff"];
const PRINT_TIMEOUT_MS = 30_000;
const PRINT_SCHEME = "cocoon-print";
/** The page hears that all is well before Cocoon quits. */
const QUIT_AFTER_MS = 500;

/** The strictest page there is: its own styles and pictures given in the text, nothing fetched, nothing run. */
const PRINT_POLICY =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'";

/** Only an installed Cocoon with its content in the usual place: no other folder may ever be deleted. */
function removalHere(): Removal | null {
  const folder = app.getPath("userData");
  if (!app.isPackaged || process.env.COCOON_DATA_DIR || folder !== path.join(app.getPath("appData"), app.getName())) return null;
  return createRemoval({
    platform: process.platform,
    program: process.execPath,
    appImage: process.env.APPIMAGE,
    home: os.homedir(),
    user: os.userInfo().uid,
    folder,
    run: async (command, args) => void (await promisify(execFile)(command, args)),
    leave: startApart,
    trash: (target) => shell.trashItem(target),
  });
}

export function createElectronHost(deps: { getWindow: () => BrowserWindow | null; locale: () => "en" | "fr" }): HostPort {
  const { getWindow } = deps;
  const waiting = new Map<string, string>();
  const removal = removalHere();
  let printing: Session | null = null;

  /** One session in memory, apart from the window's: it knows the pages to print and nothing else. */
  const printSession = (): Session => {
    if (printing) return printing;
    const quiet = session.fromPartition("cocoon-print", { cache: false });
    quiet.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
    quiet.webRequest.onBeforeRequest((details, answer) =>
      answer({ cancel: !details.url.startsWith("data:") && !details.url.startsWith(`${PRINT_SCHEME}:`) }),
    );
    quiet.protocol.handle(PRINT_SCHEME, (request) => {
      const page = waiting.get(new URL(request.url).pathname.replace(/^\/+(page\/)?/, ""));
      return page === undefined
        ? new Response("", { status: 404 })
        : new Response(page, { headers: { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": PRINT_POLICY } });
    });
    printing = quiet;
    return quiet;
  };

  return {
    abilities: () => ({ nativePicker: true, pdf: true, reveal: true, ...(removal ? { removal: removal.choices } : {}) }),

    async pick(kind) {
      const french = deps.locale() === "fr";
      const options: OpenDialogOptions =
        kind === "folder"
          ? { properties: ["openDirectory", "createDirectory"] }
          : {
              properties: ["openFile", "multiSelections"],
              filters: [
                { name: "Documents", extensions: FILE_TYPES },
                { name: french ? "Tous les fichiers" : "All files", extensions: ["*"] },
              ],
            };
      const window = getWindow();
      const result = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options);
      return result.canceled ? [] : result.filePaths;
    },

    async reveal(target) {
      const full = path.resolve(target);
      if (!fs.existsSync(full)) {
        throw new GatewayError("not_found", {
          en: "This file has moved. Open it again.",
          fr: "Ce fichier a été déplacé. Rouvrez-le.",
        });
      }
      shell.showItemInFolder(full);
    },

    async remove(content) {
      if (!removal) throw new Error("This Cocoon cannot remove itself.");
      await removal.begin(content);
      setTimeout(() => app.quit(), QUIT_AFTER_MS);
    },

    async openExternal(url) {
      await shell.openExternal(safeExternal(url));
    },

    onBattery: () => powerMonitor.isOnBatteryPower(),

    async printPdf(html) {
      const quiet = printSession();
      const name = crypto.randomUUID();
      waiting.set(name, html);
      const window = new BrowserWindow({
        show: false,
        width: 816,
        height: 1056,
        webPreferences: { session: quiet, sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false },
      });
      window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      let timer: NodeJS.Timeout | undefined;
      try {
        const late = new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error("The page took too long to print.")), PRINT_TIMEOUT_MS);
        });
        return await Promise.race([
          window.loadURL(`${PRINT_SCHEME}://page/${name}`).then(() =>
            window.webContents.printToPDF({ pageSize: "Letter", printBackground: true, preferCSSPageSize: true, generateTaggedPDF: true }),
          ),
          late,
        ]);
      } finally {
        clearTimeout(timer);
        waiting.delete(name);
        window.destroy();
      }
    },
  };
}

/**
 * The vault's key, wrapped by the system (Keychain, DPAPI, Secret Service). Where the system has
 * nothing to wrap with, the key stays in a file only this person can read.
 */
export function createSafeKeeper(dataDir: string): KeyKeeper {
  const plain = createFileKeeper(dataDir);
  const sealed = path.join(dataDir, "vault-key.sealed");
  const wraps =
    safeStorage.isEncryptionAvailable() &&
    (process.platform !== "linux" || safeStorage.getSelectedStorageBackend() !== "basic_text");
  return {
    masterKey() {
      if (!wraps) return plain.masterKey();
      if (fs.existsSync(sealed)) return Buffer.from(safeStorage.decryptString(fs.readFileSync(sealed)), "base64");
      fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
      const key = crypto.randomBytes(32);
      const draft = `${sealed}.${process.pid}.tmp`;
      fs.writeFileSync(draft, safeStorage.encryptString(key.toString("base64")), { mode: 0o600 });
      fs.renameSync(draft, sealed);
      return key;
    },
  };
}
