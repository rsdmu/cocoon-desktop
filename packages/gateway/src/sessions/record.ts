import type { Approval, ChangeSet, ChatMessage, ClientKind } from "@cocoon/shared";
import { GatewayError } from "../ports.js";

export const FOLDER = "sessions";
const TITLE_MAX = 60;

/** One conversation, as it is kept in the vault. */
export interface Stored {
  version: 1;
  id: string;
  title: string;
  /** The person gave the title: the first message no longer changes it. */
  named: boolean;
  createdAt: string;
  updatedAt: string;
  origin: ClientKind;
  pinned: boolean;
  /** Begun without memory. */
  memory?: false;
  activeDocId: string | null;
  docIds: string[];
  messages: ChatMessage[];
  changeSets: ChangeSet[];
  approvals: Approval[];
}

export const fold = (words: string): string =>
  words.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, " ").trim();

export const oneLine = (words: string): string => words.replace(/[\s\u0000-\u001f\u007f]+/g, " ").trim();

function firstWords(words: string): string {
  const line = oneLine(words);
  const letters = [...line];
  if (letters.length <= TITLE_MAX) return line;
  const cut = letters.slice(0, TITLE_MAX).join("");
  const space = cut.lastIndexOf(" ");
  return `${(space > TITLE_MAX / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.–—-]+$/u, "")}…`;
}

export const titleFrom = (message: ChatMessage): string => firstWords(message.text || message.attachments[0]?.name || "");

export const missing = (what: "session" | "message"): GatewayError =>
  new GatewayError(
    "not_found",
    what === "session"
      ? { en: "This request no longer exists.", fr: "Cette demande n’existe plus." }
      : { en: "This message no longer exists.", fr: "Ce message n’existe plus." },
  );

export const bad = (en: string, fr: string): GatewayError => new GatewayError("bad_request", { en, fr });

/** Replaces the item with the same id where it stands, or adds it at the end. */
export function put<T extends { id: string }>(items: T[], item: T): T | null {
  const at = items.findIndex((other) => other.id === item.id);
  const before = at < 0 ? null : items[at]!;
  if (at < 0) items.push(item);
  else items[at] = item;
  return before;
}

/** What a crash or a closed computer left open is closed, so nothing seems to run for ever. */
export function settle(data: Stored): boolean {
  let changed = false;
  for (const message of data.messages) {
    // Its request is no longer in memory with the document it was about.
    if (message.mayChange) {
      changed = true;
      delete message.mayChange;
    }
    if (message.status !== "streaming") continue;
    changed = true;
    message.status = "stopped";
    for (const step of message.steps) {
      if (step.status !== "running" && step.status !== "waiting") continue;
      step.status = "failed";
      step.endedAt = data.updatedAt;
    }
  }
  for (const approval of data.approvals) {
    if (approval.status !== "pending") continue;
    changed = true;
    approval.status = "expired";
  }
  return changed;
}

export function isStored(value: unknown, name: string): value is Stored {
  const v = value as Partial<Stored> | null;
  return (
    typeof v === "object" &&
    v !== null &&
    `${FOLDER}/${v.id}` === name &&
    typeof v.title === "string" &&
    typeof v.updatedAt === "string" &&
    [v.docIds, v.messages, v.changeSets, v.approvals].every(Array.isArray)
  );
}

/** True when the screens need the whole message; words and steps have their own events. */
export function worthTelling(before: ChatMessage | null, now: ChatMessage): boolean {
  if (!before || before.status !== now.status || now.status !== "streaming") return true;
  const rest = ({ text: _text, steps: _steps, ...others }: ChatMessage): string => JSON.stringify(others);
  return rest(before) !== rest(now);
}

export const isRunning = (data: Stored): boolean =>
  data.messages.some((message) => message.role === "assistant" && message.status === "streaming");
