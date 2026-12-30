import type { ChatMessage, MemoryLine } from "@cocoon/shared";
import { fold, keywords } from "../engine/language.js";
import type { SessionsPort, Vault } from "../ports.js";
import { saysAgain } from "./choice.js";
import { clausesOf } from "./clauses.js";
import type { Before } from "./writing.js";

/** All that the memory holds, sealed in the vault as one record. */
const RECORD = "app/memory";

export interface Line extends MemoryLine {
  /** The line, or the review, that took the place of this one: « Undo » there gives this one back. */
  replacedBy?: string;
}
/** What one daily review did, to take it back. */
export interface Review {
  id: string;
  at: string;
  added: string[];
  /** The lines that it changed, as they were. */
  before: Line[];
  replaced: number;
  merged: number;
}
export interface Stored {
  version: 1;
  lines: Line[];
  /** What the settings held before. */
  before: Before[];
  /** What was offered once, as a mark that tells nothing of the words. */
  offered: string[];
  /** The day of the last review, here on this computer. */
  day: string;
  /** For each conversation, the last message that was read. */
  read: Record<string, string>;
  reviews: Review[];
  gone: Gone[];
}
/** Where a line that was deleted was said: not one word of it. Once its conversation is deleted, nothing of it is left. */
export interface Gone { message: string; from: number; to: number }

const isText = (value: unknown): value is string => typeof value === "string";
const isLine = (value: unknown): value is Line => typeof value === "object" && value !== null && isText((value as Line).id) && isText((value as Line).text) && isText((value as Line).createdAt);
const isGone = (value: unknown): value is Gone => typeof value === "object" && value !== null && isText((value as Gone).message) && Number.isInteger((value as Gone).from) && Number.isInteger((value as Gone).to);
const listOf = <T>(value: unknown, is: (one: unknown) => one is T): T[] => (Array.isArray(value) ? value.filter(is) : []);
const isRecord = (value: unknown): value is Record<string, string> => typeof value === "object" && value !== null && !Array.isArray(value);

export function readRecord(vault: Vault): Stored {
  const saved = vault.read<Partial<Stored>>(RECORD);
  return {
    version: 1,
    lines: listOf(saved?.lines, isLine),
    before: Array.isArray(saved?.before) ? saved.before : [],
    offered: listOf(saved?.offered, isText),
    day: isText(saved?.day) ? saved.day : "",
    read: isRecord(saved?.read) ? saved.read : {},
    reviews: Array.isArray(saved?.reviews) ? saved.reviews : [],
    gone: listOf(saved?.gone, isGone),
  };
}
export const writeRecord = (vault: Vault, next: Stored): void => vault.write(RECORD, next);

const MOST_GONE = 2000;
/** How much of the words of one stands in the other. */
export function shared(text: string, other: string): number {
  const own = new Set(keywords(text));
  const there = new Set(keywords(other));
  return own.size ? [...own].filter((word) => there.has(word)).length / own.size : 0;
}
/** The same thing, in these words or in others; not the same thing with another hour, day or name. */
const isAgain = (text: string, before: string): boolean => {
  const again = saysAgain(text, before);
  return again === "same" || (again === null && shared(text, before) >= 0.6 && shared(before, text) >= 0.6);
};

type Said = Pick<SessionsPort, "get" | "getMessage">;
const orNull = <T>(read: () => T): T | null => {
  try {
    return read();
  } catch {
    return null;
  }
};

/** Where in its conversation a line was said. Null when it is not there any more. */
function whereSaid({ text, session }: Line, sessions: Said): Gone | null {
  const messages: ChatMessage[] = (session && orNull(() => sessions.get(session.id))?.messages) ?? [];
  const said = messages.filter(({ role }) => role === "user").toReversed();
  for (const { id, text: whole } of said) {
    const [there, line] = [fold(whole), fold(text)];
    const at = there.length === whole.length ? there.indexOf(line) : -1;
    if (at >= 0) return { message: id, from: at, to: at + line.length };
  }
  // It was corrected by hand since: the sentence that it came from.
  for (const { id, text: whole } of said) {
    const from = clausesOf(whole).find((clause) => shared(text, clause.text) >= 0.6);
    if (from) return { message: id, from: from.at, to: from.at + from.text.length };
  }
  return null;
}

/** These lines were deleted or taken back: they never come back by themselves. */
export const forgetting = ({ gone }: Stored, lines: readonly Line[], sessions: Said): Gone[] => [...gone, ...lines.flatMap((line) => whereSaid(line, sessions) ?? [])].slice(-MOST_GONE);

/** The deleted lines whose conversation is still there, with their words read in it. */
export const goneFrom = (gone: readonly Gone[], sessions: Said): Array<{ mark: Gone; text: string }> =>
  gone.flatMap((mark) => {
    const message = orNull(() => sessions.getMessage(mark.message));
    return message ? [{ mark, text: message.text.slice(mark.from, mark.to) }] : [];
  });
export const wasDeleted = (text: string, gone: ReadonlyArray<{ text: string }>): boolean => gone.some((one) => isAgain(text, one.text));
/** The person asks for it again: the mark goes. */
export const askedAgain = ({ gone }: Stored, text: string, sessions: Said): Gone[] => goneFrom(gone, sessions).filter((one) => !isAgain(text, one.text)).map(({ mark }) => mark);
