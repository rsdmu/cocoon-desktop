import type {
  ApprovalDecision,
  Citation,
  EditReceipt,
  FileGrant,
  LocaleCode,
  PendingApprovalRequest,
  TaskShortcut,
} from "./types.js";
import type { FormField } from "./formField.js";
import type { MemoryTold } from "./memory.js";

/**
 * The workspace: one conversation on the right, one piece of work on the left.
 * Every client (desktop window, browser, Word pane, phone) reads and writes these types
 * through the local gateway. Text shown to a person comes in both languages.
 */
export interface Bilingual {
  en: string;
  fr: string;
}

/* ───────── The work on the left ───────── */

/** Who wrote a block, a cell or a slide. `source` is the file as it was opened. */
export type Author = "source" | "user" | "cocoon";

export interface TextRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
}

export type Block =
  | { id: string; type: "heading"; level: 1 | 2 | 3; runs: TextRun[]; author: Author }
  | { id: string; type: "paragraph"; runs: TextRun[]; author: Author; align?: "left" | "center" | "right" }
  | { id: string; type: "list_item"; ordered: boolean; indent: number; runs: TextRun[]; author: Author }
  | { id: string; type: "quote"; runs: TextRun[]; author: Author }
  | { id: string; type: "table"; headers: string[]; rows: string[][]; author: Author }
  | { id: string; type: "image"; assetId: string; alt: string; caption?: string; author: Author };

export type CellFill = "red" | "yellow" | "green";

/** `formula` starts with "=". `value` is always the calculated result, never the model's guess. */
export interface Cell {
  value: string | number | boolean | null;
  formula?: string;
  format?: "general" | "number" | "currency" | "percent" | "date";
  bold?: boolean;
  /** A colour behind the cell. Never the only sign of something: a word in the sheet or in the answer says it too. */
  fill?: CellFill;
  /** An error of calculation: "#DIV/0!", "#REF!", "#NAME?" (not supported). */
  error?: string;
  author?: Author;
  /**
   * Where the value was read: the invoice, and its line. It moves with the cell, and goes when another value takes the
   * place of this one. Never on a total, nor in a saved file. A phone is given the name of the file, not its place.
   */
  from?: Citation;
}

export interface SheetChart {
  id: string;
  type: "bar" | "line" | "pie";
  title: string;
  /** A1 ranges inside the same sheet, header included. */
  labelsRange: string;
  valuesRanges: string[];
}

export interface Sheet {
  id: string;
  name: string;
  /** Dense rows; a row can be shorter than the widest one. */
  rows: Cell[][];
  columnWidths?: number[];
  charts: SheetChart[];
}

export interface Slide {
  id: string;
  layout: "title" | "content" | "two_columns" | "table" | "chart";
  title: string;
  bullets: string[];
  bulletsRight?: string[];
  table?: { headers: string[]; rows: string[][] };
  chart?: { type: "bar" | "line" | "pie"; labels: string[]; series: Array<{ name: string; values: number[] }> };
  notes: string;
  author: Author;
}

export interface EmailContent {
  to: string[];
  cc: string[];
  subject: string;
  blocks: Block[];
  /** The message this one answers, when there is one. */
  replyTo?: { from: string; subject: string; date: string; text: string };
}

/** A source: a PDF, a scan or an image, with its words found on this computer. Only the fields of a form can be written. */
export interface SourcePage {
  number: number;
  text: string;
  /** True when the words come from OCR. */
  ocr: boolean;
}

export type DocContent =
  | { kind: "text"; blocks: Block[] }
  | { kind: "sheet"; sheets: Sheet[] }
  | { kind: "slides"; slides: Slide[] }
  | { kind: "email"; email: EmailContent }
  | { kind: "source"; mime: string; pages: SourcePage[]; fields?: FormField[] };

export type DocKind = DocContent["kind"];

/** Where the work lives: a draft of Cocoon, a file on this computer, or the document open in Word. */
export type DocOrigin = "draft" | "file" | "word";

export interface CanvasDoc {
  id: string;
  title: string;
  origin: DocOrigin;
  /** The file it was opened from. Never changed unless the person saves over it. */
  sourcePath: string | null;
  /** The last file written from it. */
  savedPath: string | null;
  /** Goes up by one at each change. Every write names the one it read. */
  revision: number;
  savedRevision: number;
  content: DocContent;
  /** What the opener could not keep (macros, embedded objects…), in plain words. */
  warnings: Bilingual[];
  /** The disk refuses its last changes, most often because it is full: they are in memory only, and tried again. Absent once they are written, at the same revision. */
  unwritten?: true;
  createdAt: string;
  updatedAt: string;
  canUndo: boolean;
  canRedo: boolean;
}

export interface DocSummary {
  id: string;
  title: string;
  kind: DocKind;
  origin: DocOrigin;
  sourcePath: string | null;
  updatedAt: string;
  unsaved: boolean;
}

export interface TableCell {
  row: number;
  col: number;
  text: string;
}

/** What a person does by hand. Ids of new blocks are made by the client (`newId("b")`). */
export type DocOp =
  | { op: "set_title"; title: string }
  | { op: "replace_block"; blockId: string; block: Block }
  | { op: "insert_block"; afterId: string | null; block: Block }
  | { op: "delete_block"; blockId: string }
  | { op: "move_block"; blockId: string; afterId: string | null }
  /**
   * Cells of a table in a text; row 0 is its headers. One op for each answer of a form, so that each is accepted alone.
   * `beside`: the words of the label the answer belongs to; when they are not in its row or its column any more, the op is stale.
   */
  | { op: "set_table_cells"; blockId: string; cells: TableCell[]; beside?: string; author?: Author }
  /** Fields of a PDF form. One op for each answer. `beside`: the name of the field, when its label does not say enough. */
  | { op: "set_fields"; fields: Array<{ id: string; value: string }>; beside?: string }
  | { op: "set_cells"; sheetId: string; cells: Array<{ row: number; col: number; cell: Cell | null }> }
  | { op: "insert_rows" | "delete_rows" | "insert_cols" | "delete_cols"; sheetId: string; at: number; count: number }
  | { op: "add_sheet"; sheet: Sheet; at?: number }
  | { op: "rename_sheet"; sheetId: string; name: string }
  | { op: "delete_sheet"; sheetId: string }
  | { op: "set_charts"; sheetId: string; charts: SheetChart[] }
  | { op: "replace_slide"; slideId: string; slide: Slide }
  | { op: "insert_slide"; afterId: string | null; slide: Slide }
  | { op: "delete_slide"; slideId: string }
  | { op: "move_slide"; slideId: string; afterId: string | null }
  | { op: "set_email"; to?: string[]; cc?: string[]; subject?: string };

/** One proposal of Cocoon. It is a `DocOp` that waits: accepting it applies the op. */
export interface Change {
  id: string;
  op: DocOp;
  /** What stands there now, and what would, in plain text, for a diff and a screen reader. */
  before: string;
  after: string;
  /** Why, in the language of the conversation, when Cocoon said it. */
  reason?: string;
  /** Where the new words were read, when they come from a file: the answer to a blank of a form. */
  sources?: Citation[];
  /** `replaced`: a later proposal says it again, with more; the person refused nothing. */
  status: "pending" | "accepted" | "rejected" | "stale" | "replaced";
}

export interface ChangeSet {
  id: string;
  docId: string;
  sessionId: string;
  messageId: string;
  baseRevision: number;
  summary: string;
  changes: Change[];
  createdAt: string;
}

/* ───────── The conversation on the right ───────── */

export type Attachment =
  | { kind: "file"; path: string; name: string }
  | { kind: "folder"; path: string; name: string }
  | { kind: "upload"; uploadId: string; name: string }
  | { kind: "connector"; connectorId: ConnectorId; name: string; itemId?: string; query?: string }
  | { kind: "doc"; docId: string; name: string };

/** What is selected on the left when the person writes: « make this shorter » is about it. */
export interface Selection {
  docId: string;
  blockIds?: string[];
  range?: { sheetId: string; a1: string };
  slideId?: string;
  text: string;
}

export interface RunStep {
  id: string;
  kind: "read" | "search" | "think" | "write" | "tool" | "connector" | "plugin" | "approval";
  label: Bilingual;
  detail?: string;
  status: "running" | "done" | "failed" | "waiting";
  startedAt: string;
  endedAt?: string;
}

/** One place where two versions of a text do not say the same. */
export interface Difference {
  id: string;
  /** `moved`: the same words at another place. A passage that moved and changed is `changed`. */
  kind: "changed" | "added" | "removed" | "moved";
  /**
   * The sentence, the line or the row that differs, whole, in its exact words: `diffWords` says which ones changed.
   * `before` is empty for what was added, `after` for what was removed.
   */
  before: string;
  after: string;
  /** In plain words, by the model and checked. Absent: the exact words stand alone. */
  say?: string;
  /** Where it stands: `from` in the older version, `to` in the newer one. */
  from?: Citation;
  to?: Citation;
}

/** Two versions of one text side by side. Code found every difference, not the model. */
export interface Comparison {
  before: { sourcePath: string; fileName: string };
  after: { sourcePath: string; fileName: string };
  /** In the order of the newer version; what was removed stands where it was. Empty: the words are the same. */
  differences: Difference[];
  /** What the list does not hold: pictures, a page without words, a numbering that changed, or too many differences to list. */
  notes: Bilingual[];
}

export interface ChatMessage extends MemoryTold {
  id: string;
  sessionId: string;
  role: "user" | "assistant";
  text: string;
  createdAt: string;
  status: "streaming" | "done" | "stopped" | "failed";
  /** Assistant only. */
  steps: RunStep[];
  citations: Citation[];
  /** The answer compares two versions. */
  compared?: Comparison;
  changeSetId?: string;
  /** The document this answer made or changed. From a phone paired with one document: that one, on its request too. */
  docId?: string;
  approvalId?: string;
  /** Its request may also have asked to change the open document: this can be offered, until the next message. */
  mayChange?: boolean;
  /**
   * Files of the searched folders that are still to be read when this answer is made; the next question goes on from
   * there. Absent when all was read. It is kept with the message and never given to the model.
   */
  filesLeft?: number;
  /** It writes a letter or an email, and nobody said yet which name signs: the window asks, once. */
  asksName?: true;
  error?: { code: ErrorCode; message: Bilingual };
  /** User only. */
  attachments: Attachment[];
  selection?: Selection;
  command?: { pluginId: string; commandId: string };
}

export type ClientKind = "desktop" | "browser" | "word" | "phone";

export interface SessionSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  origin: ClientKind;
  pinned: boolean;
  running: boolean;
  /** The work shown on the left, and the others opened in this conversation. */
  activeDocId: string | null;
  docs: DocSummary[];
  /** It reads no memory and keeps none. Chosen when it is made, and never changed. */
  memory?: false;
}

export interface SessionDetail extends SessionSummary {
  messages: ChatMessage[];
  changeSets: ChangeSet[];
  approvals: Approval[];
}

export interface SendMessageInput {
  text: string;
  attachments?: Attachment[];
  selection?: Selection;
  shortcut?: TaskShortcut;
  command?: { pluginId: string; commandId: string };
  /** The work it is about; else the active one of the session. */
  docId?: string;
  /**
   * The id of an answer with `mayChange`: its request is worked on again, as a change of the document.
   * Sent with an empty text. No second request is written: `user` in the reply is the first one.
   */
  changes?: string;
}

/* ───────── Approvals ───────── */

export interface Approval extends PendingApprovalRequest {
  sessionId: string;
  messageId: string;
  status: "pending" | "approved" | "denied" | "expired" | "done" | "failed";
  expiresAt: string;
  /** Exactly what leaves the computer, line by line: To, Subject, Attachment… */
  facts: Array<{ label: Bilingual; value: string }>;
  resultText?: string;
}

/* ───────── Connections ───────── */

export type ConnectorId = "google_workspace" | "microsoft_365" | "browser";

export type ConnectorState = "off" | "needs_setup" | "signing_in" | "on" | "expired" | "failed";

export interface ConnectorCapability {
  id: string;
  label: Bilingual;
  /** `read` runs when the person asks; `write` always waits for an approval. */
  access: "read" | "write";
  enabled: boolean;
}

export interface Connector {
  id: ConnectorId;
  name: string;
  description: Bilingual;
  state: ConnectorState;
  account?: string;
  readOnly: boolean;
  capabilities: ConnectorCapability[];
  /** The hosts it may reach, shown before the person turns it on. */
  hosts: string[];
  /** While `signing_in`: the page to open and, for Microsoft, the code to type there. */
  signIn?: { url: string; code?: string; expiresAt: string };
  /** When `needs_setup`: the values the person or their administrator must give once. */
  setup?: Array<{ key: string; label: Bilingual; help: Bilingual; secret: boolean; required: boolean; filled: boolean }>;
  error?: Bilingual;
  lastUsedAt?: string;
}

/** One thing found in a connected account, to attach to a message. */
export interface ConnectorItem {
  id: string;
  connectorId: ConnectorId;
  kind: "email" | "file" | "event" | "page";
  title: string;
  subtitle: string;
  date?: string;
}

/* ───────── Plugins ───────── */

export interface PluginPermissions {
  /** Hosts its servers say they reach. Empty: none. */
  network: string[];
  files: "none" | "read" | "write";
  /** What it may ask to do outside this computer, in words. */
  externalActions: Bilingual[];
}

export interface PluginCommand {
  id: string;
  title: Bilingual;
  description: Bilingual;
  /** The instruction given to Cocoon. `{{input}}` is what the person typed after the command. */
  prompt: Bilingual;
  appliesTo: Array<DocKind | "none">;
}

export interface PluginTool {
  name: string;
  serverId: string;
  description: string;
  /** From the server's own hint; when it says nothing the tool waits for an approval. */
  readOnly: boolean;
  allowed: boolean;
}

/** `cocoon-plugin.json`, at the root of the plugin's folder. */
export interface PluginManifest {
  manifestVersion: 1;
  id: string;
  name: Bilingual;
  version: string;
  description: Bilingual;
  author: string;
  license: string;
  homepage?: string;
  icon?: string;
  commands?: PluginCommand[];
  /** Standing guidance added to a request while the plugin is on: a style, a vocabulary. */
  guidance?: Bilingual;
  mcpServers?: Record<string, { command: string; args?: string[]; env?: Record<string, string> }>;
  settings?: Array<{ key: string; label: Bilingual; type: "text" | "secret" | "toggle"; required?: boolean; default?: string | boolean }>;
  permissions: PluginPermissions;
}

export interface Plugin {
  id: string;
  manifest: PluginManifest;
  source: "bundled" | "installed";
  enabled: boolean;
  /** `review`: installed or changed since, its permissions were not accepted yet. */
  state: "ready" | "review" | "starting" | "failed" | "off";
  /** In `review` after a change: the manifest the person accepted before, to show what is new. */
  previous?: PluginManifest;
  tools: PluginTool[];
  settingsValues: Record<string, string | boolean>;
  error?: Bilingual;
  installedAt: string;
}

/* ───────── Devices: Word, phones, other browsers ───────── */

export interface DeviceScope {
  /** Null: every conversation (Word pane and this computer's browser). A phone has one. */
  sessionId: string | null;
  docId: string | null;
  canEdit: boolean;
  /** Always false for a phone: the last word stays on the computer. */
  canApprove: boolean;
  /** Of a phone: its yes was given when a phone could use the memory. One paired before has none of it until it is paired again. */
  memory?: true;
}

export interface Device {
  id: string;
  kind: ClientKind;
  name: string;
  status: "waiting" | "connected" | "offline" | "revoked";
  /** The same four digits on both screens. */
  code: string;
  /** What it may reach now: nothing while it waits. */
  scope: DeviceScope;
  /** While it waits: what it gets with a yes. Only shown, never checked. */
  asks?: DeviceScope;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string | null;
}

export interface PairingOffer {
  /** Opened by the phone's camera. The one-time key is after the `#`, never sent in a log. */
  url: string;
  /** Row by row, true is a dark cell. */
  qr: boolean[][];
  expiresAt: string;
  fingerprint: string;
}

export interface WordStatus {
  wordInstalled: boolean;
  addinInstalled: boolean;
  certificate: "missing" | "created" | "trusted";
  connected: boolean;
  manifestPath: string | null;
  platformSupported: boolean;
}

/* ───────── Settings ───────── */

export interface Settings {
  locale: LocaleCode;
  theme: "system" | "light" | "dark";
  textSize: "normal" | "large" | "larger";
  tone: "neutral" | "warm" | "formal" | "plain";
  /** Words to use, and those they replace. */
  terminology: Array<{ use: string; insteadOf: string }>;
  letterhead: { name: string; signature: string };
  saveFolder: string;
  exportStyle: "clean" | "marked";
  /** How long conversations are kept, and the copies made before a file is replaced. Null: until the person deletes them. */
  keepHistoryDays: 0 | 30 | 90 | 365 | null;
  shortcuts: Record<string, string>;
  onboarded: boolean;
  /** The name that signs was asked, and given or not: it is never asked again. */
  nameAsked: boolean;
  /** Off: nothing of the memory is read, and nothing is kept. The lines stay. */
  useMemory: boolean;
  /** From a connected phone too. Says nothing when `useMemory` is off. */
  memoryOnPhone: boolean;
}

/* ───────── Saving ───────── */

export type ExportFormat = "docx" | "xlsx" | "pptx" | "eml" | "pdf" | "md" | "txt" | "csv";

export interface SaveInput {
  format: ExportFormat;
  /** `copy` never touches the source. `overwrite` keeps a backup and refuses a file changed since. */
  mode: "copy" | "overwrite";
  /** Folder or full path; default: the save folder of the settings. */
  path?: string;
  /** Word only: with the changes marked, or clean. */
  marked?: boolean;
}

export interface SaveResult {
  receipt: EditReceipt;
  fileName: string;
  doc: CanvasDoc;
}

export interface HistoryEntry {
  id: string;
  at: string;
  label: Bilingual;
  /** `revision`: inside Cocoon. `file`: a backup of a file on the computer. */
  kind: "revision" | "file";
  /** Who made this version, when it is known. */
  by?: "user" | "cocoon";
  receipt?: EditReceipt;
}

/* ───────── Errors: a code for the machine, words for the person ───────── */

export type ErrorCode =
  | "bad_request"
  | "not_signed_in"
  | "not_allowed"
  | "not_found"
  | "stale"
  | "too_large"
  | "busy"
  | "model_missing"
  | "model_failed"
  | "unsupported"
  | "connector_off"
  | "offline"
  | "internal";

export interface ApiError {
  error: { code: ErrorCode; message: Bilingual; doc?: CanvasDoc };
}

export type { ApprovalDecision, Citation, EditReceipt, FileGrant };

/** How many files, folders and works one request may have. */
export const MOST_ATTACHMENTS = 50;

/** Short ids, sortable by nothing, safe in a URL. */
export function newId(prefix: string): string {
  const bytes = new Uint8Array(9);
  globalThis.crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) out += (b % 36).toString(36);
  return `${prefix}_${out}${Date.now().toString(36).slice(-4)}`;
}

export function runsText(runs: readonly TextRun[]): string {
  return runs.map((r) => r.text).join("");
}

export function blockText(block: Block): string {
  if (block.type === "table") {
    return [block.headers, ...block.rows].map((row) => row.join(" | ")).join("\n");
  }
  if (block.type === "image") return block.caption || block.alt;
  return runsText(block.runs);
}
