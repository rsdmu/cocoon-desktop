import {
  newId,
  type CanvasDoc, type ChatMessage, type DocOp, type GatewayEvent, type SendMessageInput, type SessionDetail, type Settings, type Spoken,
} from "@cocoon/shared";
import { createChoices, type Choices } from "./choices.js";
import { createWords, type WordsInbox } from "./deltas.js";
import { createEdits, type Edits } from "./edits/index.js";
import { listening } from "./listening.js";
import { LOCAL, addMessage, dropMessage, dropSession, putApp, putMessage, reduce, sortSessions } from "./reduce.js";
import { asClientError, toastError } from "./say.js";
import { emptyState, getState, selectionCell, stateCell, update } from "./state.js";
import type { CocoonClient, Step } from "./types.js";

export * from "./hooks.js";
export type { StoreState } from "./state.js";
export { ClientError } from "./types.js";

/**
 * One store a page. The gateway is the truth; this is what the page knows of it.
 * Every answer of `client()` also enters the store, so an area never has to put it there.
 */
interface Running {
  client: CocoonClient;
  edits: Edits;
  words: WordsInbox;
  choices: Choices;
  /** Reading a document twice at the same time serves no one. */
  reading: Map<string, Promise<CanvasDoc>>;
  close: () => void;
}
let running: Running | null = null;

const now = (): Running => {
  if (!running) throw new Error("The store is not started");
  return running;
};

export const client = (): CocoonClient => now().client;

export async function startStore(raw: CocoonClient): Promise<void> {
  running?.close();
  stateCell.set(emptyState());
  selectionCell.set(null);

  const edits = createEdits(raw);
  const words = createWords((sessionId) => void readSession(sessionId).catch(() => undefined));
  const choices = createChoices((settings) => running === mine && update((state) => putApp(state, { settings })));
  const early: GatewayEvent[] = [];
  let ready = false;
  const stopEvents = raw.events(
    (event) => (ready ? receive(event) : void early.push(event)),
    (link) => {
      update((state) => (state.link === link ? state : { ...state, link }));
      if (link === "on") edits.hurry();
    },
    () => void (ready && actions.refresh().catch(() => undefined)),
  );
  const seen = () => edits.leave(document.visibilityState === "hidden");
  const left = () => edits.leave(true);
  document.addEventListener("visibilitychange", seen);
  window.addEventListener("pageshow", seen);
  window.addEventListener("pagehide", left);
  const close = () => {
    stopEvents();
    edits.close();
    words.close();
    document.removeEventListener("visibilitychange", seen);
    window.removeEventListener("pageshow", seen);
    window.removeEventListener("pagehide", left);
  };
  const mine: Running = { client: listening(raw, { edits, words, choices }, () => running === mine), edits, words, choices, reading: new Map(), close };
  running = mine;
  try {
    const app = await raw.state();
    if (running !== mine) return;
    update((state) => ({ ...state, app: { ...choices.app(app), sessions: sortSessions(app.sessions) } }));
    ready = true;
    early.forEach(receive);
  } catch (error) {
    if (running === mine) running = null;
    close();
    throw error;
  }
}

function receive(event: GatewayEvent): void {
  const { edits, words, choices } = now();
  switch (event.type) {
    case "delta":
      return words.add(event);
    case "message":
      words.forget(event.message.id);
      break;
    case "doc":
      return edits.receive(event.doc);
    case "settings":
      return update((state) => putApp(state, { settings: choices.over(event.settings) }));
    case "session":
      update((state) => reduce(state, event));
      if (getState().details[event.session.id]) void readActiveDoc(event.session.id);
      return;
    case "changes":
      if (!getState().docs[event.changeSet.docId] && getState().details[event.changeSet.sessionId]) {
        void readDoc(event.changeSet.docId).catch(() => undefined);
      }
      break;
    case "spoken": {
      const held = getState().spoken[event.recordingId];
      if (held && (event.at > held.length || readingLines.has(event.recordingId))) void readLines(event.recordingId).catch(() => undefined);
      break;
    }
    case "recording": {
      // The voices are known: each line has its own now.
      const { id, sessionId, state: at } = event.recording;
      const before = getState().recordings[sessionId]?.find((one) => one.id === id);
      update((state) => reduce(state, event));
      if (before && before.state !== at && at === "ready") void readLines(id).catch(() => undefined);
      return;
    }
    default:
  }
  update((state) => reduce(state, event));
}

/* ───────── Reading ───────── */

function readDoc(id: string): Promise<CanvasDoc> {
  const { client: from, reading } = now();
  const already = reading.get(id);
  if (already) return already;
  const read = from.doc(id).finally(() => reading.delete(id));
  reading.set(id, read);
  return read;
}

async function readActiveDoc(sessionId: string): Promise<void> {
  const id = getState().details[sessionId]?.activeDocId;
  if (id && !getState().docs[id]) await readDoc(id).catch(() => undefined);
}

async function readSession(id: string): Promise<SessionDetail> {
  const detail = await now().client.session(id);
  await Promise.all([readActiveDoc(id), readRecordings(id)]);
  return detail;
}

async function readRecordings(sessionId: string): Promise<void> {
  if (!getState().app?.voice?.meetings) return;
  const meetings = await now().client.recordings(sessionId);
  await Promise.all(meetings.map((one) => readLines(one.id)));
}

/** True: something was said while it was read, and it is read once more. */
const readingLines = new Map<string, boolean>();

async function readLines(id: string): Promise<void> {
  if (readingLines.has(id)) return void readingLines.set(id, true);
  try {
    do {
      readingLines.set(id, false);
      const lines: Spoken[] = [];
      for (let total = 1; lines.length < total;) {
        const part = await now().client.recordingLines(id, lines.length);
        if (!part.lines.length) break;
        lines.push(...part.lines);
        total = part.total;
      }
      update((s) => ({ ...s, spoken: { ...s.spoken, [id]: lines } }));
    } while (readingLines.get(id));
  } finally {
    readingLines.delete(id);
  }
}

/* ───────── What a person does ───────── */

/** Every failure is said once in a toast, then given to the caller. */
async function said<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    toastError(error);
    throw asClientError(error);
  }
}

const quiet = <T>(work: Promise<T>): Promise<T> => {
  // Callers that do not wait must not make an « unhandled rejection »: the toast has spoken.
  work.catch(() => undefined);
  return work;
};

async function sendNow(sessionId: string, asked: SendMessageInput): Promise<{ user: ChatMessage; assistant: ChatMessage }> {
  const { client: to, edits } = now();
  // What a phone asks is about the document it was given, not about the one open on the computer.
  const { app, details } = getState();
  const given = details[sessionId]?.docs.find((doc) => doc.id === app?.me.scope.docId)?.id;
  const input: SendMessageInput = given && !asked.docId ? { ...asked, docId: given } : asked;
  const local: ChatMessage = {
    id: LOCAL + newId("m"), sessionId, role: "user", text: input.text, createdAt: new Date().toISOString(), status: "done",
    steps: [], citations: [], attachments: input.attachments ?? [], selection: input.selection, command: input.command, recordingId: input.recordingId,
  };
  update((s) => putMessage(s, local));
  const without = () => update((s) => dropMessage(s, sessionId, local.id));
  try {
    const docId = input.docId ?? getState().details[sessionId]?.activeDocId;
    if (docId) await edits.drain(docId);
    const answer = await to.send(sessionId, input);
    without();
    update((s) => addMessage(addMessage(s, answer.user), answer.assistant));
    return answer;
  } catch (error) {
    without();
    throw error;
  }
}

async function changeNow(sessionId: string, answerId: string): Promise<{ user: ChatMessage; assistant: ChatMessage }> {
  const { client: to, edits } = now();
  // What was typed since is part of what changes.
  await Promise.all((getState().details[sessionId]?.docs ?? []).map((doc) => edits.drain(doc.id)));
  const answer = await to.send(sessionId, { text: "", changes: answerId });
  update((s) => addMessage(addMessage(s, answer.user), answer.assistant));
  return answer;
}

/**
 * `doc` is what a step made: `over` is called once something else is written after it, whoever writes.
 * False when that is already so, and « undo » would take back another step.
 */
export function untilChanged(doc: CanvasDoc, over: () => void): boolean {
  const made = getState().docs[doc.id];
  if (made?.revision !== doc.revision || now().edits.waits(doc.id)) return false;
  const stop = stateCell.subscribe(() => {
    const held = getState().docs[doc.id];
    if (held?.content === made.content && held.title === made.title) return;
    stop();
    over();
  });
  return true;
}

export const actions = {
  openSession: (id: string): Promise<SessionDetail> => quiet(said(readSession(id))),
  newSession: (title?: string): Promise<SessionDetail> => quiet(said(client().createSession(title))),
  /** `quiet`: the caller says a refusal itself, beside the words, and no toast repeats it. */
  send: (sessionId: string, input: SendMessageInput, how: { quiet?: boolean } = {}) =>
    quiet(how.quiet ? sendNow(sessionId, input) : said(sendNow(sessionId, input))),
  /** Its request was also an order: it is worked on again, as a change of the document. Nothing is written twice. */
  change: (sessionId: string, answerId: string) => quiet(said(changeNow(sessionId, answerId))),
  stop: (messageId: string): Promise<ChatMessage> => quiet(said(client().stop(messageId))),
  retry: (messageId: string) =>
    quiet(said(client().retry(messageId).then((answer) => {
      update((s) => addMessage(addMessage(s, answer.user), answer.assistant));
      return answer;
    }))),
  /** Shown at once. The promise ends when the gateway has it; a failure has already been said. `step`: « undo » takes back this alone. */
  edit: (docId: string, ops: DocOp[], how: { step?: Step } = {}): Promise<CanvasDoc> => now().edits.edit(docId, ops, how.step),
  undo: (docId: string): Promise<CanvasDoc> => quiet(said(client().undo(docId))),
  redo: (docId: string): Promise<CanvasDoc> => quiet(said(client().redo(docId))),
  settle: (docId: string, setId: string, choice: { accept?: string[] | "all"; reject?: string[] | "all" }) =>
    quiet(said(client().settle(docId, setId, choice))),
  patchSettings(values: Partial<Settings>): Promise<Settings> {
    const { client: to, choices } = now();
    return quiet(said(choices.make(values, () => to.patchSettings(values))));
  },
  /** Reads everything this page shows again. Said by the caller, because it also runs by itself. */
  async refresh(): Promise<void> {
    const { client: from, choices } = now();
    const app = await from.state();
    update((s) => ({ ...s, app: { ...choices.app(app), sessions: sortSessions(app.sessions) } }));
    const known = new Set(app.sessions.map((one) => one.id));
    const { details, docs } = getState();
    for (const id of Object.keys(details)) if (!known.has(id)) update((s) => dropSession(s, id));
    await Promise.allSettled([
      ...Object.keys(details).filter((id) => known.has(id)).map(readSession),
      ...Object.keys(docs).map(readDoc),
    ]);
  },
};
