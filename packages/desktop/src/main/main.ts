import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { app, BrowserWindow, dialog, nativeTheme, powerMonitor, powerSaveBlocker, screen, session, shell, systemPreferences, type Rectangle } from "electron";
import { diskFull, isDiskFull } from "@cocoon/gateway";
import { compose, type Composed } from "./services/compose.js";
import { createElectronHost, createSafeKeeper } from "./services/hostElectron.js";
import { watchMeeting } from "./services/voice/watch.js";
import { installMenu, type PageCommand } from "./menu.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const MIN = { width: 360, height: 480 };
const START = { width: 1280, height: 840 };
/** `--ct-bg` of the interface: the window has its colour before the page is there. */
const GROUND = { light: "#fcfcfc", dark: "#131314" };
const QUIT_AFTER_MS = 5000;
/** The last words of a meeting reach the disk before the window goes. */
const LAST_WORDS_MS = 5000;
/** The icon of the window on Windows and Linux; a Mac takes that of the app. */
const ICON = path.resolve(here, "../renderer/icon.png");
/** An installed app has its icon in itself; run from the sources, it would wear that of Electron. */
const DOCK_ICON = path.resolve(here, "../../assets/icon/dock.png");

let cocoon: Composed | null = null;
let mainWindow: BrowserWindow | null = null;
/** The address of our own page, without its path. */
let home = "";
let quitting = false;
let meeting: ReturnType<typeof watchMeeting> | null = null;
/** The person is being asked about the meeting, or has let it go. */
let asked: "now" | "yes" | null = null;
let writeBounds = () => {};

const dataDir = () => process.env.COCOON_DATA_DIR ?? path.join(app.getPath("userData"), "cocoon-state");
const ground = () => (nativeTheme.shouldUseDarkColors ? GROUND.dark : GROUND.light);

/** The interface with hot reload and made-up data: the gateway answers to its own pages only. */
function devServer(): URL | null {
  const given = process.env.COCOON_DEV_SERVER_URL;
  if (app.isPackaged || !given?.startsWith("http://127.0.0.1:")) return null;
  return new URL(given);
}

function pageAddress(composed: Composed): URL {
  const page = devServer() ?? new URL(composed.address());
  if (process.platform === "darwin") page.searchParams.set("window", "mac");
  return page;
}

/* Where the window stood last time, if that place is still on a screen. */
const boundsFile = () => path.join(dataDir(), "window.json");

function readBounds(): { bounds: Partial<Rectangle>; maximized: boolean } {
  try {
    const saved = JSON.parse(fs.readFileSync(boundsFile(), "utf-8")) as Rectangle & { maximized?: boolean };
    if (![saved.x, saved.y, saved.width, saved.height].every(Number.isFinite)) throw new Error("unreadable");
    const { workArea } = screen.getDisplayMatching(saved);
    const width = Math.min(Math.max(saved.width, MIN.width), workArea.width);
    const height = Math.min(Math.max(saved.height, MIN.height), workArea.height);
    const x = Math.min(Math.max(saved.x, workArea.x), workArea.x + workArea.width - width);
    const y = Math.min(Math.max(saved.y, workArea.y), workArea.y + workArea.height - height);
    return { bounds: { x, y, width, height }, maximized: saved.maximized === true };
  } catch {
    const { width, height } = screen.getPrimaryDisplay().workAreaSize;
    return { bounds: { width: Math.min(START.width, width), height: Math.min(START.height, height) }, maximized: false };
  }
}

function rememberBounds(window: BrowserWindow): void {
  let timer: NodeJS.Timeout | undefined;
  writeBounds = () => {
    clearTimeout(timer);
    if (window.isDestroyed()) return;
    try {
      fs.writeFileSync(boundsFile(), JSON.stringify({ ...window.getNormalBounds(), maximized: window.isMaximized() }));
    } catch {
      // The next window simply opens at its usual size.
    }
  };
  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(writeBounds, 400);
  };
  window.on("resize", soon);
  window.on("move", soon);
  window.on("close", writeBounds);
}

/** The window shows Cocoon and nothing else: another address goes to the person's browser, when it is secure. */
function keepAtHome(window: BrowserWindow, home: string): void {
  const outside = (url: string) => {
    try {
      const target = new URL(url);
      if (target.protocol === "https:" && !target.username && !target.password) void shell.openExternal(target.href);
    } catch {
      // Not an address.
    }
  };
  const isHome = (url: string) => URL.canParse(url) && new URL(url).origin === home;
  const { webContents } = window;
  webContents.setWindowOpenHandler(({ url }) => {
    if (!isHome(url)) outside(url);
    return { action: "deny" };
  });
  webContents.on("will-navigate", (event) => {
    if (isHome(event.url)) return;
    event.preventDefault();
    outside(event.url);
  });
  webContents.on("will-redirect", (event) => {
    if (!isHome(event.url)) event.preventDefault();
  });
  webContents.on("will-attach-webview", (event) => event.preventDefault());
}

function openWindow(composed: Composed): BrowserWindow {
  const { bounds, maximized } = readBounds();
  const page = pageAddress(composed);
  const window = new BrowserWindow({
    ...bounds,
    minWidth: MIN.width,
    minHeight: MIN.height,
    title: "Cocoon",
    show: false,
    backgroundColor: ground(),
    icon: ICON,
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    autoHideMenuBar: true,
    webPreferences: {
      preload: [path.join(here, "preload.cjs"), path.resolve(here, "../../src/main/preload.cjs")].find((file) => fs.existsSync(file)),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // The Mac checks spelling by itself; elsewhere Chromium would fetch a dictionary from the network.
      spellcheck: process.platform === "darwin",
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });
  home = page.origin;
  keepAtHome(window, home);
  rememberBounds(window);
  if (maximized) window.maximize();
  window.once("ready-to-show", () => window.show());
  window.webContents.on("render-process-gone", (_event, { reason }) => {
    // The work is kept by the gateway: the page comes back with a new key.
    if (reason !== "clean-exit" && !window.isDestroyed()) void window.loadURL(pageAddress(composed).href);
  });
  window.on("close", (event) => {
    if (holdsMeeting(() => window.close())) event.preventDefault();
  });
  window.on("closed", () => {
    if (mainWindow === window) mainWindow = null;
  });
  void window.loadURL(page.href).catch(() => {
    if (!window.isDestroyed()) window.show();
  });
  return window;
}

function showWindow(): BrowserWindow | null {
  if (!cocoon) return null;
  if (!mainWindow) mainWindow = openWindow(cocoon);
  else {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
  return mainWindow;
}

/** A command of the menu; with no window left, one opens first and the command waits for its page. */
function sendCommand(command: PageCommand): void {
  const existed = mainWindow !== null;
  const window = showWindow();
  if (!window) return;
  const send = () => window.webContents.send("cocoon-command", command);
  if (existed && !window.webContents.isLoading()) send();
  else window.webContents.once("did-finish-load", () => setTimeout(send, 500));
}

function followSettings(composed: Composed): void {
  const { bus, settings } = composed.services;
  const apply = () => {
    const now = settings.get();
    nativeTheme.themeSource = now.theme;
    mainWindow?.setBackgroundColor(ground());
    installMenu(now, sendCommand);
  };
  apply();
  bus.on((event) => {
    if (event.type === "settings") apply();
  });
  nativeTheme.on("updated", () => mainWindow?.setBackgroundColor(ground()));
}

/** Work that the disk refuses goes with Cocoon: the person says whether it may. */
function staysOpen(composed: Composed): boolean {
  const french = composed.services.settings.get().locale === "fr";
  const leaves = dialog.showMessageBoxSync({
    type: "warning",
    message: french ? "Votre dernier travail n’est pas encore sur le disque." : "Your last work is not on the disk yet.",
    detail: french
      ? "Le disque est peut-être plein. Libérez de l’espace et gardez Cocoon ouvert : il réessaie de lui-même. Si vous quittez maintenant, ce travail est perdu."
      : "The disk may be full. Free some space and keep Cocoon open: it tries again by itself. If you quit now, this work is lost.",
    buttons: french ? ["Garder ouvert", "Quitter quand même"] : ["Keep open", "Quit anyway"],
    defaultId: 0,
    cancelId: 0,
  }) === 1;
  if (!leaves) showWindow();
  return !leaves;
}

/** A meeting is heard by the window: without it nothing more is recorded. The computer does not sleep meanwhile, though its screen may. */
function followMeeting(composed: Composed): void {
  let awake: number | null = null;
  meeting = watchMeeting(composed.services.bus, (live) => {
    if (live) asked = null;
    if (live) awake = powerSaveBlocker.start("prevent-app-suspension");
    else if (awake !== null) powerSaveBlocker.stop(awake);
  });
}

/** True while a meeting is recorded: the person is asked, once, and `then` runs if the meeting may be put on hold. */
function holdsMeeting(then: () => void): boolean {
  if (!cocoon || !mainWindow || !meeting?.isLive() || asked === "yes") return false;
  if (asked === null) void askToPause(cocoon, mainWindow, meeting).then((may) => may && then());
  return true;
}

/** Without stopping the rest: the sound goes on coming in while the question stands. */
async function askToPause(composed: Composed, window: BrowserWindow, live: NonNullable<typeof meeting>): Promise<boolean> {
  asked = "now";
  const french = composed.services.settings.get().locale === "fr";
  const { response } = await dialog.showMessageBox(window, {
    type: "warning",
    message: french ? "Une réunion est en cours d’enregistrement." : "A meeting is being recorded.",
    detail: french
      ? "Si vous fermez, l’enregistrement est mis en pause. Ce qui a été dit est gardé, et vous pourrez reprendre."
      : "If you close, the recording is paused. What was said is kept, and you can go on with it later.",
    buttons: french ? ["Continuer d’enregistrer", "Mettre en pause et fermer"] : ["Keep recording", "Pause and close"],
    defaultId: 0,
    cancelId: 0,
  });
  if (response !== 1) {
    asked = null;
    return false;
  }
  sendCommand("pauseMeeting");
  await live.over(LAST_WORDS_MS);
  asked = "yes";
  return true;
}

/** Our own page may hear once the files of the voice are there; it asks for the microphone only after a press. */
const hears = (url: string): boolean => cocoon?.services.voice.status()?.state === "ready" && URL.canParse(url) && new URL(url).origin === home;

function denyPermissions(): void {
  // « Copy » buttons write plain words to the clipboard after a click. Besides them, the sound of the microphone, never an image.
  const isCopy = (permission: string) => permission === "clipboard-sanitized-write";
  session.defaultSession.setPermissionRequestHandler((_contents, permission, answer, details) => {
    const { mediaTypes = [], requestingUrl } = details as Electron.MediaAccessPermissionRequest;
    if (permission !== "media" || mediaTypes.join() !== "audio" || !hears(requestingUrl)) return answer(isCopy(permission));
    // The Mac asks the person itself, the first time.
    if (process.platform !== "darwin") return answer(true);
    void systemPreferences.askForMediaAccess("microphone").then(answer, () => answer(false));
  });
  session.defaultSession.setPermissionCheckHandler((_contents, permission, origin, { mediaType }) => isCopy(permission) || (permission === "media" && mediaType === "audio" && hears(origin)));
}

async function start(): Promise<void> {
  denyPermissions();
  if (!app.isPackaged && fs.existsSync(DOCK_ICON)) app.dock?.setIcon(DOCK_ICON);
  const dir = dataDir();
  cocoon = compose({
    dataDir: dir,
    ownDataDir: Boolean(process.env.COCOON_DATA_DIR),
    resourcesPath: process.resourcesPath,
    version: app.getVersion(),
    keeper: createSafeKeeper(dir),
    host: createElectronHost({
      getWindow: () => mainWindow,
      locale: () => cocoon?.services.settings.get().locale ?? "en",
    }),
    client: { kind: "desktop", name: "Cocoon" },
    model: process.env.COCOON_MODEL === "scripted" ? "scripted" : "local",
  });
  await cocoon.start();
  followSettings(cocoon);
  followMeeting(cocoon);
  // Nobody watches the computer any more: no phone keeps a way in.
  powerMonitor.on("lock-screen", () => cocoon?.lock());
  showWindow();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => void showWindow());
  app.on("activate", () => void showWindow());
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
  app.on("before-quit", (event) => {
    if (!cocoon) return;
    event.preventDefault();
    if (quitting || holdsMeeting(() => app.quit()) || (cocoon.unkept() && staysOpen(cocoon))) return;
    quitting = true;
    writeBounds();
    // The gateway keeps the work: once it has written, no page may hold the end back.
    // A moment later, so that the exit is never asked from inside this event.
    const late = new Promise((resolve) => setTimeout(resolve, QUIT_AFTER_MS));
    void Promise.race([cocoon.dispose(), late]).finally(() => setTimeout(() => app.exit(0), 50));
  });
  app
    .whenReady()
    .then(start)
    .catch((error: unknown) => {
      const french = app.getLocale().startsWith("fr");
      const reason = error instanceof Error ? error.message : String(error);
      const advice = isDiskFull(error) ? diskFull().words[french ? "fr" : "en"]
        : french ? "Fermez les autres fenêtres de Cocoon, puis réessayez." : "Close the other Cocoon windows, then try again.";
      dialog.showErrorBox(french ? "Cocoon n’a pas pu démarrer" : "Cocoon could not start", `${advice}\n\n${reason}`);
      app.exit(1);
    });
}
