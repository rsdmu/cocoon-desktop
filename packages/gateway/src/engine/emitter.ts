import type { Bilingual, ChatMessage, RunStep } from "@cocoon/shared";
import { newId } from "@cocoon/shared";
import type { Bus, SessionsPort } from "../ports.js";

const BATCH_MS = 30;
const SNAPSHOT_MS = 1500;

/**
 * One answer being written. It owns the message: once closed (stopped or finished) nothing
 * that arrives late can change it.
 */
export class Live {
  closed = false;
  private sent: number;
  private timer: NodeJS.Timeout | null = null;
  private savedAt = Date.now();

  constructor(
    readonly message: ChatMessage,
    private readonly bus: Bus,
    private readonly sessions: SessionsPort,
  ) {
    this.sent = message.text.length;
  }

  say(text: string): void {
    if (this.closed || !text) return;
    const words = this.message.text ? text : text.replace(/^\s+/, "");
    if (!words) return;
    this.message.text += words;
    this.timer ??= setTimeout(() => this.flush(), BATCH_MS);
  }

  /** What comes next starts a paragraph. */
  gap(): void {
    const { text } = this.message;
    if (text && !text.endsWith("\n\n")) this.say(text.endsWith("\n") ? "\n" : "\n\n");
  }

  /** A sentence of the engine itself, apart from the words of the model. */
  note(sentence: string): void {
    if (this.closed || !sentence) return;
    this.gap();
    this.say(sentence);
  }

  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const { id, sessionId, text } = this.message;
    if (text.length > this.sent) {
      this.bus.emit({ type: "delta", sessionId, messageId: id, offset: this.sent, text: text.slice(this.sent) });
      this.sent = text.length;
    }
    // A screen that joins in the middle reads the message again: it finds the words so far.
    if (!this.closed && Date.now() - this.savedAt > SNAPSHOT_MS) this.save();
  }

  /**
   * This answer is about that document. Kept at once: a phone paired with it is given what the kept message says is
   * about it, and would miss the words, the steps and the approval that come before the next save.
   */
  about(docId: string): void {
    this.message.docId = docId;
    this.flush();
    this.save();
  }

  save(): void {
    if (this.closed) return;
    this.savedAt = Date.now();
    this.sent = Math.max(this.sent, this.message.text.length);
    this.sessions.putMessage(this.message);
  }

  step(kind: RunStep["kind"], label: Bilingual, detail?: string): RunStep {
    const step: RunStep = { id: newId("st"), kind, label, status: "running", startedAt: new Date().toISOString(), ...(detail ? { detail } : {}) };
    if (!this.closed) {
      this.message.steps.push(step);
      this.emitStep(step);
    }
    return step;
  }

  mark(step: RunStep, status: RunStep["status"], detail?: string): void {
    if (this.closed || step.status === status) return;
    step.status = status;
    if (detail) step.detail = detail;
    if (status === "done" || status === "failed") step.endedAt = new Date().toISOString();
    this.emitStep(step);
  }

  progress(step: RunStep, detail: string): void {
    if (this.closed) return;
    step.detail = detail;
    this.emitStep(step);
  }

  /** Ends the message once. Steps that still ran end with it. */
  close(status: "done" | "stopped" | "failed", stopWord?: string): void {
    if (this.closed) return;
    this.flush();
    for (const step of this.message.steps) {
      if (step.status === "running" || step.status === "waiting") this.mark(step, status === "done" ? "done" : "failed", stopWord);
    }
    this.message.text = this.message.text.trimEnd();
    this.message.status = status;
    this.closed = true;
    this.sessions.putMessage(this.message);
  }

  private emitStep(step: RunStep): void {
    this.flush();
    this.bus.emit({ type: "step", sessionId: this.message.sessionId, messageId: this.message.id, step: { ...step } });
  }
}
