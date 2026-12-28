import type {
  Approval, AppState, CanvasDoc, ChangeSet, ChatMessage, Connector, Device, GatewayEvent, ModelReadinessStatus, Plugin, Recording, RunStep, SessionDetail, SessionSummary,
} from "@cocoon/shared";
import type { StoreState } from "./state.js";

/** What each event does to the state. Pure: the same event twice gives the same state. */

export const LOCAL = "local_";

function upsert<T extends { id: string }>(list: readonly T[], item: T): T[] {
  const at = list.findIndex((one) => one.id === item.id);
  if (at < 0) return [...list, item];
  const next = [...list];
  next[at] = item;
  return next;
}

const withApp = (state: StoreState, change: (app: AppState) => Partial<AppState>): StoreState =>
  state.app ? { ...state, app: { ...state.app, ...change(state.app) } } : state;

function withDetail(state: StoreState, sessionId: string, change: (detail: SessionDetail) => SessionDetail): StoreState {
  const detail = state.details[sessionId];
  if (!detail) return state;
  const next = change(detail);
  return next === detail ? state : { ...state, details: { ...state.details, [sessionId]: next } };
}

export function sortSessions(sessions: readonly SessionSummary[]): SessionSummary[] {
  return [...sessions].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));
}

/** A phone given one document stays on it, whatever is opened or made on the computer meanwhile. */
function activeFor(state: StoreState, { activeDocId, docs }: SessionSummary): string | null {
  const given = state.app?.me.scope.docId;
  return activeDocId ?? (given && docs.some((doc) => doc.id === given) ? given : null);
}

export function putSession(state: StoreState, session: SessionSummary): StoreState {
  const { id, title, createdAt, updatedAt, origin, pinned, running, docs } = session;
  const activeDocId = activeFor(state, session);
  const summary: SessionSummary = { id, title, createdAt, updatedAt, origin, pinned, running, activeDocId, docs };
  const next = withApp(state, (app) => ({ sessions: sortSessions(upsert(app.sessions, summary)) }));
  return withDetail(next, id, (detail) => ({ ...detail, ...summary }));
}

export function dropSession(state: StoreState, sessionId: string): StoreState {
  const { [sessionId]: _gone, ...details } = state.details;
  const { [sessionId]: meetings = [], ...recordings } = state.recordings;
  const spoken = { ...state.spoken };
  for (const { id } of meetings) delete spoken[id];
  return withApp({ ...state, details, recordings, spoken }, (app) => ({ sessions: app.sessions.filter((one) => one.id !== sessionId) }));
}

/** A fresh reading never takes back words that already came by events. */
function freshest(held: ChatMessage | undefined, read: ChatMessage): ChatMessage {
  if (!held || read.status !== "streaming") return read;
  if (held.status !== "streaming") return held;
  return held.text.length > read.text.length ? held : read;
}

export function putDetail(state: StoreState, detail: SessionDetail): StoreState {
  const held = state.details[detail.id];
  const messages = detail.messages.map((one) => freshest(held?.messages.find((m) => m.id === one.id), one));
  const approvals = detail.approvals.map((one) => furthest(held?.approvals.find((a) => a.id === one.id), one));
  const waiting = held?.messages.filter((m) => m.id.startsWith(LOCAL)) ?? [];
  let next: StoreState = { ...state, details: { ...state.details, [detail.id]: { ...detail, approvals, messages: [...messages, ...waiting] } } };
  next = putSession(next, detail);
  for (const set of detail.changeSets) next = putChangeSet(next, set);
  return next;
}

export function putMessage(state: StoreState, message: ChatMessage): StoreState {
  return withDetail(state, message.sessionId, (detail) => {
    let messages = detail.messages;
    // The words shown at once by `send` give their place to the real message.
    if (message.role === "user" && !messages.some((m) => m.id === message.id)) {
      const local = messages.findIndex((m) => m.id.startsWith(LOCAL) && m.text === message.text);
      if (local >= 0) messages = messages.filter((_, i) => i !== local);
    }
    return { ...detail, messages: upsert(messages, message) };
  });
}

/** The answer of a request can come after the events it caused: it only fills what is missing. */
export function addMessage(state: StoreState, message: ChatMessage): StoreState {
  return state.details[message.sessionId]?.messages.some((m) => m.id === message.id) ? state : putMessage(state, message);
}

export const dropMessage = (state: StoreState, sessionId: string, messageId: string): StoreState =>
  withDetail(state, sessionId, (detail) =>
    detail.messages.some((m) => m.id === messageId) ? { ...detail, messages: detail.messages.filter((m) => m.id !== messageId) } : detail);

export function changeMessage(
  state: StoreState, sessionId: string, messageId: string, change: (message: ChatMessage) => ChatMessage,
): StoreState {
  return withDetail(state, sessionId, (detail) => {
    const at = detail.messages.findIndex((m) => m.id === messageId);
    if (at < 0) return detail;
    const messages = [...detail.messages];
    messages[at] = change(messages[at]);
    return { ...detail, messages };
  });
}

const putStep = (state: StoreState, sessionId: string, messageId: string, step: RunStep): StoreState =>
  changeMessage(state, sessionId, messageId, (m) => ({ ...m, steps: upsert(m.steps, step) }));

export function putChangeSet(state: StoreState, set: ChangeSet): StoreState {
  const next = { ...state, changeSets: { ...state.changeSets, [set.docId]: upsert(state.changeSets[set.docId] ?? [], set) } };
  return withDetail(next, set.sessionId, (detail) => ({ ...detail, changeSets: upsert(detail.changeSets, set) }));
}

export const putDoc = (state: StoreState, doc: CanvasDoc): StoreState => ({ ...state, docs: { ...state.docs, [doc.id]: doc } });

export function dropDoc(state: StoreState, docId: string): StoreState {
  const { [docId]: _doc, ...docs } = state.docs;
  const { [docId]: _sets, ...changeSets } = state.changeSets;
  return { ...state, docs, changeSets };
}

/** What has left does not come back: a late reply never takes an approval back to an earlier step. */
const STEP: Record<Approval["status"], number> = { pending: 0, approved: 1, done: 2, failed: 2, denied: 2, expired: 2 };
const furthest = (held: Approval | undefined, read: Approval): Approval =>
  held && (STEP[held.status] === 2 || STEP[held.status] > STEP[read.status]) ? held : read;

export const putApproval = (state: StoreState, approval: Approval): StoreState =>
  withDetail(state, approval.sessionId, (detail) => ({
    ...detail, approvals: upsert(detail.approvals, furthest(detail.approvals.find((one) => one.id === approval.id), approval)),
  }));
export const putConnector = (state: StoreState, connector: Connector): StoreState =>
  withApp(state, (app) => ({ connectors: upsert(app.connectors, connector) }));
export const putPlugin = (state: StoreState, plugin: Plugin): StoreState =>
  withApp(state, (app) => ({ plugins: upsert(app.plugins, plugin) }));
export const dropPlugin = (state: StoreState, id: string): StoreState =>
  withApp(state, (app) => ({ plugins: app.plugins.filter((one) => one.id !== id) }));
/** A revoked device is gone for the person too. */
export const putDevice = (state: StoreState, device: Device): StoreState =>
  device.status === "revoked" ? dropDevice(state, device.id) : withApp(state, (app) => ({ devices: upsert(app.devices, device) }));
export const dropDevice = (state: StoreState, id: string): StoreState =>
  withApp(state, (app) => ({ devices: app.devices.filter((one) => one.id !== id) }));
export const putApp = (state: StoreState, values: Partial<AppState>): StoreState => withApp(state, () => values);

/** Only for a conversation that was read: else its older meetings would seem not to exist. */
export const putRecording = (state: StoreState, one: Recording): StoreState => {
  const held = state.recordings[one.sessionId];
  return held ? { ...state, recordings: { ...state.recordings, [one.sessionId]: upsert(held, one) } } : state;
};
function dropRecording(state: StoreState, sessionId: string, recordingId: string): StoreState {
  const { [recordingId]: _lines, ...spoken } = state.spoken;
  const held = state.recordings[sessionId];
  return held ? { ...state, spoken, recordings: { ...state.recordings, [sessionId]: held.filter((one) => one.id !== recordingId) } } : state;
}

/** A phone that was just allowed learns here what it may do. */
function putMyScope(state: StoreState, device: Device): StoreState {
  const me = state.app?.me;
  return me?.deviceId === device.id ? putApp(state, { me: { ...me, scope: device.scope } }) : state;
}

/** The gateway tells a failure, then at once that nothing goes on: it stays until one tries again, or it could never be read. */
const failure = ({ modelProgress: last }: StoreState, { ready }: ModelReadinessStatus) =>
  last?.phase === "error" && !(ready && last.operation === "install") ? last : null;

/** Events that only touch the state. Words, documents and a new active document need more (`store.ts`). */
export function reduce(state: StoreState, event: GatewayEvent): StoreState {
  switch (event.type) {
    case "session": return putSession(state, event.session);
    case "session_deleted": return dropSession(state, event.sessionId);
    case "message": return putMessage(state, event.message);
    case "step": return putStep(state, event.sessionId, event.messageId, event.step);
    case "doc_closed": return dropDoc(state, event.docId);
    case "changes": return putChangeSet(state, event.changeSet);
    case "approval": return putApproval(state, event.approval);
    case "connector": return putConnector(state, event.connector);
    case "plugin": return putPlugin(state, event.plugin);
    case "plugin_deleted": return dropPlugin(state, event.pluginId);
    case "device": return putMyScope(putDevice(state, event.device), event.device);
    case "settings": return putApp(state, { settings: event.settings });
    case "grants": return putApp(state, { grants: event.grants });
    case "model": return { ...putApp(state, { model: event.status }), modelProgress: event.progress ?? failure(state, event.status) };
    // Said until one tries again, as for the assistant.
    case "voice": return { ...putApp(state, { voice: event.status }), voiceProgress: event.progress ?? (state.voiceProgress?.phase === "error" && event.status.state !== "ready" ? state.voiceProgress : null) };
    case "recording": return putRecording(state, event.recording);
    case "recording_deleted": return dropRecording(state, event.sessionId, event.recordingId);
    // The last line can still change: what comes takes the place of all from there on. After a gap, `store.ts` reads them again.
    case "spoken": {
      const held = state.spoken[event.recordingId];
      if (!held || event.at > held.length) return state;
      return { ...state, spoken: { ...state.spoken, [event.recordingId]: [...held.slice(0, event.at), ...event.lines] } };
    }
    default: return state;
  }
}
