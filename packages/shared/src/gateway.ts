import type { DiagnosticsInfo, FileGrant, LocaleCode, ModelReadinessStatus, ModelSetupProgressEvent } from "./types.js";
import type {
  Approval,
  CanvasDoc,
  ChangeSet,
  ChatMessage,
  ClientKind,
  Connector,
  Plugin,
  RunStep,
  SessionSummary,
  Settings,
} from "./workspace.js";
import type { Device, DeviceScope } from "./devices.js";
import type { VoiceEvent, VoiceStatus } from "./voice.js";

/**
 * The local gateway: HTTP + server-sent events on 127.0.0.1, the only way from a screen to the work.
 *
 * Every /api route but the three marked « open » wants `Authorization: Bearer <token>`.
 * Requests with a foreign Host or Origin are refused before anything is read.
 * JSON in, JSON out. An error is an `ApiError` with its HTTP status.
 */
export const GATEWAY = {
  port: 47610,
  /** HTTPS on localhost, for the Word pane only. */
  wordPort: 47611,
  /** HTTPS on the local network, closed unless a phone is being paired or is connected. */
  phonePort: 47612,
} as const;

/**
 * Routes. `:x` is a path parameter; → is the answer.
 *
 * open   POST   /api/hello                {key, kind, name}         → HelloResult        one-time key from the URL's #k=
 * open   POST   /api/devices/ask          {kind, name}              → AskResult          Word pane, no key: waits for a yes on the desktop
 * open   POST   /api/devices/ask/:id      {secret}                  → AskState           polled every second
 *        GET    /api/state                                          → AppState
 *        GET    /api/events                                         → text/event-stream of GatewayEvent (fetch + bearer)
 *
 *        GET    /api/sessions?q=                                    → SessionSummary[]
 *        POST   /api/sessions             {title?, memory?: false}  → SessionDetail
 *        GET    /api/sessions/:id                                   → SessionDetail
 *        PATCH  /api/sessions/:id         {title?, pinned?, activeDocId?} → SessionSummary
 *        DELETE /api/sessions/:id                                   → 204
 *        DELETE /api/sessions                                       → 204               deletes the whole history
 *        POST   /api/sessions/:id/messages  SendMessageInput        → {user, assistant: ChatMessage}   202, the rest by events
 *        POST   /api/messages/:id/stop                              → ChatMessage
 *        POST   /api/messages/:id/retry                             → {user, assistant}
 *        POST   /api/messages/:id/remembered/undo                   → ChatMessage        gives back what was there before
 *        POST   /api/messages/:id/offer   {answer: "yes"|"no"}      → ChatMessage
 *
 *        GET    /api/memory                                         → MemoryLine[]       newest first, replaced ones last; this computer only
 *        PATCH  /api/memory/:id           {text}                    → MemoryLine
 *        DELETE /api/memory/:id                                     → 204
 *        DELETE /api/memory                                         → 204
 *        POST   /api/memory/seen          {ids}                     → 204   these lines were shown: they may serve
 *        GET    /api/memory/review                                  → {review: MemoryReview | null}   the last one that changed something
 *        POST   /api/memory/review/:id/undo                         → MemoryLine[]
 *
 *        POST   /api/sessions/:id/docs    {path} | {uploadId} | {kind, title?} | {exampleId} → CanvasDoc   open or start
 *        GET    /api/docs/:id                                       → CanvasDoc
 *        DELETE /api/docs/:id?session=                              → 204               closes it; no file is touched
 *        POST   /api/docs/:id/ops         {baseRevision, ops: DocOp[], step?, join?} → CanvasDoc | 409 stale with `doc`   `step: true`: undone alone, never joined to the edit before or after. `join`: an id made by the window for one dictation; its edits, one after the other, are undone together
 *        POST   /api/docs/:id/undo | /redo                          → CanvasDoc
 *        POST   /api/docs/:id/changes/:setId  {accept?: string[]|"all", reject?: string[]|"all"} → {doc, changeSet}
 *        POST   /api/docs/:id/save        SaveInput                 → SaveResult
 *        GET    /api/docs/:id/download?format=&marked=              → the file; `X-Cocoon-Warnings` when it lost something: encodeURIComponent of a JSON string[]
 *        GET    /api/docs/:id/history                               → HistoryEntry[]
 *        POST   /api/docs/:id/restore     {entryId}                 → CanvasDoc
 *        GET    /api/docs/:id/source                                → the bytes of a `source` doc (PDF, image)
 *        GET    /api/docs/:id/assets/:assetId                       → an image of a text doc
 *        POST   /api/docs/word            {sessionId, title, blocks, host}  → CanvasDoc  the document open in Word, sent by the pane
 *        POST   /api/uploads?name=        raw bytes                 → {uploadId, name, size}
 *
 *        POST   /api/approvals/:id        {approved, reason?}       → Approval
 *
 *        GET    /api/grants                                         → FileGrant[]
 *        POST   /api/grants               {kind: "file"|"folder"}   → {grants: FileGrant[], picked: string[]}  native picker, desktop only (501 `unsupported` elsewhere)
 *        POST   /api/grants/path          {path, kind}              → FileGrant          typed path, this computer only
 *        DELETE /api/grants/:id                                     → 204
 *        POST   /api/reveal               {path}                    → 204                shows the file in its folder
 *        POST   /api/app/remove           {content: ContentAfter}   → RemovalResult      Cocoon leaves this computer, then quits; its window only (501 elsewhere)
 *        GET    /api/replaced                                       → ReplacedCopies     the copies made before a file is replaced
 *        DELETE /api/replaced                                       → ReplacedCopies     deletes them; what could not be deleted is still counted
 *
 *        GET    /api/connectors                                     → Connector[]
 *        PUT    /api/connectors/:id/setup {values: Record<string,string>} → Connector
 *        POST   /api/connectors/:id/connect                         → Connector          state becomes `signing_in` or `on`
 *        POST   /api/connectors/:id/cancel                          → Connector
 *        POST   /api/connectors/:id/disconnect                      → Connector          revokes and forgets the tokens
 *        PATCH  /api/connectors/:id       {readOnly?, capabilities?: Record<string, boolean>} → Connector
 *        GET    /api/connectors/:id/items?q=&kind=                  → ConnectorItem[]
 *
 *        GET    /api/plugins                                        → Plugin[]
 *        POST   /api/plugins              {path} | {uploadId}       → Plugin             state `review`
 *        POST   /api/plugins/:id/accept                             → Plugin             the permissions as shown
 *        PATCH  /api/plugins/:id          {enabled?, settings?, tools?: Record<string, boolean>} → Plugin
 *        DELETE /api/plugins/:id                                    → 204
 *
 *        GET    /api/devices                                        → Device[]
 *        POST   /api/devices/pair         {sessionId, docId?}       → PairingOffer       opens the phone listener
 *        DELETE /api/devices/pair                                   → 204                ends the code shown; a phone that asked goes on waiting
 *        POST   /api/devices/:id/decide   {approved}                → Device
 *        DELETE /api/devices/:id                                    → 204                revokes at once
 *        GET    /api/word                                           → WordStatus
 *        POST   /api/word/install         {trustCertificate: boolean} → WordStatus
 *        POST   /api/word/remove                                    → WordStatus
 *
 *        GET    /api/settings                                       → Settings
 *        PATCH  /api/settings             Partial<Settings>         → Settings
 *        POST   /api/settings/reset       {keys?: string[]}         → Settings
 *        GET    /api/model                                          → ModelReadinessStatus
 *        POST   /api/model/prepare        {upgrade?}                → 202
 *        POST   /api/model/cancel | /rollback                       → ModelReadinessStatus
 *        Voice: the routes stand in `voice.ts`.
 *        GET    /api/diagnostics                                    → DiagnosticsInfo
 *        GET    /api/licences                                       → {text}
 */
export interface HelloResult {
  token: string;
  device: Device;
}

export interface AskResult {
  id: string;
  secret: string;
  code: string;
}

export type AskState = { status: "waiting" } | { status: "refused" } | ({ status: "accepted" } & HelloResult);

export interface Example {
  id: string;
  title: { en: string; fr: string };
  prompt: { en: string; fr: string };
  shortcut: "email" | "word" | "excel" | "powerpoint" | "documents";
}

/** What becomes of what the person made in Cocoon, once the app is removed: it stays, leaves after 90 days, or leaves now. */
export type ContentAfter = "keep" | "days90" | "delete";

/** `busy`: an answer is being written. `failed`: the system refused; nothing has changed. */
export type RemovalResult = { ok: true } | { ok: false; why: "busy" | "failed" };

/** The copies made before a file is replaced, and the room they take on the disk. */
export interface ReplacedCopies {
  files: number;
  bytes: number;
}

export interface HostAbilities {
  /** The window can open the system's own file picker. */
  nativePicker: boolean;
  /** The window can write a PDF by itself; else the browser prints it. */
  pdf: boolean;
  reveal: boolean;
  /** The window can remove Cocoon from this computer, and leaves these choices for the content. Absent: it cannot. */
  removal?: ContentAfter[];
}

export interface AppState {
  version: string;
  settings: Settings;
  sessions: SessionSummary[];
  connectors: Connector[];
  plugins: Plugin[];
  devices: Device[];
  grants: FileGrant[];
  examples: Example[];
  model: ModelReadinessStatus;
  /** Absent: this Cocoon has no voice, or the client is not a window of this computer. No microphone is shown. */
  voice?: VoiceStatus;
  /** Who is asking: this client. */
  me: { deviceId: string; kind: ClientKind; scope: DeviceScope };
  host: HostAbilities;
}

export type GatewayEvent =
  | { type: "hello"; at: string }
  | { type: "ping"; at: string }
  | { type: "session"; session: SessionSummary }
  | { type: "session_deleted"; sessionId: string }
  /** The whole message, on creation and at its end. */
  | { type: "message"; message: ChatMessage }
  /** Words as they come. `offset` is the length before them: a gap means « read it again ». */
  | { type: "delta"; sessionId: string; messageId: string; offset: number; text: string }
  | { type: "step"; sessionId: string; messageId: string; step: RunStep }
  | { type: "doc"; sessionId: string; doc: CanvasDoc; by: { deviceId: string; author: "user" | "cocoon" } }
  | { type: "doc_closed"; sessionId: string; docId: string }
  | { type: "changes"; sessionId: string; changeSet: ChangeSet }
  | { type: "approval"; approval: Approval }
  | { type: "connector"; connector: Connector }
  | { type: "plugin"; plugin: Plugin }
  | { type: "plugin_deleted"; pluginId: string }
  | { type: "device"; device: Device }
  | { type: "settings"; settings: Settings }
  | { type: "grants"; grants: FileGrant[] }
  | { type: "model"; status: ModelReadinessStatus; progress: ModelSetupProgressEvent | null }
  | VoiceEvent;

export type GatewayEventType = GatewayEvent["type"];

export const DEFAULT_SETTINGS: Settings = {
  locale: "en",
  theme: "system",
  textSize: "normal",
  tone: "neutral",
  terminology: [],
  letterhead: { name: "", signature: "" },
  saveFolder: "",
  exportStyle: "clean",
  keepHistoryDays: null,
  shortcuts: {
    send: "Enter",
    newSession: "Mod+N",
    open: "Mod+O",
    save: "Mod+S",
    undo: "Mod+Z",
    redo: "Mod+Shift+Z",
    acceptChange: "Mod+Enter",
    rejectChange: "Mod+Backspace",
    focusChat: "Mod+J",
    focusCanvas: "Mod+K",
    search: "Mod+F",
  },
  onboarded: false,
  nameAsked: false,
  useMemory: true,
  memoryOnPhone: true,
  // Off until it is measured.
  memoryDaily: false,
};

export const say = (words: { en: string; fr: string }, locale: LocaleCode): string => words[locale];
export type { DiagnosticsInfo };
