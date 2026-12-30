import { MOST_ATTACHMENTS, type Attachment, type Device, type SendMessageInput, type Selection } from "@cocoon/shared";
import { GatewayError } from "../ports.js";
import { BAD } from "./words.js";

const MAX_TEXT = 20_000;
const MAX_SELECTION = 40_000;
const SHORTCUTS = ["email", "word", "excel", "powerpoint", "documents"];
const CONNECTORS = ["google_workspace", "microsoft_365", "browser"];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max = 4096): v is string => typeof v === "string" && v.length > 0 && v.length <= max && !v.includes("\0");
const maybe = (v: unknown, max?: number): boolean => v === undefined || v === "" || str(v, max);
const bad = (words = BAD.shape): GatewayError => new GatewayError("bad_request", words);

function isAttachment(a: unknown): a is Attachment {
  if (!isObject(a) || !str(a.name, 500)) return false;
  switch (a.kind) {
    case "file":
    case "folder":
      return str(a.path);
    case "upload":
      return str(a.uploadId, 200);
    case "doc":
      return str(a.docId, 200);
    case "connector":
      return CONNECTORS.includes(a.connectorId as string) && maybe(a.itemId) && maybe(a.query, 1000);
    default:
      return false;
  }
}

function isSelection(s: unknown): s is Selection {
  if (!isObject(s) || !str(s.docId, 200) || typeof s.text !== "string" || !maybe(s.slideId, 200)) return false;
  if (s.blockIds !== undefined && !(Array.isArray(s.blockIds) && s.blockIds.length <= 5000 && s.blockIds.every((id) => str(id, 200)))) return false;
  return s.range === undefined || (isObject(s.range) && str(s.range.sheetId, 200) && str(s.range.a1, 40));
}

/** Everything in a request comes from a screen: only known fields of the right shape go on. */
export function checkInput(raw: unknown, device: Device): SendMessageInput {
  if (!isObject(raw) || typeof raw.text !== "string") throw bad();
  const { text, attachments = [], selection, shortcut, command, docId, recordingId, changes } = raw;
  if (changes !== undefined) {
    // The request is already written: nothing comes with it.
    if (!str(changes, 200) || text.trim()) throw bad();
    return { text: "", changes };
  }
  if (text.length > MAX_TEXT) throw new GatewayError("too_large", BAD.long);
  if (!text.trim() && command === undefined) throw bad(BAD.empty);
  if (!Array.isArray(attachments) || !attachments.every(isAttachment)) throw bad();
  if (attachments.length > MOST_ATTACHMENTS) throw bad(BAD.attachments);
  if (selection !== undefined && selection !== null && !isSelection(selection)) throw bad();
  if (shortcut !== undefined && shortcut !== null && !SHORTCUTS.includes(shortcut as string)) throw bad();
  if (command !== undefined && command !== null && !(isObject(command) && str(command.pluginId, 200) && str(command.commandId, 200))) throw bad();
  if (docId !== undefined && docId !== null && !str(docId, 200)) throw bad();
  if (recordingId !== undefined && !str(recordingId, 200)) throw bad();
  // A meeting is heard and read on this computer only.
  if (recordingId && !["desktop", "browser"].includes(device.kind)) throw new GatewayError("not_allowed", BAD.computer);
  // A phone is paired with one conversation: it does not reach the files and accounts around it.
  if (device.kind === "phone" && attachments.some((a) => a.kind !== "upload" && !(a.kind === "doc" && a.docId === device.scope.docId))) {
    throw new GatewayError("not_allowed", BAD.phone);
  }
  if (device.kind === "phone" && command) throw new GatewayError("not_allowed", BAD.computer);
  return {
    text,
    // A command of a plugin puts words of its own there.
    ...(raw.typed === true && !command ? { typed: true } : {}),
    attachments,
    ...(selection ? { selection: { ...(selection as Selection), text: (selection as Selection).text.slice(0, MAX_SELECTION) } } : {}),
    ...(shortcut ? { shortcut: shortcut as NonNullable<SendMessageInput["shortcut"]> } : {}),
    ...(command ? { command: { pluginId: (command as { pluginId: string }).pluginId, commandId: (command as { commandId: string }).commandId } } : {}),
    ...(docId ? { docId: docId as string } : {}),
    ...(recordingId ? { recordingId } : {}),
  };
}
