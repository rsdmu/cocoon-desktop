import type { CanvasDoc, DocOp } from "@cocoon/shared";
import { asClientError, clientWords } from "../say.js";
import { ClientError, type CocoonClient, type Step } from "../types.js";
import { applyToDoc, coalesce } from "./ops.js";
import { rebase } from "./rebase.js";

export interface LineEvents {
  show(doc: CanvasDoc): void;
  /** Ops that someone else's change has pushed out. */
  lost(docId: string, ops: DocOp[], was: CanvasDoc): void;
  /** Refused for good: what waited has been dropped. */
  failed(error: ClientError): void;
  /** Nothing waits any more. */
  empty(line: EditLine): void;
}

/** A change more, or the same change once the disk has taken it. */
const isLater = (doc: CanvasDoc, other: CanvasDoc): boolean =>
  doc.revision > other.revision || (doc.revision === other.revision && Boolean(other.unwritten) && !doc.unwritten);

/** What leaves in one request, and how « undo » takes it back. */
interface Part { ops: DocOp[]; step: Step; done?: (doc: CanvasDoc) => void }

const GATHER_MS = 250;
const FIRST_WAIT_MS = 1000;
const LAST_WAIT_MS = 10_000;
const TRIES = 3;

/**
 * What the person does by hand in one document: shown at once, sent behind. One request is on its
 * way at a time; what is typed meanwhile waits, joined, and goes with the next one. An act that is
 * a step of its own is joined to nothing, before or after; what is said aloud, to the same dictation only.
 * The screen shows the last document of the gateway + what is on its way + what waits.
 */
export class EditLine {
  private sending: Part | null = null;
  /** Sent behind `sending`, without its answer, by a page that was going away. */
  private ahead: Array<{ part: Part; answer: Promise<CanvasDoc | null> }> = [];
  private queue: Part[] = [];
  /** Came while a request was on its way: looked at when it lands. */
  private newer: CanvasDoc | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private wait = 0;
  private running: Promise<void> | null = null;
  private closed = false;
  private readonly waiting: Array<{ done: (doc: CanvasDoc) => void; failed: (error: ClientError) => void }> = [];

  constructor(
    private server: CanvasDoc,
    private readonly client: CocoonClient,
    private readonly on: LineEvents,
  ) {}

  add(ops: DocOp[], step: Step = false): Promise<CanvasDoc> {
    return new Promise((done, failed) => {
      this.waiting.push({ done, failed });
      const last = this.queue.at(-1);
      if (last && step !== true && step === last.step) last.ops = ops.reduce(coalesce, last.ops);
      // A step ends with the document it made, not with the one made by what was typed after it.
      else this.queue.push({ ops: ops.reduce(coalesce, [] as DocOp[]), step, ...(step === true ? { done } : {}) });
      this.show();
      this.plan(this.wait || GATHER_MS);
    });
  }

  /** A document from elsewhere while ops wait here. */
  receive(doc: CanvasDoc): void {
    if (doc.revision <= this.server.revision) return;
    if (this.running) {
      if (!this.newer || isLater(doc, this.newer)) this.newer = doc;
      return;
    }
    this.moveTo(doc, this.queue);
    this.endIfEmpty();
  }

  /** Sends now, without the timer. `leaving`: a page that goes away may hear no answer, so all that waits leaves in one request, even behind another. */
  hurry(leaving = false): Promise<void> {
    if (leaving && this.queue.length > 1) this.queue = [{ ops: this.queue.flatMap((part) => part.ops).reduce(coalesce, [] as DocOp[]), step: false }];
    if (leaving && this.sending && this.queue[0]) this.sendAhead(this.queue[0]);
    clearTimeout(this.timer);
    this.timer = undefined;
    this.running ??= this.send().finally(() => {
      this.running = null;
      if (this.queue.length) this.plan(this.wait);
    });
    return this.running;
  }

  /** Each edit adds one to the revision: this one is written on the one the edits before it will make. */
  private sendAhead(part: Part): void {
    this.queue = this.queue.slice(1);
    const answer = this.client.applyOps(this.server.id, this.server.revision + 1 + this.ahead.length, part.ops, part.step);
    this.ahead.push({ part, answer: answer.catch(() => null) });
  }

  /** The page is still there: the last document those requests made. A refused one waits again, before the rest. */
  private async heardAhead(): Promise<CanvasDoc | null> {
    let doc: CanvasDoc | null = null;
    const refused: Part[] = [];
    // One more may leave while these are awaited.
    for (let at = 0; at < this.ahead.length; at += 1) {
      const { part, answer } = this.ahead[at];
      const made = await answer;
      if (made) doc = made;
      else refused.push(part);
    }
    this.ahead = [];
    this.queue = [...refused, ...this.queue];
    return doc;
  }

  /** Ends when everything has landed; throws when the link is off and something still waits. */
  async drain(): Promise<void> {
    await this.hurry();
    if (this.queue.length) throw new ClientError("offline", clientWords.offline);
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.timer);
  }

  private plan(delay: number): void {
    if (this.timer !== undefined || this.running || this.closed) return;
    this.timer = setTimeout(() => void this.hurry(), delay);
  }

  private show(): void {
    const ops = this.all().flatMap((part) => part.ops);
    this.on.show(ops.length ? { ...applyToDoc(this.server, ops), canUndo: true, canRedo: false } : this.server);
  }

  private async send(): Promise<void> {
    let stale = 0;
    for (let part = this.queue[0]; part && !this.closed; part = this.queue[0]) {
      this.queue = this.queue.slice(1);
      this.sending = part;
      try {
        const doc = await this.client.applyOps(this.server.id, this.server.revision, part.ops, part.step);
        this.land((await this.heardAhead()) ?? doc);
        part.done?.(doc);
        stale = 0;
      } catch (cause) {
        await this.heardAhead();
        const error = asClientError(cause);
        if (error.code === "offline" || error.code === "busy") return this.keep();
        const now = error.code === "stale" ? await this.current(error.doc) : null;
        if (!now) return this.drop(error);
        stale += 1;
        const parts = this.takeAll();
        if (stale >= TRIES) this.on.lost(now.id, parts.flatMap((one) => one.ops), this.server);
        this.moveTo(now, stale >= TRIES ? [] : parts);
      }
    }
    this.endIfEmpty();
  }

  private all(): Part[] {
    return [...(this.sending ? [this.sending] : []), ...this.ahead.map(({ part }) => part), ...this.queue];
  }

  private takeAll(): Part[] {
    const parts = this.all();
    this.sending = null;
    this.queue = [];
    return parts;
  }

  private land(doc: CanvasDoc): void {
    this.sending = null;
    this.wait = 0;
    this.server = doc;
    if (this.newer && isLater(this.newer, doc)) this.moveTo(this.newer, this.queue);
    else this.show();
    this.newer = null;
  }

  private moveTo(doc: CanvasDoc, parts: Part[]): void {
    const was = this.server;
    const { kept, lost } = rebase(was, parts.flatMap((part) => part.ops), doc);
    const stays = new Set(kept);
    this.server = doc;
    this.queue = parts.map((part) => ({ ...part, ops: part.ops.filter((op) => stays.has(op)) })).filter((part) => part.ops.length);
    this.newer = null;
    this.show();
    if (lost.length) this.on.lost(doc.id, lost, was);
  }

  /** Nothing the person wrote is dropped for a lost link: it stays on the screen and goes again later. */
  private keep(): void {
    this.queue = this.takeAll();
    this.wait = Math.min(Math.max(this.wait * 2, FIRST_WAIT_MS), LAST_WAIT_MS);
  }

  private drop(error: ClientError): void {
    this.takeAll();
    if (this.newer && this.newer.revision > this.server.revision) this.server = this.newer;
    this.show();
    this.on.empty(this);
    this.on.failed(error);
    for (const one of this.waiting.splice(0)) one.failed(error);
  }

  private async current(given?: CanvasDoc): Promise<CanvasDoc | null> {
    const read = given ?? (await this.client.doc(this.server.id).catch(() => null));
    return read && this.newer && this.newer.revision > read.revision ? this.newer : read;
  }

  private endIfEmpty(): void {
    if (this.sending || this.queue.length) return;
    this.on.empty(this);
    for (const one of this.waiting.splice(0)) one.done(this.server);
  }
}
