import type {
  Approval, AppState, AskResult, AskState, CanvasDoc, ChangeSet, ChatMessage, ClientKind, Connector, ContentAfter, ConnectorId,
  ConnectorItem, Device, DiagnosticsInfo, DocKind, DocOp, ExportFormat, FileGrant, GatewayEvent, HelloResult, MemoryLine,
  MemoryReview,
  HistoryEntry, ModelReadinessStatus, PairingOffer, Plugin, RemovalResult, ReplacedCopies, SaveInput, SaveResult, SendMessageInput, SessionDetail,
  SessionSummary, Settings, Recording, Spoken, WordStatus, VoiceStatus, Block, Bilingual, ErrorCode,
} from "@cocoon/shared";

/** `true`: one act, undone alone. An id: all that carries it, one after the other, is undone together, however long it takes. */
export type Step = boolean | string;

/** One method for one route of `gateway.ts` in @cocoon/shared. `HttpClient` speaks to the gateway, `MockClient` to itself. */
export interface CocoonClient {
  hello(key: string, kind: ClientKind, name: string): Promise<HelloResult>;
  ask(kind: ClientKind, name: string): Promise<AskResult>;
  askState(id: string, secret: string): Promise<AskState>;
  state(): Promise<AppState>;
  /** Stays open, comes back by itself, and calls `onGap` when events may have been missed. */
  events(onEvent: (event: GatewayEvent) => void, onLink: (state: "on" | "off") => void, onGap: () => void): () => void;

  sessions(query?: string): Promise<SessionSummary[]>;
  createSession(title?: string, how?: { memory: false }): Promise<SessionDetail>;
  session(id: string): Promise<SessionDetail>;
  patchSession(id: string, values: { title?: string; pinned?: boolean; activeDocId?: string | null }): Promise<SessionSummary>;
  deleteSession(id: string): Promise<void>;
  deleteAllSessions(): Promise<void>;
  copies(): Promise<ReplacedCopies>;
  /** Gives what is left: a copy that could not be deleted still counts. */
  deleteCopies(): Promise<ReplacedCopies>;
  send(sessionId: string, input: SendMessageInput): Promise<{ user: ChatMessage; assistant: ChatMessage }>;
  stop(messageId: string): Promise<ChatMessage>;
  retry(messageId: string): Promise<{ user: ChatMessage; assistant: ChatMessage }>;

  /** What was kept from this request is let go, and what was there before comes back. */
  undoRemembered(messageId: string): Promise<ChatMessage>;
  answerOffer(messageId: string, answer: "yes" | "no"): Promise<ChatMessage>;
  memory(): Promise<MemoryLine[]>;
  changeMemory(id: string, text: string): Promise<MemoryLine>;
  deleteMemory(id: string): Promise<void>;
  deleteAllMemory(): Promise<void>;
  /** What the last daily review changed; null when there was none. */
  memoryReview(): Promise<MemoryReview | null>;
  /** Takes that review back, and gives the lines as they are then. */
  undoMemoryReview(id: string): Promise<MemoryLine[]>;
  /** These lines were shown to the person: from now on they serve. */
  seenMemory(ids: string[]): Promise<void>;

  openDoc(sessionId: string, input: { path: string } | { uploadId: string } | { exampleId: string } | { kind: DocKind; title?: string }): Promise<CanvasDoc>;
  doc(id: string): Promise<CanvasDoc>;
  closeDoc(id: string, sessionId: string): Promise<void>;
  applyOps(id: string, baseRevision: number, ops: DocOp[], step?: Step): Promise<CanvasDoc>;
  undo(id: string): Promise<CanvasDoc>;
  redo(id: string): Promise<CanvasDoc>;
  settle(docId: string, setId: string, choice: { accept?: string[] | "all"; reject?: string[] | "all" }): Promise<{ doc: CanvasDoc; changeSet: ChangeSet }>;
  save(docId: string, input: SaveInput): Promise<SaveResult>;
  /** Fetches with the token, then gives the browser a file to keep. */
  /** What the file could not take, in sentences; empty when nothing was lost. */
  download(docId: string, format: ExportFormat, marked?: boolean): Promise<string[]>;
  history(docId: string): Promise<HistoryEntry[]>;
  restore(docId: string, entryId: string): Promise<CanvasDoc>;
  /** An object URL of the source or of an image; the caller revokes it. */
  sourceUrl(docId: string): Promise<string>;
  assetUrl(docId: string, assetId: string): Promise<string>;
  sendWordDoc(input: { sessionId: string; title: string; blocks: Block[]; docId?: string }): Promise<CanvasDoc>;
  upload(file: File, onProgress?: (part: number) => void, stop?: AbortSignal): Promise<{ uploadId: string; name: string; size: number }>;

  decide(approvalId: string, approved: boolean, reason?: string): Promise<Approval>;

  pick(kind: "file" | "folder"): Promise<{ grants: FileGrant[]; picked: string[] }>;
  grantPath(path: string, kind: "file" | "folder"): Promise<FileGrant>;
  revokeGrant(id: string): Promise<void>;
  reveal(path: string): Promise<void>;
  /** Cocoon leaves this computer, then quits. Only where `host.removal` says how. */
  removeApp(content: ContentAfter): Promise<RemovalResult>;

  connectors(): Promise<Connector[]>;
  setupConnector(id: ConnectorId, values: Record<string, string>): Promise<Connector>;
  connect(id: ConnectorId): Promise<Connector>;
  cancelConnect(id: ConnectorId): Promise<Connector>;
  disconnect(id: ConnectorId): Promise<Connector>;
  patchConnector(id: ConnectorId, values: { readOnly?: boolean; capabilities?: Record<string, boolean> }): Promise<Connector>;
  connectorItems(id: ConnectorId, query: string, kind?: string): Promise<ConnectorItem[]>;

  plugins(): Promise<Plugin[]>;
  installPlugin(input: { path: string } | { uploadId: string }): Promise<Plugin>;
  acceptPlugin(id: string): Promise<Plugin>;
  patchPlugin(id: string, values: { enabled?: boolean; settings?: Record<string, string | boolean>; tools?: Record<string, boolean> }): Promise<Plugin>;
  removePlugin(id: string): Promise<void>;

  devices(): Promise<Device[]>;
  pairPhone(sessionId: string, docId?: string | null): Promise<PairingOffer>;
  /** The code shown opens nothing any more. A phone that already asked goes on waiting. */
  endPairing(): Promise<void>;
  decideDevice(id: string, approved: boolean): Promise<Device>;
  revokeDevice(id: string): Promise<void>;
  word(): Promise<WordStatus>;
  installWord(trustCertificate: boolean): Promise<WordStatus>;
  removeWord(): Promise<WordStatus>;

  settings(): Promise<Settings>;
  patchSettings(values: Partial<Settings>): Promise<Settings>;
  resetSettings(keys?: string[]): Promise<Settings>;
  model(): Promise<ModelReadinessStatus>;
  /** The person begins to write: the assistant gets ready meanwhile. */
  warmModel(): Promise<void>;
  prepareModel(upgrade?: boolean): Promise<void>;
  cancelModel(): Promise<ModelReadinessStatus>;
  rollbackModel(): Promise<ModelReadinessStatus>;
  prepareVoice(): Promise<void>;
  cancelVoice(): Promise<VoiceStatus>;
  /** One part of what is being said; the answer holds all of it so far. */
  dictate(id: string, part: number, last: boolean, wav: Blob, signal?: AbortSignal): Promise<{ text: string }>;
  dropDictation(id: string): Promise<void>;

  recordings(sessionId: string): Promise<Recording[]>;
  createRecording(sessionId: string, title: string): Promise<Recording>;
  /** Names of speakers by their number; an empty one takes it back. */
  patchRecording(id: string, values: { names: Record<number, string> }): Promise<Recording>;
  /** The same part again changes nothing: it is sent until it is answered. */
  sendSound(id: string, part: number, wav: Blob): Promise<Recording>;
  deleteSound(id: string): Promise<Recording>;
  /** 500 at most from `from` on. */
  recordingLines(id: string, from: number): Promise<{ lines: Spoken[]; total: number }>;
  typeInRecording(id: string, text: string): Promise<Recording>;
  moveRecording(id: string, to: "pause" | "resume" | "finish"): Promise<Recording>;
  diagnostics(): Promise<DiagnosticsInfo>;
  licences(): Promise<string>;
}

/** Thrown by every method above. `words` can be shown as they are. */
export class ClientError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly words: Bilingual,
    readonly doc?: CanvasDoc,
  ) {
    super(words.en);
    this.name = "ClientError";
  }
}
