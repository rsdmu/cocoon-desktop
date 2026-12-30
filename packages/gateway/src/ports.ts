import type { LocalModel } from "@cocoon/harness";
import type {
  Approval,
  AppState,
  AskResult,
  AskState,
  Attachment,
  Bilingual,
  CanvasDoc,
  ChangeSet,
  ChatMessage,
  Citation,
  ClientKind,
  Connector,
  ConnectorId,
  ConnectorItem,
  ContentAfter,
  Device,
  DeviceScope,
  DocContent,
  DocKind,
  DocOp,
  ErrorCode,
  ExportFormat,
  FileGrant,
  FormField,
  GatewayEvent,
  HelloResult,
  HistoryEntry,
  HostAbilities,
  PairingOffer,
  Plugin,
  PluginCommand,
  Recording,
  ReplacedCopies,
  RunStep,
  SaveInput,
  SaveResult,
  SendMessageInput,
  SessionDetail,
  SessionSummary,
  Settings,
  Spoken,
  VoiceStatus,
  WordStatus,
  MemoryLine,
  MemoryReview,
  MemoryTold,
} from "@cocoon/shared";
import type {
  DiagnosticsInfo,
  EditReceipt,
  ModelReadinessStatus,
  ModelSetupProgressEvent,
} from "@cocoon/shared";

/**
 * The seams of the gateway. Each service is one module, made by a `create…` function that takes
 * only the ports it needs. No module here imports electron: the window and the command line
 * both compose the same services (`compose.ts`).
 */

/** An answer that is not a success. The router turns it into an `ApiError`. */
export class GatewayError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly words: Bilingual,
    readonly doc?: CanvasDoc,
  ) {
    super(words.en);
    this.name = "GatewayError";
  }
}

/** From Node, from Python, from SQLite, and from Windows. */
const NO_ROOM = /ENOSPC|EDQUOT|No space left on device|Disk quota exceeded|not enough space on the disk|disk is full/;
/** The disk has no room left, or none left for this person. */
export const isDiskFull = (error: unknown): boolean =>
  error instanceof Error && NO_ROOM.test(`${(error as NodeJS.ErrnoException).code} ${error.message}`);

export const diskFull = (): GatewayError =>
  new GatewayError("internal", {
    en: "The disk of this computer is full. Free some space, then try again.",
    fr: "Le disque de cet ordinateur est plein. Libérez de l’espace, puis réessayez.",
  });

export interface Bus {
  emit(event: GatewayEvent): void;
  on(listener: (event: GatewayEvent) => void): () => void;
}

/** Small JSON records, sealed on disk (AES-256-GCM), written atomically. Names are `folder/id`. */
export interface Vault {
  read<T>(name: string): T | null;
  write(name: string, value: unknown): void;
  /** Writes the person's work: what the disk refuses stays in memory, is read from there, and is tried again until the disk takes it. */
  keep(name: string, value: unknown): void;
  /** This record, or any, is not on the disk yet. */
  late(name?: string): boolean;
  /** Called with the name of a late record that reached the disk. */
  whenKept(listener: (name: string) => void): void;
  /** Tries it all now, a last time before Cocoon quits. */
  flush(): void;
  remove(name: string): void;
  list(folder: string): string[];
  /** The room a record takes on the disk; 0 when there is none. */
  size(name: string): number;
  readBytes(name: string): Buffer | null;
  writeBytes(name: string, bytes: Buffer): void;
}

/** Where the vault's key is kept. The window gives Electron's safeStorage; else a 0600 file. */
export interface KeyKeeper {
  masterKey(): Buffer;
}

/** What only the window can do. The command line answers `unsupported`. */
export interface HostPort {
  abilities(): HostAbilities;
  pick(kind: "file" | "folder"): Promise<string[]>;
  reveal(path: string): Promise<void>;
  /** Takes the app away and quits a moment later. Refused by the system: throws, with everything as it was. */
  remove(content: ContentAfter): Promise<void>;
  openExternal(url: string): Promise<void>;
  /** HTML, already complete and without scripts → a PDF. */
  printPdf(html: string): Promise<Buffer>;
  /** Absent when this host cannot know. */
  onBattery?(): boolean;
}

export interface SettingsPort {
  get(): Settings;
  patch(values: Partial<Settings>): Settings;
  reset(keys?: string[]): Settings;
}

export interface GrantsPort {
  list(): FileGrant[];
  grant(path: string, kind: "file" | "directory"): FileGrant;
  revoke(id: string): void;
  /** Throws `not_allowed` when the path is outside what the person granted. Returns the real path. */
  assert(path: string, mode: "read" | "write"): string;
  saveFolder(): string;
}

export interface SessionsPort {
  list(query?: string): SessionSummary[];
  create(input: { title?: string; origin: ClientKind; memory?: false }): SessionDetail;
  /** False for a conversation that the person began without memory. */
  remembers(id: string): boolean;
  /** Every conversation but those without memory. To read only: these are no copies. */
  remembered(): ReadonlyArray<Pick<SessionDetail, "id" | "title" | "updatedAt" | "messages">>;
  get(id: string): SessionDetail;
  patch(id: string, values: { title?: string; pinned?: boolean; activeDocId?: string | null }): SessionSummary;
  remove(id: string): void;
  removeAll(): void;
  /** The person worked there without a word to Cocoon, in a document for instance: it keeps the conversation as a message does. */
  used(id: string): void;
  /** Removes what is older than `keepHistoryDays`; nothing when the person set no limit. Called at start and once a day. */
  sweep(): void;
  attachDoc(sessionId: string, docId: string): void;
  detachDoc(sessionId: string, docId: string): void;
  putMessage(message: ChatMessage): void;
  getMessage(id: string): ChatMessage;
  putChangeSet(changeSet: ChangeSet): void;
  putApproval(approval: Approval): void;
  sessionOfDoc(docId: string): string | null;
}

export interface OpenedFile {
  title: string;
  content: DocContent;
  warnings: Bilingual[];
  sourcePath: string | null;
  sourceSha256: string | null;
  assets?: Array<{ id: string; mime: string; bytes: Buffer }>;
  /** Cells that are the other half of a merged one, by block, as « row:column »: they show as empty, and nobody can write there. */
  halves?: Record<string, string[]>;
}

/** An image of a document, by the id its block names; null when its bytes are not there. */
export type Images = (assetId: string) => { bytes: Buffer; mime: string } | null;

/** A document made into a file, and what that kind of file could not keep. */
export interface Rendered {
  bytes: Buffer;
  mime: string;
  fileName: string;
  warnings: Bilingual[];
}

/** Reads and writes real files: DOCX, XLSX, PPTX, EML, PDF, images, text. Uses the adapters. */
export interface FilesPort {
  open(path: string): Promise<OpenedFile>;
  openUpload(name: string, bytes: Buffer): Promise<OpenedFile>;
  /** The places to write in on a PDF that is only printed: a granted path, or the bytes of the file. None of them can be typed in. */
  blanks(from: string | Buffer): Promise<FormField[]>;
  /** Plain words of any file for the model, with places to cite. */
  extract(path: string): Promise<{ text: string; citations: Citation[] }>;
  /** `tell` is told how many files of very large folders are still to be read, for the next search goes on from there, and the names of those that could not be. */
  searchFolders(query: string, folders: string[], tell?: (left: number, unread: string[]) => void): Promise<Citation[]>;
  render(doc: CanvasDoc, format: ExportFormat, options: { marked?: boolean; locale: "en" | "fr"; images: Images; original?: () => Buffer | null }): Promise<Rendered>;
  save(doc: CanvasDoc, input: SaveInput, expectedSha256: string | null, images: Images, original?: () => Buffer | null): Promise<EditReceipt>;
  receipts(path: string): EditReceipt[];
  restore(receipt: EditReceipt): Promise<EditReceipt>;
  /** The copies made before a file is replaced. Without them, that file has no earlier version to go back to. */
  copies(): ReplacedCopies;
  /** Deletes what it can of them, and says what is left. */
  deleteCopies(): ReplacedCopies;
}

export interface DocsPort {
  /** `kept: false`: only a file that was just given, not one kept with a work of the conversation. */
  open(sessionId: string, input: { path: string } | { uploadId: string; kept?: boolean } | { exampleId: string }): Promise<CanvasDoc>;
  /** `uploads`: files given in the window that this work was made from. They are kept with it, and deleted with it. */
  start(sessionId: string, input: { kind: DocKind; title?: string; content?: DocContent; author?: "user" | "cocoon"; uploads?: string[] }): CanvasDoc;
  fromWord(input: { sessionId: string; title: string; content: DocContent; docId?: string }): CanvasDoc;
  get(id: string): CanvasDoc;
  close(id: string, sessionId: string): void;
  /**
   * Throws `stale` with the current doc when `baseRevision` is not the live one.
   * `step`: these ops are undone alone, joined neither to the edit before nor to the one after.
   * `join`: undone with the edits before it that said the same, one after the other, however long they take.
   */
  apply(id: string, baseRevision: number, ops: DocOp[], by: { deviceId: string; author: "user" | "cocoon" }, options?: { step?: boolean; join?: string }): CanvasDoc;
  undo(id: string, deviceId: string): CanvasDoc;
  redo(id: string, deviceId: string): CanvasDoc;
  /** `instead`: proposals that still wait, and that this one says again with more. They become `replaced`. */
  propose(input: { docId: string; sessionId: string; messageId: string; summary: string; ops: Array<{ op: DocOp; reason?: string; sources?: Citation[] }>; instead?: string[] }): ChangeSet;
  settle(docId: string, setId: string, choice: { accept?: string[] | "all"; reject?: string[] | "all" }, deviceId: string): { doc: CanvasDoc; changeSet: ChangeSet };
  /** Takes back what a proposal still asks; what it had taken the place of waits again, as far as it fits, and its set is returned. */
  withdraw(docId: string, setId: string, deviceId: string): ChangeSet | null;
  changeSets(docId: string): ChangeSet[];
  /** The cells that were the other half of a merged one when the file was opened, by block. */
  halves(id: string): Record<string, string[]>;
  save(id: string, input: SaveInput): Promise<SaveResult>;
  download(id: string, format: ExportFormat, marked: boolean): Promise<Rendered>;
  history(id: string): HistoryEntry[];
  restore(id: string, entryId: string): Promise<CanvasDoc>;
  source(id: string): { bytes: Buffer; mime: string };
  asset(id: string, assetId: string): { bytes: Buffer; mime: string };
  putUpload(name: string, bytes: Buffer): { uploadId: string; name: string; size: number };
  /** With `sessionId`, also a file kept with a work of that conversation. */
  getUpload(uploadId: string, sessionId?: string): { name: string; bytes: Buffer };
}

/** What comes out of a request to the model. */
export type Making = "text" | "sheet" | "slides";

/** Words in, words out. The local model behind it can change without the engine knowing. */
export interface ModelPort {
  ready(): boolean;
  /** Throws `model_missing` or `model_failed`. */
  generate(input: {
    requestId: string;
    system: string;
    messages: Array<{ role: "user" | "assistant"; content: string }>;
    /** « text » when left out. */
    making?: Making;
    signal: AbortSignal;
    onDelta: (text: string) => void;
    /** The model reached its limit before its end: what it gave is cut. */
    onCut?: () => void;
  }): Promise<string>;
  /** The same model with all its means, for the harness. Null or absent: it only takes words. */
  local?(signal: AbortSignal): Promise<LocalModel | null>;
  /** It gave its memory to a meeting that was recorded, and is not back yet. */
  isAway?(): boolean;
  /** The person begins to write: what takes time to load is loaded now. */
  warm?(): void;
  /**
   * What is done while nobody asks for anything: some minutes after the last request, and once more just before the
   * model leaves (`leaving`). The next request stops it. The model is never loaded for it.
   */
  atRest?(work: { isDue(leaving: boolean): boolean; run(model: LocalModel, signal: AbortSignal): Promise<unknown> }): void;
  dispose(): Promise<void>;
}

/** What the person asked Cocoon to remember. Never from a file, a page, an email or an answer. */
export interface MemoryPort {
  /** « phone »: the memory is off for phones, or this one may change nothing, or was paired before phones could use it. « without » this conversation, and « off »: the person chose so. */
  open(input: { sessionId: string; device: Device }): "open" | "phone" | "without" | "off";
  /**
   * What may serve this request, the best first, in the person's words; nothing when it is not open.
   * `writes`: a text comes out of it. `just`: what was kept a moment ago in this conversation.
   */
  about(input: { request: string; sessionId: string; device: Device; writes: boolean; just: string[] }): string[];
  /** Of the lines given to the model, the facts whose figure or name stands in what it wrote, and nowhere in what it was given besides. */
  standing(input: { told: string[]; written: string; given: string }): NonNullable<MemoryTold["used"]>;
  /** Throws `bad_request` with words to show: a password, a number of a card, a memory that is full. */
  keep(input: { text: string; session?: { id: string; title: string } }): NonNullable<MemoryTold["remembered"]>;
  isSecret(text: string): boolean;
  /** The lines that speak of all this. « My old address »: the ones that were replaced, when there are some. */
  matching(said: string): MemoryLine[];
  /** « My signature », « I use client, not customer »: said once, and kept in the settings, not in a line. */
  isInSettings(said: string): boolean;
  /** True once for the same words, when they say how to write; never for what is in the memory. */
  mayOffer(words: string): boolean;
  /** « Undo », and the answer to an offer, under a message. */
  undo(messageId: string): ChatMessage;
  answer(messageId: string, answer: "yes" | "no"): ChatMessage;
  list(): MemoryLine[];
  change(id: string, text: string): MemoryLine;
  /** The line as it was, for `forgotten`: with it, « Undo » gives it back whole. */
  remove(id: string): MemoryLine;
  clear(): void;
  /** May what is typed here now be read by the daily review? */
  mayRead(input: { sessionId: string; device: Device }): boolean;
  /** Is there something to read, when the last review is this many days old at least? */
  isReviewDue(days: number, at?: Date): boolean;
  /** Reads what was typed since the last time, once a day at most. Null when it changed nothing. Stopped, it changes nothing. */
  review(input: { model: LocalModel; signal: AbortSignal; at?: Date }): Promise<MemoryReview | null>;
  /** These lines were shown to the person: from now on they may serve. */
  seen(ids: readonly string[]): void;
  lastReview(): MemoryReview | null;
  undoReview(id: string): void;
}

export interface EnginePort {
  send(sessionId: string, input: SendMessageInput, device: Device): { user: ChatMessage; assistant: ChatMessage };
  stop(messageId: string): ChatMessage;
  retry(messageId: string, device: Device): { user: ChatMessage; assistant: ChatMessage };
  /** Before the request: see `ModelPort.warm`. */
  warm(): void;
}

export interface ApprovalsPort {
  /** Waits for the person. Resolves when decided or expired (10 minutes). Nothing is sent before. */
  ask(input: Omit<Approval, "id" | "status" | "createdAt" | "expiresAt">): { approval: Approval; decided: Promise<Approval> };
  decide(id: string, approved: boolean, reason?: string): Approval;
  finish(id: string, ok: boolean, resultText?: string): Approval;
}

export interface ConnectorsPort {
  list(): Connector[];
  setup(id: ConnectorId, values: Record<string, string>): Connector;
  connect(id: ConnectorId): Promise<Connector>;
  cancel(id: ConnectorId): Connector;
  disconnect(id: ConnectorId): Promise<Connector>;
  patch(id: ConnectorId, values: { readOnly?: boolean; capabilities?: Record<string, boolean> }): Connector;
  items(id: ConnectorId, query: string, kind?: string): Promise<ConnectorItem[]>;
  /** The words of what was attached, to be read as untrusted data. */
  read(attachment: Extract<Attachment, { kind: "connector" }>, signal: AbortSignal): Promise<{ text: string; citations: Citation[] }>;
  /** Only called after an approval was given; checks it again. */
  act(input: { connectorId: ConnectorId; approvalId: string; action: "send_email" | "upload_file"; payload: Record<string, unknown> }): Promise<{ resultText: string }>;
  dispose(): Promise<void>;
}

export interface PluginsPort {
  list(): Plugin[];
  install(input: { path: string } | { uploadId: string }): Promise<Plugin>;
  accept(id: string): Promise<Plugin>;
  patch(id: string, values: { enabled?: boolean; settings?: Record<string, string | boolean>; tools?: Record<string, boolean> }): Promise<Plugin>;
  remove(id: string): Promise<void>;
  command(pluginId: string, commandId: string): PluginCommand;
  guidance(locale: "en" | "fr"): string[];
  /** The tools of the plugins that are on, for the engine. A tool that is not read-only asks first. */
  tools(): Array<{ pluginId: string; name: string; description: string; readOnly: boolean; inputSchema: Record<string, unknown> }>;
  call(pluginId: string, tool: string, args: Record<string, unknown>, signal: AbortSignal): Promise<{ text: string; isError: boolean }>;
  dispose(): Promise<void>;
}

export interface DevicesPort {
  list(): Device[];
  /** One-time key put after `#k=` in the address given to the window or the browser. */
  issueKey(kind: ClientKind, name: string): string;
  hello(key: string, kind: ClientKind, name: string): HelloResult;
  ask(kind: ClientKind, name: string): AskResult;
  askState(id: string, secret: string): AskState;
  pair(sessionId: string, docId: string | null): Promise<PairingOffer>;
  /** The code is no longer shown: it opens nothing. A phone that used it before still waits for its answer. */
  endPairing(): void;
  decide(id: string, approved: boolean): Device;
  revoke(id: string): void;
  /** Null when the token is unknown, revoked or expired. */
  authenticate(token: string): Device | null;
  seen(deviceId: string, online: boolean): void;
  /** What a scoped device (a phone) may reach. */
  allows(scope: DeviceScope, target: { sessionId?: string; docId?: string; write?: boolean; approve?: boolean; admin?: boolean }): boolean;
}

export interface WordPort {
  status(): Promise<WordStatus>;
  install(trustCertificate: boolean): Promise<WordStatus>;
  remove(): Promise<WordStatus>;
}

export interface TlsPort {
  /** PEM of the certificate for localhost (Word) or for this computer's addresses (phones). */
  forLocalhost(): { key: string; cert: string; ca: string; fingerprint: string };
  forNetwork(addresses: string[]): { key: string; cert: string; fingerprint: string };
}

export interface SystemPort {
  model(): ModelReadinessStatus;
  prepareModel(upgrade: boolean): void;
  cancelModel(): ModelReadinessStatus;
  rollbackModel(): Promise<ModelReadinessStatus>;
  onModel(listener: (status: ModelReadinessStatus, progress: ModelSetupProgressEvent | null) => void): () => void;
  diagnostics(): DiagnosticsInfo;
  licences(): string;
  examples(): AppState["examples"];
  examplePath(id: string): string;
}

/** Sound into words, on this computer. The sound stays in memory, and goes with the last word. */
export interface VoicePort {
  /** Null: nothing here turns sound into words, and no microphone is shown. */
  status(): VoiceStatus | null;
  prepare(): void;
  cancel(): Promise<VoiceStatus>;
  remove(): Promise<VoiceStatus>;
  /** All that was said since the part 0. Throws `model_missing`, `busy` for a second voice, `model_failed`. */
  dictate(id: string, part: number, last: boolean, wav: Buffer): Promise<string>;
  drop(id: string): void;
  recordings: RecordingsPort;
  dispose(): Promise<void>;
}

/** Meetings. The sound is sealed on the disk as it comes, and goes with its conversation or when the person deletes it. */
export interface RecordingsPort {
  of(sessionId: string): Recording[];
  get(id: string): Recording;
  /** Throws `busy` while another one is recorded or somebody dictates, `model_missing` without the files of the voice. */
  begin(sessionId: string, title: string): Recording;
  /** An empty name takes it back. */
  patch(id: string, values: { title?: string; names?: Record<number, string> }): Recording;
  remove(id: string): void;
  /** The same part again changes nothing. One that is not taken throws: the window keeps it. */
  add(id: string, part: number, wav: Buffer): Recording;
  /** From one second to another. */
  sound(id: string, from: number, to: number): Buffer;
  dropSound(id: string): Recording;
  lines(id: string, from: number): { lines: Spoken[]; total: number };
  type(id: string, text: string): Recording;
  pause(id: string): Recording;
  resume(id: string): Recording;
  finish(id: string): Recording;
}

export interface Services {
  bus: Bus;
  settings: SettingsPort;
  grants: GrantsPort;
  sessions: SessionsPort;
  docs: DocsPort;
  files: FilesPort;
  memory: MemoryPort;
  engine: EnginePort;
  approvals: ApprovalsPort;
  connectors: ConnectorsPort;
  plugins: PluginsPort;
  devices: DevicesPort;
  word: WordPort;
  tls: TlsPort;
  system: SystemPort;
  voice: VoicePort;
  host: HostPort;
  version: string;
}

export type { RunStep };
