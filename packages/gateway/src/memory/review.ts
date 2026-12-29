import { createEvidence } from "@cocoon/harness";
import { newId, type ChatMessage, type MemoryReview, type SessionDetail } from "@cocoon/shared";
import { asksIn } from "./apart.js";
import { saysAgain } from "./choice.js";
import { factIn, lineOf, mayStayByItself, takesBack, type Fact } from "./facts.js";
import { fold, keywords } from "../engine/language.js";
import { GatewayError, type MemoryPort, type SessionsPort } from "../ports.js";
import { forgetting, newReviewId, wasDeleted, type Line, type Review, type Stored } from "./record.js";

/**
 * Once a day, what the person typed since the last time is read again, by code. It keeps their own sentence or nothing,
 * joins what was said twice, and lets the newest of two that disagree serve. No model, and nothing is deleted.
 */
const A_DAY = 5;
const BY_ITSELF = 300;
const MOST_REVIEWS = 60;
const LONGEST_MESSAGE = 1500;
const MOST_LINES = 6;

/** What is made up, or said for somebody else. */
const NOT_THEIRS = /\b(?:story|stories|poem|novel|characters?|role-?play|pretend|imagine|dialogue|fiction|jokes?|songs?|lyrics|scene|example|on behalf of|as if|histoires?|poemes?|romans?|personnages?|fais semblant|jeu de role|blagues?|chansons?|scenes?|exemples?|au nom de|de la part de|comme si)\b/;

const evidence = createEvidence();
/** The sentences that tell something, up to a colon or a quotation: what stands after is of a text. */
function sentencesOf(text: string): string[] {
  if (text.length > LONGEST_MESSAGE || text.split("\n").length > MOST_LINES || NOT_THEIRS.test(fold(text))) return [];
  const own = text.split(/(?<!\d):|:(?!\d)|[«“"]/)[0]!;
  // The sentence that a colon or a quotation cuts is not whole.
  const cut = own.length < text.length;
  const all = own.split("\n").flatMap((line) => evidence.sentences(line));
  return (cut ? all.slice(0, -1) : all).filter((one) => !asksIn(one));
}

type Conversation = Pick<SessionDetail, "id" | "title" | "messages">;
interface Typed { message: ChatMessage; session: { id: string; title: string } }

/** What was typed since, the oldest first. Only messages with the mark: all typed, while the memory was open. */
function typedSince(sessions: readonly Conversation[], read: Stored["read"]): Typed[] {
  return sessions
    .flatMap(({ id, title, messages }) => messages.slice(messages.findIndex((one) => one.id === read[id]) + 1).filter((one) => one.role === "user" && one.typed).map((message) => ({ message, session: { id, title } })))
    .sort((a, b) => a.message.createdAt.localeCompare(b.message.createdAt));
}

const isSame = (a: Fact, b: Fact): boolean => a.about === b.about && a.says.length === b.says.length && a.says.every((one) => b.says.includes(one));
/** Another day and another hour: a second time of the same thing, and not a change. */
const isAnother = (a: Fact, b: Fact): boolean => a.several || (a.about.startsWith("time:") && !a.says.some((one) => b.says.includes(one)) && a.says.length > 1 && b.says.length > 1);

/** One review at work on a copy of the lines. */
class Reading {
  readonly id = newReviewId();
  readonly added: string[] = [];
  readonly before = new Map<string, Line>();
  replaced = 0;
  merged = 0;
  lines: Line[];

  constructor(private readonly stored: Stored, private readonly at: string) {
    this.lines = [...stored.lines];
  }

  private set(line: Line, next: Line): void {
    if (!this.added.includes(line.id) && !this.before.has(line.id)) this.before.set(line.id, line);
    this.lines = this.lines.map((one) => (one === line ? next : one));
  }
  private end(line: Line, by: string): void {
    this.set(line, { ...line, replacedAt: this.at, replacedBy: by });
    this.replaced += 1;
  }

  /** « Choir is not on Wednesdays any more »: the line that it takes back no longer serves. */
  takeBack(sentence: string): void {
    const fact = factIn(lineOf(sentence));
    for (const line of this.lines) {
      if (!line.byItself || line.replacedAt) continue;
      const own = factIn(line.text);
      if ((fact?.ends && own && isSame(fact, own)) || takesBack(sentence, line.text, keywords)) this.end(line, this.id);
    }
  }

  take(text: string, session: Line["session"]): void {
    const fact = factIn(text);
    if (!fact || fact.ends) return;
    const active = this.lines.filter((line) => !line.replacedAt).map((line) => ({ line, own: factIn(line.text) }));
    const same = active.find(({ line, own }) => saysAgain(text, line.text) === "same" || (own && isSame(fact, own)));
    if (same) {
      this.merged += 1;
      if (same.line.byItself) this.set(same.line, { ...same.line, text, createdAt: this.at, ...(session ? { session } : {}) });
      return;
    }
    const others = active.filter(({ line, own }) => (own ? own.about === fact.about && !isAnother(fact, own) : saysAgain(text, line.text) === "other"));
    // What the person asked for, or corrected, is theirs alone.
    if (others.some(({ line }) => !line.byItself) || wasDeleted(this.stored, text)) return;
    if (active.filter(({ line }) => line.byItself).length - others.length >= BY_ITSELF) return;
    const id = newId("mem");
    for (const { line } of others) this.end(line, id);
    this.lines = [...this.lines, { id, text, createdAt: this.at, byItself: true, ...(session ? { session } : {}) }];
    this.added.push(id);
  }
}

const dayOf = (now: Date): string => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

/** The record after the review of this day. The lines and what was read are written together, or not at all. */
function reviewed(stored: Stored, sessions: readonly Conversation[], now: Date): Stored {
  const reading = new Reading(stored, now.toISOString());
  const read = Object.fromEntries(Object.entries(stored.read).filter(([id]) => sessions.some((one) => one.id === id)));
  for (const { message, session } of typedSince(sessions, stored.read)) {
    if (reading.added.length >= A_DAY) break;
    for (const sentence of sentencesOf(message.text)) {
      reading.takeBack(sentence);
      const line = lineOf(sentence);
      if (reading.added.length < A_DAY && mayStayByItself(line)) reading.take(line, session);
    }
    read[session.id] = message.id;
  }
  const { id, added, replaced, merged, lines } = reading;
  const review: Review = { id, at: now.toISOString(), added, before: [...reading.before.values()], replaced, merged };
  return { ...stored, lines, read, day: dayOf(now), reviews: added.length || review.before.length ? [...stored.reviews, review].slice(-MOST_REVIEWS) : stored.reviews };
}

/** Takes back what a review did, and leaves what the person did since. The lines that go do not come back by themselves. */
function withoutReview(stored: Stored, id: string): { lines: Line[]; went: string[] } | null {
  const review = stored.reviews.find((one) => one.id === id);
  if (!review) return null;
  const ours = new Set([id, ...review.added]);
  const isGone = (line: Line): boolean => review.added.includes(line.id) && line.byItself === true;
  const lines = stored.lines.filter((line) => !isGone(line)).map((line) => {
    const was = review.before.find((one) => one.id === line.id);
    const untouched = line.byItself && (line.replacedBy ? ours.has(line.replacedBy) : line.createdAt === review.at);
    return was && untouched ? was : line;
  });
  return { lines, went: stored.lines.filter(isGone).map(({ text }) => text) };
}

/** The last message of each conversation: all of it counts as read. */
export const readUpTo = (sessions: readonly Conversation[]): Stored["read"] => Object.fromEntries(sessions.flatMap(({ id, messages }) => (messages.length ? [[id, messages.at(-1)!.id]] : [])));

interface Reviewing {
  now(): Stored;
  save(next: Stored): void;
  sessions: Pick<SessionsPort, "remembered">;
  isOn(): boolean;
}

/** The review of the day, and the way back. */
export function reviewing({ now, save, sessions, isOn }: Reviewing): Pick<MemoryPort, "review" | "lastReview" | "undoReview"> {
  const lastReview = (): MemoryReview | null => {
    const { reviews, lines } = now();
    const last = reviews.at(-1);
    return last ? { id: last.id, at: last.at, added: last.added.length, replaced: last.replaced, merged: last.merged, full: lines.filter((line) => line.byItself && !line.replacedAt).length >= BY_ITSELF } : null;
  };
  return {
    lastReview,
    review(at = new Date()) {
      if (!isOn() || now().day === dayOf(at)) return null;
      const before = lastReview()?.id;
      save(reviewed(now(), sessions.remembered(), at));
      const last = lastReview();
      return last && last.id !== before ? last : null;
    },
    undoReview(id) {
      const undone = withoutReview(now(), id);
      if (!undone) throw new GatewayError("not_found", { en: "This review can no longer be undone.", fr: "Cette mise à jour ne peut plus être annulée." });
      save({ ...now(), lines: undone.lines, gone: forgetting(now(), undone.went), reviews: now().reviews.filter((one) => one.id !== id) });
    },
  };
}
