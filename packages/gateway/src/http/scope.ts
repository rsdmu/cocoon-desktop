import {
  DEFAULT_SETTINGS,
  readSourceRef,
  type AppState,
  type CanvasDoc,
  type Cell,
  type ChangeSet,
  type ChatMessage,
  type Comparison,
  type Device,
  type DocContent,
  type DocOp,
  type GatewayEvent,
  type RunStep,
  type SessionDetail,
  type SessionSummary,
  type Settings,
} from "@cocoon/shared";
import { STEP } from "../engine/words.js";
import type { Services } from "../ports.js";
import { notAllowed } from "./errors.js";

type Ports = Pick<Services, "devices" | "sessions" | "memory">;

/** What one device may reach. `devices.allows` decides; this only finds what to ask it. */
export interface Guard {
  /** True for a phone: one conversation, sometimes one document. */
  readonly narrow: boolean;
  /** True for a phone paired with one document. */
  readonly oneDoc: boolean;
  isAdmin(): boolean;
  admin(): void;
  approve(): void;
  session(sessionId: string, write?: boolean): void;
  doc(docId: string, write?: boolean): void;
  /** Starting or opening one more document: not for a device tied to a single one. */
  newDoc(sessionId: string): void;
  sees(sessionId: string, docId?: string): boolean;
  /** Paired with one document, a phone has the exchanges about that one: what says nothing of its document is not shown. */
  seesMessage(message: Pick<ChatMessage, "sessionId" | "docId">): boolean;
  /** The same for what only names its message: a word that comes, a step, an approval. */
  seesPart(sessionId: string, messageId: string): boolean;
  /** The memory serves what is asked from here. On a phone: when the person left it on for phones. */
  remembers(sessionId: string): boolean;
}

export function createGuard(ports: Ports, device: Device): Guard {
  const { devices, sessions, memory } = ports;
  const scope = device.scope;
  const narrow = scope.sessionId !== null || scope.docId !== null;
  const must = (allowed: boolean): void => {
    if (!allowed) throw notAllowed();
  };
  const isAdmin = (): boolean => !narrow && devices.allows(scope, { admin: true });
  const seesMessage: Guard["seesMessage"] = ({ sessionId, docId }) => devices.allows(scope, { sessionId }) && (scope.docId === null || docId === scope.docId);
  return {
    narrow,
    oneDoc: scope.docId !== null,
    isAdmin,
    admin: () => must(isAdmin()),
    approve: () => must(devices.allows(scope, { approve: true })),
    session: (sessionId, write = false) => must(devices.allows(scope, { sessionId, write })),
    doc(docId, write = false) {
      const sessionId = sessions.sessionOfDoc(docId);
      // A document of no conversation is not the phone's: say no rather than ask with a hole.
      if (sessionId === null) return must(!narrow && devices.allows(scope, { docId, write }));
      must(devices.allows(scope, { sessionId, docId, write }));
    },
    newDoc: (sessionId) => must(scope.docId === null && devices.allows(scope, { sessionId, write: true })),
    sees: (sessionId, docId) => devices.allows(scope, docId === undefined ? { sessionId } : { sessionId, docId }),
    seesMessage,
    seesPart(sessionId, messageId) {
      if (scope.docId === null) return devices.allows(scope, { sessionId });
      try {
        return seesMessage(sessions.getMessage(messageId));
      } catch {
        return false;
      }
    },
    remembers(sessionId) {
      try {
        return memory.open({ sessionId, device }) === "open";
      } catch {
        return false;
      }
    },
  };
}

export function sessionFor<T extends SessionSummary>(guard: Guard, session: T): T {
  if (!guard.narrow) return session;
  const docs = session.docs.filter((doc) => guard.sees(session.id, doc.id)).map((doc) => ({ ...doc, sourcePath: null }));
  const activeDocId = docs.some((doc) => doc.id === session.activeDocId) ? session.activeDocId : null;
  // The title is the first request, which may be about anything.
  return { ...session, docs, activeDocId, ...(guard.oneDoc ? { title: docs[0]?.title ?? "" } : {}) };
}

export function detailFor(guard: Guard, session: SessionDetail): SessionDetail {
  if (!guard.narrow) return session;
  const { messages } = session;
  // A request of the computer does not name its document: one of its answers does.
  const answers = (from: number): ChatMessage[] => {
    const next = messages.findIndex((message, i) => i > from && message.role === "user");
    return messages.slice(from + 1, next < 0 ? undefined : next);
  };
  const shown = messages.filter((message, i) => guard.seesMessage(message) || (message.role === "user" && answers(i).some((one) => guard.seesMessage(one))));
  const ids = new Set(shown.map((message) => message.id));
  return {
    ...sessionFor(guard, session),
    messages: shown.map((message) => messageFor(guard, message)),
    changeSets: session.changeSets.filter((set) => guard.sees(session.id, set.docId)).map((set) => changesFor(guard, set)),
    approvals: session.approvals.filter((approval) => ids.has(approval.messageId)),
  };
}

/**
 * What was asked, when only the answer says which document it is about: the request was sent before anyone knew.
 * Null when the phone has it already.
 */
export function requestOf(guard: Guard, sessions: Ports["sessions"], answer: ChatMessage): ChatMessage | null {
  if (answer.role !== "assistant") return null;
  const { messages } = sessions.get(answer.sessionId);
  const asked = messages.slice(0, messages.findIndex((one) => one.id === answer.id)).findLast((one) => one.role === "user");
  return asked && !guard.seesMessage(asked) ? messageFor(guard, asked) : null;
}

const nameOnly = <T extends { sourcePath: string; fileName: string }>(one: T): T => (readSourceRef(one.sourcePath).kind === "file" ? { ...one, sourcePath: one.fileName } : one);

const comparisonFor = ({ before, after, differences, notes }: Comparison): Comparison => ({
  before: nameOnly(before),
  after: nameOnly(after),
  differences: differences.map((one) => ({ ...one, ...(one.from ? { from: nameOnly(one.from) } : {}), ...(one.to ? { to: nameOnly(one.to) } : {}) })),
  notes,
});

/** A step that says what was read in the memory. */
const ofMemory = ({ label }: RunStep): boolean => label.en === STEP.memory.en;

/** For a phone that the memory is off for. That a line was deleted may be said there: which one, only on the computer. */
function withoutMemory({ used: _used, offer: _offer, forgotten, ...shown }: ChatMessage): ChatMessage {
  return {
    ...shown,
    ...(forgotten ? { forgotten: { id: forgotten.id, text: "…", createdAt: forgotten.createdAt, ...(forgotten.undone ? { undone: true } : {}) } } : {}),
    steps: shown.steps.filter((step) => !ofMemory(step)),
  };
}

/** What was said in another conversation is not shown beside an answer; the marks of the other sources keep their order. */
function withoutOthers(message: ChatMessage): ChatMessage {
  const kept = message.citations.filter(({ sourcePath }) => readSourceRef(sourcePath).kind !== "conversation");
  if (kept.length === message.citations.length) return message;
  const text = message.text.replace(/ ?\[(\d+)\]/g, (mark, n: string) => {
    const at = kept.indexOf(message.citations[Number(n) - 1]!);
    return at < 0 ? "" : mark.replace(n, String(at + 1));
  });
  return { ...message, text, citations: kept };
}

/** The name of a file is enough on a phone: its place on this computer is not said. */
export function messageFor(guard: Guard, whole: ChatMessage): ChatMessage {
  if (!guard.narrow) return whole;
  const message = withoutOthers(whole);
  return {
    ...(guard.remembers(message.sessionId) ? message : withoutMemory(message)),
    citations: message.citations.map(nameOnly),
    ...(message.compared ? { compared: comparisonFor(message.compared) } : {}),
    attachments: message.attachments.map((one) => ("path" in one ? { ...one, path: one.name } : one)),
  };
}

/** The same for where the new words were read. */
export function changesFor(guard: Guard, set: ChangeSet): ChangeSet {
  if (!guard.narrow) return set;
  return { ...set, changes: set.changes.map((change) => ({ ...change, op: opWith(change.op, named), ...(change.sources ? { sources: change.sources.map(nameOnly) } : {}) })) };
}

/** Paths of this computer say who the person is and how they file things: not for a phone. */
export function docFor(guard: Guard, doc: CanvasDoc): CanvasDoc {
  return guard.narrow ? { ...doc, content: contentFor(doc.content), sourcePath: null, savedPath: null } : doc;
}

/** Where a cell was read: a phone is given the name of the file. */
const named = (cell: Cell): Cell => (cell.from ? { ...cell, from: { ...cell.from, sourcePath: cell.from.fileName } } : cell);
const contentFor = (content: DocContent): DocContent =>
  content.kind === "sheet" ? { ...content, sheets: content.sheets.map((sheet) => ({ ...sheet, rows: sheet.rows.map((row) => row.map(named)) })) } : content;

function opWith(op: DocOp, each: (cell: Cell) => Cell): DocOp {
  if (op.op === "set_cells") return { ...op, cells: op.cells.map((one) => ({ ...one, cell: one.cell && each(one.cell) })) };
  return op.op === "add_sheet" ? { ...op, sheet: { ...op.sheet, rows: op.sheet.rows.map((row) => row.map(each)) } } : op;
}

/** What a phone writes in a cell keeps the source it was shown, with its place on the computer. It can give no other. */
export function opsOf(guard: Guard, { content }: CanvasDoc, ops: DocOp[]): DocOp[] {
  if (!guard.narrow || content.kind !== "sheet") return ops;
  const known = content.sheets.flatMap((sheet) => sheet.rows.flatMap((row) => row.flatMap(({ from }) => from ?? [])));
  return ops.map((op) => opWith(op, (cell) => {
    if (!cell.from) return cell;
    const { from: said, ...rest } = cell;
    const from = known.find((one) => one.fileName === said.fileName && one.location === said.location && one.excerpt === said.excerpt);
    return { ...rest, ...(from ? { from } : {}) };
  }));
}

/** How the page looks and speaks, and if the memory is open to it. The letterhead, the vocabulary and the folders say who the person is. */
export function settingsFor(guard: Guard, settings: Settings): Settings {
  if (guard.isAdmin()) return settings;
  const { locale, theme, textSize, tone, shortcuts, useMemory, memoryOnPhone } = settings;
  return { ...DEFAULT_SETTINGS, locale, theme, textSize, tone, shortcuts, useMemory, memoryOnPhone };
}

export function stateFor(guard: Guard, device: Device, state: AppState): AppState {
  if (guard.isAdmin()) return state;
  return {
    ...state,
    settings: settingsFor(guard, state.settings),
    sessions: state.sessions.filter((session) => guard.sees(session.id)).map((session) => sessionFor(guard, session)),
    connectors: [],
    plugins: [],
    devices: state.devices.filter((other) => other.id === device.id),
    grants: [],
    examples: [],
    host: { nativePicker: false, pdf: false, reveal: false },
  };
}

/** A window of this computer: neither Word nor a phone. Only there does one speak to Cocoon. */
export const isWindow = ({ kind }: Device): boolean => kind === "desktop" || kind === "browser";
const OF_VOICE: ReadonlySet<GatewayEvent["type"]> = new Set<GatewayEvent["type"]>(["voice", "recording", "recording_deleted", "spoken"]);

/** The event as this device may see it, or null. A new type of event stays on the computer until it is listed here. */
export function eventFor(guard: Guard, device: Device, event: GatewayEvent): GatewayEvent | null {
  if (guard.isAdmin()) return OF_VOICE.has(event.type) && !isWindow(device) ? null : event;
  switch (event.type) {
    case "hello":
    case "ping":
    case "model":
      return event;
    case "settings":
      return { ...event, settings: settingsFor(guard, event.settings) };
    case "session":
      return guard.sees(event.session.id) ? { ...event, session: sessionFor(guard, event.session) } : null;
    case "session_deleted":
      return guard.sees(event.sessionId) ? event : null;
    case "step":
      return guard.seesPart(event.sessionId, event.messageId) && (!ofMemory(event.step) || guard.remembers(event.sessionId)) ? event : null;
    case "delta":
      return guard.seesPart(event.sessionId, event.messageId) ? event : null;
    case "message":
      return guard.seesMessage(event.message) ? { ...event, message: messageFor(guard, event.message) } : null;
    case "doc":
      return guard.sees(event.sessionId, event.doc.id) ? { ...event, doc: docFor(guard, event.doc) } : null;
    case "doc_closed":
      return guard.sees(event.sessionId, event.docId) ? event : null;
    case "changes":
      return guard.sees(event.sessionId, event.changeSet.docId) ? { ...event, changeSet: changesFor(guard, event.changeSet) } : null;
    case "approval":
      return guard.seesPart(event.approval.sessionId, event.approval.messageId) ? event : null;
    case "device":
      return event.device.id === device.id ? event : null;
    default:
      return null;
  }
}
