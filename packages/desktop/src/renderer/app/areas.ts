import type { Attachment, CanvasDoc, ChangeSet, Citation, ConnectorId } from "@cocoon/shared";

/**
 * The seams of the app. Each area is one folder and exports the part named here; the shell
 * loads the pages lazily, so one that fails never takes the others with it.
 *
 *  app/shell/App.tsx          App                                      shell: routes, header, split, theme, shortcuts
 *  app/home/Home.tsx          Home                                     start, conversations, first run (`Onboarding`), files and folders
 *  app/chat/Chat.tsx          Chat {sessionId, place, …}               thread, steps, sources, composer
 *  app/chat/Composer.tsx      Composer {sessionId, place, onSent}      sessionId null: it makes the conversation on the first message
 *  app/approvals/Approval.tsx ApprovalCard {approval, compact?}        what leaves the computer, and the yes or no
 *  app/canvas/Canvas.tsx      Canvas {sessionId, …}                    the document and its bar: tabs, title, tools, save, export, history
 *  app/canvas/text/TextEditor.tsx      TextEditor(EditorProps)
 *  app/canvas/sheet/SheetEditor.tsx    SheetEditor(EditorProps)
 *  app/canvas/slides/SlidesEditor.tsx  SlidesEditor(EditorProps)
 *  app/canvas/email/EmailEditor.tsx    EmailEditor(EditorProps)
 *  app/canvas/source/SourceViewer.tsx  SourceViewer(EditorProps)
 *  app/connectors/Connectors.tsx  ConnectorsPage {id?}; ConnectorPicker {connectorId, onPick, onClose}  (used by the composer)
 *  app/plugins/Plugins.tsx        PluginsPage {id?}
 *  app/devices/Devices.tsx        DevicesPage; PairDialog {open, onClose, sessionId}; DeviceRequests (asks « allow this phone? » from anywhere)
 *  app/settings/Settings.tsx      SettingsPage {section?}
 *  word/WordApp.tsx               WordApp
 */
export interface EditorProps {
  doc: CanvasDoc;
  sessionId: string;
  /** The proposals on this document; the editor draws the pending ones where they stand. */
  changeSets: ChangeSet[];
  readOnly: boolean;
}

/** `foot`: under the document it is about. */
export type ChatPlace = "foot" | "alone" | "word";

/** Hash routes, so that the same page works from the window, a browser and Word. */
export type Route =
  | { page: "home" }
  | { page: "session"; sessionId: string }
  | { page: "connections"; id?: ConnectorId }
  | { page: "plugins"; id?: string }
  | { page: "devices" }
  | { page: "settings"; section?: SettingsSection };

export type SettingsSection = "general" | "writing" | "memory" | "files" | "privacy" | "shortcuts" | "model" | "about";

export function readRoute(hash: string): Route {
  const [page, id] = hash.replace(/^#\/?/, "").split("?")[0].split("/").map(decodeURIComponent);
  switch (page) {
    case "s":
      return id ? { page: "session", sessionId: id } : { page: "home" };
    case "connections":
      return { page: "connections", id: (id || undefined) as ConnectorId | undefined };
    case "plugins":
      return { page: "plugins", id: id || undefined };
    case "devices":
      return { page: "devices" };
    case "settings":
      return { page: "settings", section: (id || undefined) as SettingsSection | undefined };
    default:
      return { page: "home" };
  }
}

export function hrefOf(route: Route): string {
  switch (route.page) {
    case "home":
      return "#/";
    case "session":
      return `#/s/${encodeURIComponent(route.sessionId)}`;
    case "connections":
    case "plugins":
      return `#/${route.page}${route.id ? `/${encodeURIComponent(route.id)}` : ""}`;
    case "devices":
      return "#/devices";
    case "settings":
      return `#/settings${route.section ? `/${route.section}` : ""}`;
  }
}

const goTo = (route: Route, ids: string[]): void => void (window.location.hash = `${hrefOf(route)}?${ids.map(encodeURIComponent).join("&")}`);
/** From an answer: the page of the memory, at the lines that served. */
export const goToMemory = (ids: string[]): void => goTo({ page: "settings", section: "memory" }, ids);
/** From an answer: the conversation where it was said, at the message. */
export const goToMessage = (sessionId: string, messageId: string): void => goTo({ page: "session", sessionId }, [messageId]);
/** What the address asks to be shown on its page: lines of the memory, a message. */
export const sought = (): string[] => (window.location.hash.split("?")[1] ?? "").split("&").filter(Boolean).map(decodeURIComponent);

/** Seen: a second press goes there again, and a reload does not. */
export const soughtSeen = (): void => window.history.replaceState(window.history.state, "", window.location.hash.split("?")[0]);

export function go(route: Route): void {
  window.location.hash = hrefOf(route);
}

/* Small messages between areas that must not import each other. */
interface AreaEvents {
  /** A source was pressed in the conversation: the canvas opens it at that place. */
  citation: { sessionId: string; citation: Citation };
  /** Go to a block, a cell range or a slide of the work. */
  reveal: { docId: string; blockId?: string; /** A cell of that table, « row:column » as its editor counts them. */ cell?: string; /** A field of a PDF form. */ field?: string; range?: { sheetId: string; a1: string }; slideId?: string; page?: number; /** The words quoted, to find them on that page of a source. */ excerpt?: string; /** By a press: it takes the place of what was pressed before and still opens. */ asked?: boolean };
  /** Words put in the composer: an example, a command, « ask about this ». */
  compose: { text: string; focus?: boolean; attachments?: Attachment[]; /** The command `text` names, when it is known: the composer can take it as chosen. */ command?: { pluginId: string; commandId: string } };
}

const target = new EventTarget();
/**
 * Words told before any composer is drawn, « Try it » on the page of a plugin. The frame of the
 * conversation hears them too, and comes first: so each part that comes in time is told, once.
 */
let waiting: { words: AreaEvents["compose"]; until: number } | null = null;
let composers = 0;

export function tell<K extends keyof AreaEvents>(name: K, detail: AreaEvents[K]): void {
  if (name === "compose" && composers === 0) {
    waiting = { words: detail as AreaEvents["compose"], until: Date.now() + 5_000 };
    return;
  }
  if (name === "compose") waiting = null;
  target.dispatchEvent(new CustomEvent(name, { detail }));
}
export function hear<K extends keyof AreaEvents>(name: K, act: (detail: AreaEvents[K]) => void): () => void {
  let on = true;
  const listener = (event: Event) => act((event as CustomEvent<AreaEvents[K]>).detail);
  target.addEventListener(name, listener);
  if (name === "compose") {
    composers += 1;
    queueMicrotask(() => {
      if (on && waiting && Date.now() < waiting.until) act(waiting.words as AreaEvents[K]);
    });
  }
  return () => {
    if (!on) return;
    on = false;
    if (name === "compose") composers -= 1;
    target.removeEventListener(name, listener);
  };
}
