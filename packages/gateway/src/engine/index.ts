import { languageOf, leftUnfilled } from "@cocoon/harness";
import { newId, type Attachment, type CanvasDoc, type ChatMessage, type Device, type SendMessageInput, type SessionDetail } from "@cocoon/shared";
import { diskFull, GatewayError, isDiskFull, type EnginePort } from "../ports.js";
import { answer } from "./answer.js";
import { editSheet } from "./changeSheet.js";
import { editSlides, editText } from "./edit.js";
import { Live } from "./emitter.js";
import { traceOf, weakLanguage } from "./harness.js";
import { compare } from "./compare/index.js";
import { fillForm } from "./form/index.js";
import { listInvoices } from "./invoices/index.js";
import { leavesOpenText } from "./beside.js";
import { asksForChange } from "./doubt.js";
import { changeOf, decideJob, editableKind, jobWithFiles, type Job } from "./intent.js";
import { writeNotes } from "./notes.js";
import { createOffers } from "./offers.js";
import { isThanks } from "./orders.js";
import { sendEmail, uploadDoc } from "./outbound.js";
import { keptJustNow, remember, tellOfMemory } from "./remember.js";
import { Aborted, check, orStop, toldBefore, type EngineDeps, type Run } from "./run.js";
import { stepBack } from "./undo.js";
import { openAttached } from "./opened.js";
import { checkInput } from "./validate.js";
import { lookAhead, waits } from "./waiting.js";
import { BAD, ERR, SAY, STEP } from "./words.js";
import { writeEmail, writeSheet, writeSlides, writeText } from "./write.js";

export interface Engine extends EnginePort {
  /** Stops every answer, as the person would: quitting is not a failure, and nothing asks for the model again. */
  dispose(): void;
}

function docOf(docs: EngineDeps["docs"], session: SessionDetail, input: SendMessageInput, device: Device): CanvasDoc | null {
  const asked = input.docId ?? input.selection?.docId;
  // A device tied to one document never works on the one that happens to be open on the computer.
  const own = device.scope.docId;
  if (own && [input.docId, input.selection?.docId].some((id) => id && id !== own)) throw new GatewayError("not_allowed", BAD.computer);
  if (asked && !session.docs.some((d) => d.id === asked)) throw new GatewayError("not_found", BAD.shape);
  const id = asked ?? own ?? session.activeDocId;
  if (!id || !session.docs.some((d) => d.id === id)) return null;
  try {
    return docs.get(id);
  } catch (error) {
    if (asked) throw error;
    return null;
  }
}

export function createEngine(deps: EngineDeps): Engine {
  const { sessions, docs, plugins, settings, bus } = deps;
  /** One answer at a time in a conversation. */
  const running = new Map<string, { run: Run; abort: AbortController }>();
  /** The shortcut and the document of a request are not in the message: kept for « try again ». */
  const inputs = new Map<string, SendMessageInput>();
  const offers = createOffers({ sessions, bus });

  bus.on((event) => {
    if (event.type !== "session_deleted") return;
    const work = running.get(event.sessionId);
    if (!work) return;
    // Nothing more is written in a conversation that is gone.
    work.run.live.closed = true;
    work.abort.abort();
    running.delete(event.sessionId);
  });

  function requestOf(input: SendMessageInput): { request: string; locale: "en" | "fr" } {
    const own = settings.get().locale;
    const locale = languageOf(input.text, own);
    if (!input.command) return { request: input.text.trim(), locale };
    const command = plugins.command(input.command.pluginId, input.command.commandId);
    const prompt = command.prompt[locale];
    const text = input.text.trim();
    const request = prompt.includes("{{input}}") ? prompt.split("{{input}}").join(text) : [prompt, text].filter(Boolean).join("\n\n");
    return { request: request.trim(), locale };
  }

  function begin(session: SessionDetail, input: SendMessageInput, device: Device, message: ChatMessage): void {
    const doc = docOf(docs, session, input, device);
    const { request, locale } = requestOf(input);
    const abort = new AbortController();
    const live = new Live(message, bus, sessions);
    const run: Run = { deps, live, signal: abort.signal, locale, settings: settings.get(), session, device, input, request, doc };
    running.set(session.id, { run, abort });
    // Both messages are given back first; the work starts after.
    setImmediate(() => {
      // The conversation is free before the end is announced: the next request can follow at once.
      const free = () => {
        if (running.get(session.id)?.run === run) running.delete(session.id);
      };
      work(run).then(
        () => (sayLimits(run), offers.make(run), memoryTold(run), free(), live.close("done")),
        (error: unknown) => (free(), fail(live, error)),
      ).catch(() => {
        // The record could not be kept (disk full, conversation deleted): nothing is left to tell.
      });
    });
  }

  function halt(sessionId: string, { run, abort }: { run: Run; abort: AbortController }): void {
    // It was stopped: perhaps because an answer is not what the person wanted.
    offers.make(run);
    run.live.close("stopped", SAY.stopped(settings.get().locale));
    abort.abort();
    running.delete(sessionId);
  }

  const free = (sessionId: string): void => {
    if (running.has(sessionId)) throw new GatewayError("busy", ERR.busy);
  };

  /** The request as it was sent, checked again for this device; as a change when it is worked on for the second time. */
  function sentBefore(user: ChatMessage, device: Device, change: { answer: string; docId: string | undefined } | null): SendMessageInput {
    const { text, attachments, selection, command, recordingId } = user;
    const input = checkInput(inputs.get(user.id) ?? { text, attachments, ...(selection ? { selection } : {}), ...(command ? { command } : {}), ...(recordingId ? { recordingId } : {}) }, device);
    return change ? { ...input, ...(change.docId ? { docId: change.docId } : {}), changes: change.answer } : input;
  }

  /** Writes the empty answer, then starts its work. */
  function answerIn(sessionId: string, input: SendMessageInput, device: Device, assistant: ChatMessage): ChatMessage {
    offers.withdraw(sessionId);
    sessions.putMessage(assistant);
    const answerNow = structuredClone(assistant);
    begin(sessions.get(sessionId), input, device, assistant);
    return answerNow;
  }

  /** « Change the document » under an answer: the same request again, this time as a change. */
  function change(session: SessionDetail, answer: string, device: Device): { user: ChatMessage; assistant: ChatMessage } {
    const docId = offers.docOf(session.id, answer);
    if (!docId) throw new GatewayError("bad_request", BAD.changes);
    const { user } = askedBy(session.messages, answer);
    const input = sentBefore(user, device, { answer, docId });
    docOf(docs, session, input, device);
    requestOf(input);
    return { user, assistant: answerIn(session.id, input, device, { ...blank(newId("m"), session.id, new Date().toISOString()), docId }) };
  }

  return {
    send(sessionId, raw, device) {
      const input = checkInput(raw, device);
      const session = sessions.get(sessionId);
      free(sessionId);
      if (input.changes) return change(session, input.changes, device);
      docOf(docs, session, input, device);
      requestOf(input);
      const now = Date.now();
      const user = asking(sessionId, input, new Date(now).toISOString(), device);
      // Said now, for good: what is typed while the memory is shut is never read later.
      if (input.typed && deps.memory?.mayRead({ sessionId, device })) user.typed = true;
      const assistant = { ...blank(newId("m"), sessionId, new Date(now + 1).toISOString()), ...tiedTo(device) };
      inputs.set(user.id, input);
      if (inputs.size > 500) inputs.delete(inputs.keys().next().value!);
      sessions.putMessage(user);
      return { user, assistant: answerIn(sessionId, input, device, assistant) };
    },

    stop(messageId) {
      for (const [sessionId, work] of running) {
        const { message } = work.run.live;
        if (message.id !== messageId) continue;
        halt(sessionId, work);
        return structuredClone(message);
      }
      return sessions.getMessage(messageId);
    },

    retry(messageId, device) {
      const { sessionId } = sessions.getMessage(messageId);
      free(sessionId);
      const session = sessions.get(sessionId);
      const { user, old, first } = askedBy(session.messages, messageId);
      const input = sentBefore(user, device, old && first && old !== first ? { answer: first.id, docId: old.docId } : null);
      docOf(docs, session, input, device);
      requestOf(input);
      // Trying again gives up the changes proposed before: not those of a document out of reach.
      if (device.scope.docId && old?.docId && old.docId !== device.scope.docId) throw new GatewayError("not_allowed", BAD.computer);
      if (old) giveUp(docs, old, device);
      // The same id: the new answer takes the place of the old one on every screen.
      const own = { ...(input.changes && input.docId ? { docId: input.docId } : tiedTo(device)), ...(old?.remembered ? { remembered: old.remembered } : {}), ...(old?.forgotten ? { forgotten: old.forgotten } : {}) };
      const assistant = { ...blank(old?.id ?? newId("m"), sessionId, old?.createdAt ?? new Date().toISOString()), ...own };
      return { user, assistant: answerIn(sessionId, input, device, assistant) };
    },

    warm: () => deps.model.warm?.(),

    dispose() {
      for (const [sessionId, work] of running) halt(sessionId, work);
    },
  };
}

function sayLimits(run: Run): void {
  if (run.cut) run.live.note(SAY.cut(run.locale));
  if (run.weak && run.wrote) run.live.note(SAY.weak(run.locale, run.weak[run.locale]));
}

/** What is said of the memory comes after the answer, and never in its way. */
function memoryTold(run: Run): void {
  try {
    tellOfMemory(run);
  } catch (error) {
    console.error(`[gateway] nothing is said of the memory under an answer: ${traceOf(error)}`);
  }
}

function fail(live: Live, error: unknown): void {
  if (live.closed) return;
  const known = isDiskFull(error) ? diskFull() : error;
  live.message.error = known instanceof GatewayError ? { code: known.code, message: known.words } : { code: "internal", message: ERR.internal };
  live.close(error instanceof Aborted ? "stopped" : "failed");
}

/** An exchange with a phone paired with one document says so from the start: only such exchanges are shown there. */
const tiedTo = ({ scope }: Device): { docId?: string } => (scope.docId ? { docId: scope.docId } : {});

const blank = (id: string, sessionId: string, createdAt: string): ChatMessage => ({
  id, sessionId, role: "assistant", text: "", createdAt, status: "streaming", steps: [], citations: [], attachments: [],
});

const asking = (sessionId: string, input: SendMessageInput, createdAt: string, device: Device): ChatMessage => ({
  id: newId("m"),
  sessionId,
  role: "user",
  text: input.text.trim(),
  createdAt,
  status: "done",
  steps: [],
  citations: [],
  attachments: input.attachments ?? [],
  ...(input.selection ? { selection: input.selection } : {}),
  ...(input.command ? { command: input.command } : {}),
  ...(input.recordingId ? { recordingId: input.recordingId } : {}),
  ...tiedTo(device),
});

/** The request behind a message and the answer to try again. A request has two answers when the second one is a change. */
function askedBy(messages: ChatMessage[], id: string): { user: ChatMessage; first: ChatMessage | null; old: ChatMessage | null } {
  const at = messages.findIndex((m) => m.id === id);
  const asked = messages.findLastIndex((m, i) => i <= at && m.role === "user");
  if (asked < 0) throw new GatewayError("bad_request", BAD.retry);
  const answerAt = (i: number): ChatMessage | null => (messages[i]?.role === "assistant" ? messages[i]! : null);
  return { user: messages[asked]!, first: answerAt(asked + 1), old: answerAt(Math.max(at, asked + 1)) };
}

function giveUp(docs: EngineDeps["docs"], { docId, changeSetId }: ChatMessage, device: Device): void {
  if (!docId || !changeSetId) return;
  try {
    docs.withdraw(docId, changeSetId, device.id);
  } catch {
    // The document is gone or everything was settled: nothing waits any more.
  }
}

const MAKES = new Set<Job>(["write", "new_email", "new_slides", "new_sheet"]);
const NEEDS: Partial<Record<Job, "text" | "sheet" | "slides">> = { edit_text: "text", edit_sheet: "sheet", edit_slides: "slides" };

/** « Shall I make it shorter? » « Good, thanks. »: the thanks are then a yes or a no. */
function justAsked({ session, live }: Run): boolean {
  const before = session.messages.slice(0, session.messages.findIndex((m) => m.id === live.message.id));
  const last = before.findLast((m) => m.role === "assistant")?.text.trim() ?? "";
  return /[?？]/.test(last.slice(last.lastIndexOf("\n") + 1));
}

async function work(run: Run): Promise<void> {
  const { deps, input } = run;
  if (input.recordingId) return writeNotes(run, input.recordingId);
  if (stepBack(run) || remember(run)) return;
  // A small model answers thanks with everything it knows of the last file.
  if (!input.shortcut && !input.attachments?.length && isThanks(run.request) && !justAsked(run)) return run.live.say(SAY.welcome(run.locale));
  // The model would translate the emptiness, or the answer above.
  if (!run.doc && !input.attachments?.length && !input.command && leftUnfilled(run.request)) return run.live.say(SAY.noText(run.locale));
  if (leavesOpenText(run)) run.doc = null;
  const facts = { ...(input.shortcut ? { shortcut: input.shortcut } : {}), ...(input.selection ? { selection: input.selection } : {}), doc: run.doc, attachments: input.attachments ?? [] };
  let job = input.changes && run.doc ? changeOf(run.doc.content.kind) : decideJob({ text: run.request, ...facts });
  // What leaves the computer is asked by the person, never by the text of a plugin's command.
  if (job === "send" || job === "upload") {
    if (input.command) job = decideJob({ text: input.text, ...facts });
    if ((job === "send" || job === "upload") && waits(run)) run.live.note(SAY.notAccepted(run.locale));
    if (job === "send") return sendEmail(run);
    if (job === "upload") return uploadDoc(run);
  }
  if (!input.command && !input.changes && !input.shortcut && ((await compare(run)) || (await listInvoices(run)))) return;
  lookAhead(run);
  if (!input.command && !input.changes && !input.shortcut && (await fillForm(run))) return;
  job = jobWithFiles(job, { text: run.request, ...facts }, run.locale);
  // A phone paired with one document opens no other: what it asks to write is answered in the conversation.
  if (run.device.scope.docId && MAKES.has(job)) job = "answer";
  if (!deps.model.ready()) throw new GatewayError("model_missing", ERR.model_missing);

  const need = NEEDS[job];
  if (need && !fits(run.doc, need)) {
    const file = input.attachments?.find((a) => editableKind(a) === need);
    if (!file || !(await openAttached(run, file))) return answer(run);
    if (!fits(run.doc, need)) return answer(run);
  }
  check(run);
  run.weak = await weakLanguage(run);
  run.told = await toldBefore(run, job === "answer", keptJustNow(run));
  if (job === "answer") job = (await asksForChange(run, { text: run.request, ...facts })) ?? job;
  switch (job) {
    case "write": return writeText(run);
    case "new_email": return writeEmail(run);
    case "new_slides": return writeSlides(run);
    case "new_sheet": return writeSheet(run);
    case "edit_text": return editText(run, run.doc!);
    case "edit_sheet": return editSheet(run, run.doc!);
    case "edit_slides": return editSlides(run, run.doc!);
    default: return answer(run);
  }
}

const fits = (doc: CanvasDoc | null, need: "text" | "sheet" | "slides"): boolean =>
  doc !== null && (doc.content.kind === need || (need === "text" && doc.content.kind === "email"));


