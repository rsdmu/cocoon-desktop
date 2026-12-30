import {
  newId, type Approval, type CanvasDoc, type ChangeSet, type ChatMessage, type MemoryLine, type MemoryReview, type ReplacedCopies, type RunStep, type SendMessageInput, type SessionDetail,
  type SessionSummary,
} from "@cocoon/shared";
import { both, p } from "./fixtures/make.js";
import { summaryOfSession } from "./fixtures/talk.js";
import { refuse } from "./office.js";
import { play } from "./script.js";
import { OfficeWork } from "./work.js";

type Pair = { user: ChatMessage; assistant: ChatMessage };

/** The right side of the mock: conversations, answers that come word by word, approvals. */
export class OfficeTalk extends OfficeWork {
  private readonly stopped = new Set<string>();
  private kept: ReplacedCopies = { files: 3, bytes: 12_400_000 };

  sessions(query = ""): Promise<SessionSummary[]> {
    const wanted = query.trim().toLowerCase();
    const holds = (words: string) => words.toLowerCase().includes(wanted);
    return this.reply(() => this.held.details.filter((one) => holds(one.title) || one.messages.some((m) => holds(m.text))).map(summaryOfSession));
  }
  createSession(title?: string, how?: { memory: false }): Promise<SessionDetail> {
    return this.reply(() => {
      const at = new Date().toISOString();
      const detail: SessionDetail = {
        id: newId("s"), title: title ?? this.held.ctx.t("New conversation", "Nouvelle conversation"), createdAt: at, updatedAt: at,
        origin: "desktop", pinned: false, running: false, activeDocId: null, docs: [], messages: [], changeSets: [], approvals: [], ...how,
      };
      this.held.details.unshift(detail);
      this.tellSession(detail);
      return detail;
    });
  }
  session(id: string): Promise<SessionDetail> {
    return this.reply(() => this.detail(id));
  }
  patchSession(id: string, values: { title?: string; pinned?: boolean; activeDocId?: string | null }): Promise<SessionSummary> {
    return this.reply(() => this.touch(this.detail(id), values));
  }
  deleteSession(id: string): Promise<void> {
    return this.reply(() => {
      this.held.details = this.held.details.filter((one) => one.id !== id);
      this.held.app.sessions = this.held.details.map(summaryOfSession);
      this.emit({ type: "session_deleted", sessionId: id });
    });
  }
  private told(messageId: string, change: (message: ChatMessage) => Partial<ChatMessage>): Promise<ChatMessage> {
    return this.reply(() => {
      const detail = this.held.details.find((one) => one.messages.some((message) => message.id === messageId));
      const at = detail?.messages.findIndex((message) => message.id === messageId) ?? -1;
      if (!detail || at < 0) return refuse("not_found", both("This is not there any more.", "Ceci n’est plus là."));
      const message = { ...detail.messages[at], ...change(detail.messages[at]) };
      detail.messages[at] = message;
      this.emit({ type: "message", message });
      return message;
    });
  }
  undoRemembered(messageId: string): Promise<ChatMessage> {
    return this.told(messageId, ({ remembered, forgotten }) => (remembered ? { remembered: { ...remembered, undone: true } } : { forgotten: forgotten && { ...forgotten, undone: true } }));
  }
  answerOffer(messageId: string, answer: "yes" | "no"): Promise<ChatMessage> {
    return this.told(messageId, ({ offer }) => ({
      offer: offer && { ...offer, answer },
      ...(offer && answer === "yes" ? { remembered: { id: offer.id, text: offer.text, where: "memory" as const } } : {}),
    }));
  }
  memory(): Promise<MemoryLine[]> {
    return this.reply(() => this.held.memory);
  }
  changeMemory(id: string, text: string): Promise<MemoryLine> {
    return this.reply(() => {
      const found = this.held.memory.find((one) => one.id === id) ?? refuse("not_found", both("This is not there any more.", "Ceci n’est plus là."));
      const line = { ...found, text };
      this.held.memory = this.held.memory.map((one) => (one.id === id ? line : one));
      return line;
    });
  }
  deleteMemory(id: string): Promise<void> {
    return this.reply(() => void (this.held.memory = this.held.memory.filter((one) => one.id !== id)));
  }
  deleteAllMemory(): Promise<void> {
    return this.reply(() => void (this.held.memory = []));
  }
  // The mock keeps nothing by itself: there is never a review to take back.
  memoryReview(): Promise<MemoryReview | null> {
    return this.reply(() => null);
  }
  undoMemoryReview(_id: string): Promise<MemoryLine[]> {
    return this.reply(() => this.held.memory);
  }
  seenMemory(ids: string[]): Promise<void> {
    return this.reply(() => void (this.held.memory = this.held.memory.map(({ isNew, ...line }) => (ids.includes(line.id) || !isNew ? line : { ...line, isNew }))));
  }
  copies(): Promise<ReplacedCopies> {
    return this.reply(() => this.kept);
  }
  deleteCopies(): Promise<ReplacedCopies> {
    return this.reply(() => (this.kept = { files: 0, bytes: 0 }));
  }
  async deleteAllSessions(): Promise<void> {
    for (const { id } of [...this.held.details]) await this.deleteSession(id);
  }

  send(sessionId: string, input: SendMessageInput): Promise<Pair> {
    return this.reply(() => {
      const detail = this.detail(sessionId);
      if (!this.held.app.model.ready) {
        refuse("model_missing", both("The assistant is not on this computer yet. Prepare it first.", "L’assistant n’est pas encore sur cet ordinateur. Préparez-le d’abord."));
      }
      if (detail.running) refuse("busy", both("Wait for the answer, or stop it.", "Attendez la réponse, ou arrêtez-la."));
      const base = { sessionId, createdAt: new Date().toISOString(), citations: [] };
      const user: ChatMessage = {
        ...base, id: newId("m"), role: "user", text: input.text, status: "done", steps: [], attachments: input.attachments ?? [],
        selection: input.selection, command: input.command,
      };
      const assistant: ChatMessage = { ...base, id: newId("m"), role: "assistant", text: "", status: "streaming", steps: [], attachments: [] };
      const title = detail.messages.length ? detail.title : input.text.slice(0, 48) || detail.title;
      detail.messages.push(user, assistant);
      this.emit({ type: "message", message: user });
      this.emit({ type: "message", message: assistant });
      this.touch(detail, { running: true, title });
      void this.answer(detail, assistant, input);
      return { user, assistant };
    });
  }

  private async answer(detail: SessionDetail, message: ChatMessage, input: SendMessageInput): Promise<void> {
    const ids = { sessionId: detail.id, messageId: message.id };
    const docId = input.docId ?? detail.activeDocId;
    const about = this.held.docs.find((one) => one.id === docId) ?? null;
    // Beside Word, a letter to write is another document.
    const doc = about?.origin === "word" && /^(write|rédigez) /i.test(input.text) ? null : about;
    const scene = play(this.locale, doc, input.text);
    for (const planned of scene.steps) {
      if (this.stopped.has(message.id)) return;
      const step: RunStep = { id: newId("st"), ...planned, status: "running", startedAt: new Date().toISOString() };
      message.steps.push(step);
      this.emit({ type: "step", ...ids, step });
      await this.wait(700);
      if (this.stopped.has(message.id)) return;
      Object.assign(step, { status: "done", endedAt: new Date().toISOString() });
      this.emit({ type: "step", ...ids, step });
    }
    for (const text of scene.words.match(/\S+\s*/g) ?? []) {
      this.emit({ type: "delta", ...ids, offset: message.text.length, text });
      message.text += text;
      await this.wait(35);
      if (this.stopped.has(message.id)) return;
    }
    message.docId = (doc ?? this.draftFrom(detail, input.text)).id;
    if (scene.changes.length) {
      const changeSet: ChangeSet = {
        id: newId("cs"), docId: message.docId, sessionId: detail.id, messageId: message.id, baseRevision: doc?.revision ?? 1,
        summary: scene.summary, changes: scene.changes, createdAt: new Date().toISOString(),
      };
      this.held.changeSets.push(changeSet);
      detail.changeSets.push(changeSet);
      message.changeSetId = changeSet.id;
      this.emit({ type: "changes", sessionId: detail.id, changeSet });
    }
    message.status = "done";
    this.emit({ type: "message", message });
    this.touch(detail, { running: false });
  }

  private draftFrom(detail: SessionDetail, request: string): CanvasDoc {
    const { t } = this.held.ctx;
    const blocks = [
      t("Hello,", "Bonjour,"),
      t("Here is the essential in a few lines. Replace this paragraph with the dates and places that matter.", "Voici l’essentiel en quelques lignes. Remplacez ce paragraphe par les dates et les lieux importants."),
      t("Kind regards,\nNadia Tremblay-Roy", "Cordialement,\nNadia Tremblay-Roy"),
    ].map((words) => p(newId("b"), words, "cocoon"));
    const heading = { id: newId("b"), type: "heading" as const, level: 1 as const, author: "cocoon" as const, runs: [{ text: request.slice(0, 60) }] };
    return this.newDoc(detail, t("First version", "Première version"), { kind: "text", blocks: [heading, ...blocks] });
  }

  private place(messageId: string): { detail: SessionDetail; message: ChatMessage } {
    for (const detail of this.held.details) {
      const message = detail.messages.find((one) => one.id === messageId);
      if (message) return { detail, message };
    }
    return refuse("not_found", both("This message is not here any more.", "Ce message n’est plus ici."));
  }
  stop(messageId: string): Promise<ChatMessage> {
    return this.reply(() => {
      const { detail, message } = this.place(messageId);
      if (message.status !== "streaming") return message;
      this.stopped.add(messageId);
      message.status = "stopped";
      for (const step of message.steps) if (step.status === "running") step.status = "done";
      this.emit({ type: "message", message });
      this.touch(detail, { running: false });
      return message;
    }, 0);
  }
  async retry(messageId: string): Promise<Pair> {
    const { detail, message } = this.place(messageId);
    const asked = detail.messages.slice(0, detail.messages.indexOf(message)).reverse().find((one) => one.role === "user");
    if (!asked) return refuse("bad_request", both("There is nothing to try again.", "Il n’y a rien à recommencer."));
    return this.send(detail.id, { text: asked.text, attachments: asked.attachments, selection: asked.selection, command: asked.command });
  }

  decide(approvalId: string, approved: boolean, _reason?: string): Promise<Approval> {
    return this.reply(() => {
      const approval = this.held.details.flatMap((one) => one.approvals).find((one) => one.id === approvalId)
        ?? refuse("not_found", both("This request is not here any more.", "Cette demande n’est plus ici."));
      if (approval.status !== "pending") return approval;
      approval.status = approved ? "approved" : "denied";
      this.emit({ type: "approval", approval });
      const { message } = this.place(approval.messageId);
      for (const step of message.steps) if (step.status === "waiting") Object.assign(step, { status: "done", endedAt: new Date().toISOString() });
      this.emit({ type: "message", message });
      if (approved) void this.carryOut(approval);
      return approval;
    });
  }
  private async carryOut(approval: Approval): Promise<void> {
    await this.wait(900);
    const { targetDescription: to } = approval;
    Object.assign(approval, { status: "done", resultText: this.held.ctx.t(`Sent to ${to}`, `Envoyé à ${to}`) });
    this.emit({ type: "approval", approval });
  }
}
