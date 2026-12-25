import { newId, type Attachment, type CanvasDoc, type ChatMessage, type Device, type SendMessageInput, type SessionDetail } from "@cocoon/shared";
import { GatewayError, type EnginePort } from "../ports.js";
import { answer } from "./answer.js";
import { editSheet, editSlides, editText } from "./edit.js";
import { Live } from "./emitter.js";
import { asksForChange } from "./doubt.js";
import { decideJob, editableKind, jobWithFiles, type Job } from "./intent.js";
import { languageOf } from "./language.js";
import { sendEmail, uploadDoc } from "./outbound.js";
import { Aborted, check, orStop, type EngineDeps, type Run } from "./run.js";
import { stepBack } from "./undo.js";
import { checkInput } from "./validate.js";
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
  const running = new Map<string, { live: Live; abort: AbortController }>();
  /** The shortcut and the document of a request are not in the message: kept for « try again ». */
  const inputs = new Map<string, SendMessageInput>();

  bus.on((event) => {
    if (event.type !== "session_deleted") return;
    const run = running.get(event.sessionId);
    if (!run) return;
    // Nothing more is written in a conversation that is gone.
    run.live.closed = true;
    run.abort.abort();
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
    running.set(session.id, { live, abort });
    const run: Run = { deps, live, signal: abort.signal, locale, settings: settings.get(), session, device, input, request, doc };
    // Both messages are given back first; the work starts after.
    setImmediate(() => {
      // The conversation is free before the end is announced: the next request can follow at once.
      const free = () => {
        if (running.get(session.id)?.live === live) running.delete(session.id);
      };
      work(run).then(
        () => (sayCut(run), free(), live.close("done")),
        (error: unknown) => (free(), fail(live, error)),
      ).catch(() => {
        // The record could not be kept (disk full, conversation deleted): nothing is left to tell.
      });
    });
  }

  function halt(sessionId: string, { live, abort }: { live: Live; abort: AbortController }): void {
    live.close("stopped", SAY.stopped(settings.get().locale));
    abort.abort();
    running.delete(sessionId);
  }

  const free = (sessionId: string): void => {
    if (running.has(sessionId)) throw new GatewayError("busy", ERR.busy);
  };

  return {
    send(sessionId, raw, device) {
      const input = checkInput(raw, device);
      const session = sessions.get(sessionId);
      free(sessionId);
      docOf(docs, session, input, device);
      requestOf(input);
      const now = Date.now();
      const user: ChatMessage = {
        id: newId("m"),
        sessionId,
        role: "user",
        text: input.text.trim(),
        createdAt: new Date(now).toISOString(),
        status: "done",
        steps: [],
        citations: [],
        attachments: input.attachments ?? [],
        ...(input.selection ? { selection: input.selection } : {}),
        ...(input.command ? { command: input.command } : {}),
        ...tiedTo(device),
      };
      const assistant = { ...blank(newId("m"), sessionId, new Date(now + 1).toISOString()), ...tiedTo(device) };
      inputs.set(user.id, input);
      if (inputs.size > 500) inputs.delete(inputs.keys().next().value!);
      sessions.putMessage(user);
      sessions.putMessage(assistant);
      const answerNow = structuredClone(assistant);
      begin(sessions.get(sessionId), input, device, assistant);
      return { user, assistant: answerNow };
    },

    stop(messageId) {
      for (const [sessionId, run] of running) {
        if (run.live.message.id !== messageId) continue;
        halt(sessionId, run);
        return structuredClone(run.live.message);
      }
      return sessions.getMessage(messageId);
    },

    retry(messageId, device) {
      const { sessionId } = sessions.getMessage(messageId);
      free(sessionId);
      const session = sessions.get(sessionId);
      const at = session.messages.findIndex((m) => m.id === messageId);
      const asked = session.messages[at]?.role === "user" ? at : at - 1;
      const user = session.messages[asked];
      if (user?.role !== "user") throw new GatewayError("bad_request", BAD.retry);
      const old = session.messages[asked + 1];
      const input = checkInput(
        inputs.get(user.id) ?? { text: user.text, attachments: user.attachments, ...(user.selection ? { selection: user.selection } : {}), ...(user.command ? { command: user.command } : {}) },
        device,
      );
      docOf(docs, session, input, device);
      requestOf(input);
      // Trying again gives up the changes proposed before: not those of a document out of reach.
      if (device.scope.docId && old?.docId && old.docId !== device.scope.docId) throw new GatewayError("not_allowed", BAD.computer);
      if (old?.role === "assistant" && old.changeSetId && old.docId) {
        try {
          docs.settle(old.docId, old.changeSetId, { reject: "all" }, device.id);
        } catch {
          // The document is gone or everything was settled: nothing waits any more.
        }
      }
      // The same id: the new answer takes the place of the old one on every screen.
      const again = old?.role === "assistant" ? old : null;
      const assistant = { ...blank(again?.id ?? newId("m"), sessionId, again?.createdAt ?? new Date().toISOString()), ...tiedTo(device) };
      sessions.putMessage(assistant);
      const answerNow = structuredClone(assistant);
      begin(sessions.get(sessionId), input, device, assistant);
      return { user, assistant: answerNow };
    },

    dispose() {
      for (const [sessionId, run] of running) halt(sessionId, run);
    },
  };
}

function sayCut(run: Run): void {
  if (run.cut) run.live.note(SAY.cut(run.locale));
}

function fail(live: Live, error: unknown): void {
  if (live.closed) return;
  const known = error instanceof GatewayError;
  live.message.error = known ? { code: error.code, message: error.words } : { code: "internal", message: ERR.internal };
  live.close(error instanceof Aborted ? "stopped" : "failed");
}

/** An exchange with a phone paired with one document says so from the start: only such exchanges are shown there. */
const tiedTo = ({ scope }: Device): { docId?: string } => (scope.docId ? { docId: scope.docId } : {});

const blank = (id: string, sessionId: string, createdAt: string): ChatMessage => ({
  id, sessionId, role: "assistant", text: "", createdAt, status: "streaming", steps: [], citations: [], attachments: [],
});

const MAKES = new Set<Job>(["write", "new_email", "new_slides", "new_sheet"]);
const NEEDS: Partial<Record<Job, "text" | "sheet" | "slides">> = { edit_text: "text", edit_sheet: "sheet", edit_slides: "slides" };

async function work(run: Run): Promise<void> {
  const { deps, input } = run;
  if (stepBack(run)) return;
  const facts = { ...(input.shortcut ? { shortcut: input.shortcut } : {}), ...(input.selection ? { selection: input.selection } : {}), doc: run.doc, attachments: input.attachments ?? [] };
  let job = decideJob({ text: run.request, ...facts });
  // What leaves the computer is asked by the person, never by the text of a plugin's command.
  if (job === "send" || job === "upload") {
    if (input.command) job = decideJob({ text: input.text, ...facts });
    if (job === "send") return sendEmail(run);
    if (job === "upload") return uploadDoc(run);
  }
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

/** « Translate this file »: it opens on the left, and the changes are proposed there. */
async function openAttached(run: Run, file: Attachment): Promise<boolean> {
  if ((file.kind !== "file" && file.kind !== "upload") || run.device.scope.docId) return false;
  const step = run.live.step("read", STEP.reading(file.name));
  try {
    run.doc = await orStop(run.signal, run.deps.docs.open(run.session.id, file.kind === "file" ? { path: file.path } : { uploadId: file.uploadId }));
    run.input = { ...run.input, attachments: (run.input.attachments ?? []).filter((a) => a !== file) };
    run.live.mark(step, "done");
    return true;
  } catch (error) {
    if (error instanceof Aborted) throw error;
    // The answer reads it again and says plainly why it could not.
    run.live.mark(step, "failed");
    return false;
  }
}

