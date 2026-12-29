import { useSyncExternalStore } from "react";
import type { Attachment, Bilingual } from "@cocoon/shared";

/** One thing beside the words. A file being uploaded has no `attachment` until the gateway has it. */
export interface DraftItem {
  key: string;
  name: string;
  attachment?: Attachment;
  /** 0 to 1 while it is uploaded. */
  part?: number;
  error?: Bilingual;
  /** Kept in memory only, to try again. */
  file?: File;
  /** An image of the clipboard, counted to name the next one. */
  pasted?: boolean;
}

export interface Draft {
  text: string;
  /** All of the words came from the hand or the voice of the person, since the field was empty. */
  typed?: boolean;
  items: DraftItem[];
  command: { pluginId: string; commandId: string } | null;
  /** The conversation made for a first message that was then refused: the next try uses it. */
  madeSession: string | null;
  /** On home: the conversation that begins there reads no memory and keeps none. */
  noMemory?: boolean;
}

const EMPTY: Draft = { text: "", items: [], command: null, madeSession: null, noMemory: undefined };
const PREFIX = "cocoon.draft.";
const drafts = new Map<string, Draft>();
const listeners = new Set<() => void>();

export const draftKey = (sessionId: string | null): string => sessionId ?? "new";

function read(key: string): Draft {
  const known = drafts.get(key);
  if (known) return known;
  let draft = EMPTY;
  try {
    const kept = JSON.parse(sessionStorage.getItem(PREFIX + key) ?? "null") as Partial<Draft> | null;
    if (kept && typeof kept.text === "string") {
      draft = {
        text: kept.text,
        typed: kept.typed === true,
        items: Array.isArray(kept.items) ? kept.items : [],
        command: kept.command ?? null,
        madeSession: kept.madeSession ?? null,
        noMemory: kept.noMemory,
      };
    }
  } catch {
    // A browser that refuses storage keeps the draft in memory only.
  }
  drafts.set(key, draft);
  return draft;
}

function keep(key: string, draft: Draft): void {
  try {
    const items = draft.items.filter((item) => item.attachment).map(({ key: id, name, attachment, pasted }) => ({ key: id, name, attachment, pasted }));
    if (!draft.text && !items.length && !draft.command && !draft.madeSession && !draft.noMemory) sessionStorage.removeItem(PREFIX + key);
    else sessionStorage.setItem(PREFIX + key, JSON.stringify({ ...draft, items }));
  } catch {
    // Full or refused: the memory still has it.
  }
}

/** `byHand`: these words were typed or spoken. Other words, one of them in the whole text, take the mark away until the field is empty. */
export function changeDraft(key: string, change: (draft: Draft) => Partial<Draft>, byHand = false): void {
  const before = read(key);
  const changed = change(before);
  const isNew = changed.text !== undefined && changed.text !== before.text;
  const after = { ...before, typed: isNew ? byHand && (before.typed || !before.text) : before.typed, ...changed };
  drafts.set(key, after);
  keep(key, after);
  for (const listener of listeners) listener();
}

/** An item goes with its words from home to a conversation: it is found wherever it is, or it was taken away. */
export function holderOf(itemKey: string): string | null {
  for (const [key, draft] of drafts) if (draft.items.some((item) => item.key === itemKey)) return key;
  return null;
}

export const clearDraft = (key: string): void => changeDraft(key, () => EMPTY);
export const readDraft = read;

/** The field where the person goes on writing: the one they wrote in is gone, or was never there. */
let goingOn: string | null = null;
export const goOnIn = (sessionId: string | null): void => void (goingOn = draftKey(sessionId));
/** Once: the same field, opened again later, takes nothing. */
export function goesOnIn(key: string): boolean {
  const here = goingOn === key;
  if (here) goingOn = null;
  return here;
}

/** What was already written on home is about what one opens: it goes along. */
export function takeWords(sessionId: string): void {
  const home = draftKey(null);
  const { text, typed, items, command, noMemory } = read(home);
  if (text || items.length || command) changeDraft(sessionId, () => ({ text, typed, items, command }));
  else if (!noMemory) return;
  clearDraft(home);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useDraft(key: string): Draft {
  return useSyncExternalStore(subscribe, () => read(key));
}

/** Two mentions of the same thing are one. */
export function sameAttachment(a: Attachment, b: Attachment): boolean {
  if (a.kind === "file" || a.kind === "folder") return b.kind === a.kind && b.path === a.path;
  if (a.kind === "doc") return b.kind === "doc" && b.docId === a.docId;
  if (a.kind === "upload") return b.kind === "upload" && b.uploadId === a.uploadId;
  return b.kind === "connector" && b.connectorId === a.connectorId && b.itemId === a.itemId && b.query === a.query;
}
