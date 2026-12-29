import type { Attachment, ChatMessage, SendMessageInput, Selection } from "@cocoon/shared";
import { flag, id, ids, list, maybe, object, oneOf, text, type Json } from "../body.js";
import { badRequest, notAllowed } from "../errors.js";
import { Reply, admin, noContent, scoped, type Route } from "../router.js";
import { detailFor, messageFor, sessionFor, type Guard } from "../scope.js";

const SHORTCUTS = ["email", "word", "excel", "powerpoint", "documents"] as const;
const CONNECTORS = ["google_workspace", "microsoft_365", "browser"] as const;
const PATH = 4096;
const NAME = 400;

function attachment(value: unknown): Attachment {
  const from = object(value);
  const kind = oneOf(from.kind, ["file", "folder", "upload", "connector", "doc"]);
  const name = text(from, "name", NAME);
  switch (kind) {
    case "file":
    case "folder":
      return { kind, name, path: text(from, "path", PATH) };
    case "upload":
      return { kind, name, uploadId: id(from.uploadId) };
    case "doc":
      return { kind, name, docId: id(from.docId) };
    case "connector": {
      const itemId = maybe(from, "itemId", () => text(from, "itemId", 2048));
      const query = maybe(from, "query", () => text(from, "query", 1000, 0));
      return {
        kind,
        name,
        connectorId: oneOf(from.connectorId, CONNECTORS),
        ...(itemId === undefined ? {} : { itemId }),
        ...(query === undefined ? {} : { query }),
      };
    }
  }
}

function selection(value: unknown): Selection {
  const from = object(value);
  const out: Selection = { docId: id(from.docId), text: text(from, "text", 200_000, 0) };
  if (from.blockIds !== undefined) out.blockIds = ids(from.blockIds, 5000);
  if (from.slideId !== undefined) out.slideId = id(from.slideId);
  if (from.range !== undefined) {
    const range = object(from.range);
    out.range = { sheetId: id(range.sheetId), a1: text(range, "a1", 60) };
  }
  return out;
}

function message(body: Json): SendMessageInput {
  const input: SendMessageInput = { text: text(body, "text", 200_000, 0) };
  if (body.attachments !== undefined) input.attachments = list(body.attachments, 50).map(attachment);
  if (body.selection !== undefined) input.selection = selection(body.selection);
  if (body.shortcut !== undefined) input.shortcut = oneOf(body.shortcut, SHORTCUTS);
  if (body.docId !== undefined) input.docId = id(body.docId);
  if (body.command !== undefined) {
    const command = object(body.command);
    input.command = { pluginId: id(command.pluginId), commandId: id(command.commandId) };
  }
  if (body.recordingId !== undefined) input.recordingId = id(body.recordingId);
  if (body.changes !== undefined) input.changes = id(body.changes);
  if (body.typed !== undefined) input.typed = flag(body, "typed");
  if (!input.text.trim() && !input.attachments?.length && !input.command && !input.changes) throw badRequest();
  return input;
}

/** A phone speaks of its own document and of what it sent; the files, accounts and plugins are the computer's. */
function assertReach(guard: Guard, input: SendMessageInput): void {
  if (input.docId) guard.doc(input.docId);
  if (input.selection) guard.doc(input.selection.docId);
  for (const item of input.attachments ?? []) if (item.kind === "doc") guard.doc(item.docId);
  if (guard.isAdmin()) return;
  if (input.command || input.attachments?.some((item) => item.kind !== "doc" && item.kind !== "upload")) throw notAllowed();
}

function ownMessage(guard: Guard, message: ChatMessage): void {
  if (!guard.seesMessage(message)) throw notAllowed();
}

export const sessionRoutes: Route[] = [
  scoped("GET", "/api/sessions", ({ services, guard, query }) =>
    services.sessions
      // A search would tell a phone which words stand in what it does not see.
      .list((!guard.oneDoc && query.get("q")?.slice(0, 200)) || undefined)
      .filter((session) => guard.sees(session.id))
      .map((session) => sessionFor(guard, session)),
  ),
  admin("POST", "/api/sessions", async ({ services, device, body }) => {
    const from = await body();
    const title = maybe(from, "title", () => text(from, "title", NAME, 0));
    const without = maybe(from, "memory", () => flag(from, "memory")) === false;
    return services.sessions.create({ ...(title ? { title } : {}), ...(without ? { memory: false as const } : {}), origin: device.kind });
  }),
  admin("DELETE", "/api/sessions", ({ services }) => {
    services.sessions.removeAll();
    return noContent;
  }),
  scoped("GET", "/api/sessions/:id", ({ services, guard, param }) => {
    guard.session(param("id"));
    return detailFor(guard, services.sessions.get(param("id")));
  }),
  scoped("PATCH", "/api/sessions/:id", async ({ services, guard, param, body }) => {
    const sessionId = param("id");
    guard.session(sessionId, true);
    const from = await body();
    const values: { title?: string; pinned?: boolean; activeDocId?: string | null } = {};
    if (from.title !== undefined) values.title = text(from, "title", NAME);
    if (from.pinned !== undefined) values.pinned = flag(from, "pinned");
    // A phone may turn to another document of its conversation, not rename or empty the desk.
    if (Object.keys(values).length > 0 || from.activeDocId === null) guard.admin();
    if (from.activeDocId !== undefined) {
      values.activeDocId = from.activeDocId === null ? null : id(from.activeDocId);
      if (values.activeDocId) guard.doc(values.activeDocId);
    }
    return sessionFor(guard, services.sessions.patch(sessionId, values));
  }),
  admin("DELETE", "/api/sessions/:id", ({ services, param }) => {
    services.sessions.remove(param("id"));
    return noContent;
  }),
  scoped("POST", "/api/sessions/:id/messages", async ({ services, guard, device, param, body }) => {
    guard.session(param("id"));
    const input = message(await body());
    assertReach(guard, input);
    if (input.changes) ownMessage(guard, services.sessions.getMessage(input.changes));
    return new Reply(202, services.engine.send(param("id"), input, device));
  }),
  scoped("POST", "/api/messages/:id/stop", ({ services, guard, param }) => {
    ownMessage(guard, services.sessions.getMessage(param("id")));
    return messageFor(guard, services.engine.stop(param("id")));
  }),
  scoped("POST", "/api/messages/:id/retry", ({ services, guard, device, param }) => {
    ownMessage(guard, services.sessions.getMessage(param("id")));
    return new Reply(202, services.engine.retry(param("id"), device));
  }),
  scoped("POST", "/api/approvals/:id", async ({ services, guard, param, body }) => {
    guard.approve();
    const from = await body();
    const reason = maybe(from, "reason", () => text(from, "reason", 2000, 0));
    return services.approvals.decide(param("id"), flag(from, "approved"), reason);
  }),
];
