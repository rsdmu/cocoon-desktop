import { createHmac, randomBytes } from "node:crypto";
import { newId, type MemoryLine } from "@cocoon/shared";
import { keywords } from "../engine/language.js";
import type { Vault } from "../ports.js";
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
  /** The words of what was deleted, each as a mark that this key alone can make: they tell nothing. */
  key: string;
  gone: string[][];
}

const isText = (value: unknown): value is string => typeof value === "string";
const isLine = (value: unknown): value is Line => typeof value === "object" && value !== null && isText((value as Line).id) && isText((value as Line).text) && isText((value as Line).createdAt);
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
    key: isText(saved?.key) ? saved.key : randomBytes(16).toString("hex"),
    gone: Array.isArray(saved?.gone) ? saved.gone.filter((one) => Array.isArray(one)) : [],
  };
}
export const writeRecord = (vault: Vault, next: Stored): void => vault.write(RECORD, next);

const MOST_GONE = 2000;
const marksOf = (key: string, text: string): string[] => [...new Set(keywords(text))].map((word) => createHmac("sha256", key).update(word).digest("hex").slice(0, 12));
/** These lines were deleted or taken back: they never come back by themselves. */
export const forgetting = ({ key, gone }: Stored, texts: readonly string[]): string[][] => [...gone, ...texts.map((text) => marksOf(key, text)).filter((marks) => marks.length)].slice(-MOST_GONE);
/** Most of its words are those of a line that was deleted. */
export function wasDeleted({ key, gone }: Stored, text: string): boolean {
  const marks = marksOf(key, text);
  return gone.some((one) => marks.filter((mark) => one.includes(mark)).length >= 0.6 * marks.length);
}
/** The person asks for it again: the mark goes. */
export const askedAgain = (stored: Stored, text: string): string[][] => {
  const marks = marksOf(stored.key, text);
  return stored.gone.filter((one) => marks.filter((mark) => one.includes(mark)).length < 0.6 * marks.length);
};
export const newReviewId = (): string => newId("rv");
