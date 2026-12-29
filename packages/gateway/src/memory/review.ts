import type { LocalModel } from "@cocoon/harness";
import { newId, type ChatMessage, type MemoryReview, type SessionDetail } from "@cocoon/shared";
import { GatewayError, type MemoryPort, type SessionsPort, type SettingsPort } from "../ports.js";
import { saysAgain } from "./choice.js";
import { clausesOf, lineOf, playsIn, type Clause } from "./clauses.js";
import { hasTimeFor, MOST_BESIDE, pointed } from "./daily.js";
import { forgetting, goneFrom, shared, wasDeleted, type Line, type Review, type Stored } from "./record.js";

/**
 * Once a day, what the person typed since the last time is read again. Code chooses the sentences that may be read,
 * the model points at those that last, and code keeps them as they were typed, joins what was said twice, and lets the
 * newest of two that disagree serve, once it was shown to the person. Nothing is deleted.
 */
const A_DAY = 5;
const BY_ITSELF = 300;
const MOST_REVIEWS = 60;
/** What the model reads at a time, and how many times in one day: the rest waits for the day after. */
const SENTENCES = 24;
const LETTERS = 6000;
const MOST_PARTS = 4;
/** On a slow computer, fewer parts. */
const NO_NEW_PART_AFTER_MS = 3 * 60_000;

type Conversation = Pick<SessionDetail, "id" | "title" | "messages">;
interface Typed { message: ChatMessage; session: NonNullable<Line["session"]>; clauses: Clause[] }
/** What the model pointed at: a sentence, and the line that it replaces or ends. */
interface Found { typed: Typed; clause: Clause; act: "keep" | "change" | "end"; line?: Line }

/** What was typed since, the oldest first. Only messages with the mark: all typed, while the memory was open. */
const typedSince = (sessions: readonly Conversation[], read: Stored["read"]): Typed[] =>
  sessions
    .flatMap(({ id, title, messages }) => {
      // « Play the part of a customer »: what is said after it, in the same conversation, is said of somebody made up.
      const play = messages.findIndex((one) => one.role === "user" && playsIn(one.text));
      return messages.slice(messages.findIndex((one) => one.id === read[id]) + 1).filter((one) => one.role === "user" && one.typed)
        .map((message) => ({ message, session: { id, title }, clauses: play >= 0 && messages.indexOf(message) >= play ? [] : clausesOf(message.text) }));
    })
    .sort((a, b) => a.message.createdAt.localeCompare(b.message.createdAt));

/** Some messages at a time. One that holds nothing to read is not shown. */
function partsOf(typed: readonly Typed[]): Typed[][] {
  const parts: Typed[][] = [];
  let [sentences, letters] = [Infinity, Infinity];
  for (const one of typed.filter(({ clauses }) => clauses.length)) {
    if (sentences + one.clauses.length > SENTENCES || letters + one.message.text.length > LETTERS) {
      parts.push([]);
      [sentences, letters] = [0, 0];
    }
    parts.at(-1)!.push(one);
    sentences += one.clauses.length;
    letters += one.message.text.length;
  }
  return parts;
}

const serves = (line: Line): boolean => !line.replacedAt;
/** The lines that speak of what a part speaks of, the closest first. */
const beside = (part: readonly Typed[], lines: readonly Line[]): Line[] =>
  lines.filter(serves)
    .map((line) => ({ line, near: Math.max(...part.flatMap(({ clauses }) => clauses.map(({ text }) => shared(line.text, text)))) }))
    .filter(({ near }) => near > 0).sort((a, b) => b.near - a.near).slice(0, MOST_BESIDE).map(({ line }) => line);

/** One review at work on a copy of the lines. */
class Reading {
  readonly id = newId("rv");
  readonly added: string[] = [];
  readonly before = new Map<string, Line>();
  replaced = 0;
  merged = 0;
  lines: Line[];

  constructor(stored: Stored, private readonly gone: ReadonlyArray<{ text: string }>, private readonly at: string) {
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

  take({ act, clause, typed: { session }, line: named }: Found): void {
    const active = this.lines.filter(serves);
    // It may have changed, or gone, while the model read. What the person asked for or corrected is theirs alone.
    const target = named && active.find((one) => one.id === named.id && one.text === named.text);
    if (act === "end") {
      // « My landlord Paul Roy does not answer my messages » says more than the line: it ends nothing.
      if (clause.ends && target?.byItself && Math.min(shared(target.text, clause.text), shared(clause.text, target.text)) > 0.6) this.end(target, this.id);
      return;
    }
    if (clause.ends) return;
    const text = lineOf(clause.text);
    const same = active.find((one) => saysAgain(text, one.text) === "same");
    if (same) {
      this.merged += 1;
      if (same.byItself) this.set(same, { ...same, text, createdAt: this.at, session });
      return;
    }
    const others = active.filter((one) => saysAgain(text, one.text) === "other" || (act === "change" && one === target));
    if (others.some((one) => !one.byItself) || wasDeleted(text, this.gone)) return;
    if (active.filter(({ byItself }) => byItself).length - others.length >= BY_ITSELF) return;
    const id = newId("mem");
    for (const one of others) this.end(one, id);
    this.lines = [...this.lines, { id, text, createdAt: this.at, byItself: true, isNew: true, session }];
    this.added.push(id);
  }
}

const dayOf = (now: Date): string => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

/** The record after the review of this day. The lines and what was read are written together, or not at all. */
function reviewed(stored: Stored, sessions: Reviewing["sessions"], typed: readonly Typed[], found: readonly Found[], now: Date): Stored {
  const there = sessions.remembered();
  const gone = goneFrom(stored.gone, sessions);
  const reading = new Reading(stored, gone, now.toISOString());
  const read = Object.fromEntries(Object.entries(stored.read).filter(([id]) => there.some((one) => one.id === id)));
  for (const { message, session } of typed) {
    // A message is read whole; those after it wait for the day after.
    if (reading.added.length >= A_DAY) break;
    // Its conversation was deleted, or left the memory, while the model read.
    if (!there.some(({ id, messages }) => id === session.id && messages.some((one) => one.id === message.id))) continue;
    for (const one of found) if (one.typed.message.id === message.id) reading.take(one);
    read[session.id] = message.id;
  }
  const { id, added, replaced, merged, lines } = reading;
  const review: Review = { id, at: now.toISOString(), added, before: [...reading.before.values()], replaced, merged };
  return { ...stored, lines, read, gone: gone.map(({ mark }) => mark), day: dayOf(now), reviews: added.length || review.before.length ? [...stored.reviews, review].slice(-MOST_REVIEWS) : stored.reviews };
}

/** Takes back what the last review did, and leaves what the person did since. */
function withoutLast(stored: Stored, review: Review): { lines: Line[]; went: Line[] } {
  const ours = new Set([review.id, ...review.added]);
  const went = stored.lines.filter((line) => line.byItself && review.added.includes(line.id));
  const stay = stored.lines.filter((line) => !went.includes(line));
  const lines = stay.map((line) => {
    const was = review.before.find((one) => one.id === line.id);
    if (!was || !line.byItself || !(line.replacedBy ? ours.has(line.replacedBy) : line.createdAt === review.at)) return line;
    // What took its place was replaced in its turn, or the person said otherwise since: that holds.
    const next = stored.lines.find((one) => one.id === line.replacedBy)?.replacedBy;
    const newer = stay.find((one) => one.id === next) ?? stay.find((one) => serves(one) && one !== line && saysAgain(one.text, was.text) !== null);
    return newer && !was.replacedAt ? { ...was, replacedAt: newer.createdAt, replacedBy: newer.id } : was;
  });
  return { lines, went };
}

/** The last message of each conversation: all of it counts as read. */
export const readUpTo = (sessions: readonly Conversation[]): Stored["read"] => Object.fromEntries(sessions.flatMap(({ id, messages }) => (messages.length ? [[id, messages.at(-1)!.id]] : [])));

interface Reviewing {
  now(): Stored;
  save(next: Stored): void;
  sessions: Pick<SessionsPort, "remembered" | "get" | "getMessage">;
  settings: SettingsPort;
}

/** The review of the day, and the way back. */
export function reviewing({ now, save, sessions, settings }: Reviewing): Pick<MemoryPort, "seen" | "isReviewDue" | "review" | "lastReview" | "undoReview"> {
  const isOn = (): boolean => settings.get().useMemory && settings.get().memoryDaily;
  const lastReview = (): MemoryReview | null => {
    const { reviews, lines } = now();
    const last = reviews.at(-1);
    return last ? { id: last.id, at: last.at, added: last.added.length, replaced: last.replaced, merged: last.merged, full: lines.filter((line) => line.byItself && serves(line)).length >= BY_ITSELF } : null;
  };

  /** Each part, beside the lines that it speaks of. `read`: how many there was time for. */
  async function findIn(parts: readonly Typed[][], model: LocalModel, signal: AbortSignal): Promise<{ found: Found[]; read: number }> {
    const found: Found[] = [];
    const until = performance.now() + NO_NEW_PART_AFTER_MS;
    for (const [i, part] of parts.entries()) {
      if (i === MOST_PARTS || performance.now() > until) return { found, read: i };
      const lines = beside(part, now().lines);
      const all = part.flatMap((typed) => typed.clauses.map((clause) => ({ typed, clause })));
      const asked = { messages: part.map(({ message, clauses }) => ({ text: message.text, clauses })), lines: lines.map(({ text }) => text), locale: settings.get().locale, signal };
      if (!hasTimeFor(model, asked)) return { found, read: i };
      const picks = await pointed(model, asked);
      signal.throwIfAborted();
      for (const { act, clause, line } of picks ?? []) found.push({ ...all[clause]!, act, ...(line === undefined ? {} : { line: lines[line]! }) });
    }
    return { found, read: parts.length };
  }

  return {
    lastReview,
    seen(ids) {
      const isShown = (line: Line): boolean => line.isNew === true && ids.includes(line.id);
      const { lines } = now();
      if (lines.some(isShown)) save({ ...now(), lines: lines.map((line) => (isShown(line) ? { ...line, isNew: undefined } : line)) });
    },
    isReviewDue: (days, at = new Date()) =>
      isOn() && now().day <= dayOf(new Date(at.getFullYear(), at.getMonth(), at.getDate() - days)) && typedSince(sessions.remembered(), now().read).length > 0,
    async review({ model, signal, at = new Date() }) {
      if (!isOn() || now().day === dayOf(at)) return null;
      const typed = typedSince(sessions.remembered(), now().read);
      const parts = partsOf(typed);
      const { found, read } = await findIn(parts, model, signal);
      const rest = parts[read]?.[0];
      // It may have been switched off meanwhile. And a computer that is too slow keeps what it could not read for a better day.
      if (!isOn() || (parts.length && !read)) return null;
      const before = lastReview()?.id;
      save(reviewed(now(), sessions, rest ? typed.slice(0, typed.indexOf(rest)) : typed, found, at));
      const last = lastReview();
      return last && last.id !== before ? last : null;
    },
    undoReview(id) {
      const review = now().reviews.at(-1);
      if (review?.id !== id) throw new GatewayError("not_found", { en: "This review can no longer be undone.", fr: "Cette mise à jour ne peut plus être annulée." });
      const { lines, went } = withoutLast(now(), review);
      save({ ...now(), lines, gone: forgetting(now(), went, sessions), reviews: now().reviews.slice(0, -1) });
    },
  };
}
