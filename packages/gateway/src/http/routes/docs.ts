import path from "node:path";
import type { Block, DocOp, DocOrigin, SaveInput } from "@cocoon/shared";
import { GatewayError } from "../../ports.js";
import { UPLOAD_LIMIT, cleanName, entryId, flag, id, ids, list, maybe, object, oneOf, readUpload, text, type Json, whole } from "../body.js";
import { HttpError, badRequest, notAllowed } from "../errors.js";
import { Reply, admin, noContent, scoped, type Route } from "../router.js";
import { changesFor, docFor, type Guard } from "../scope.js";

const FORMATS = ["docx", "xlsx", "pptx", "eml", "pdf", "md", "txt", "csv"] as const;
const KINDS = ["text", "sheet", "slides", "email", "source"] as const;
const HOSTS = ["word"] as const satisfies readonly DocOrigin[];
const TITLE = 400;
const PATH = 4096;
/** Each upload is held in memory until it is whole. */
const UPLOADS_AT_ONCE = 3;

const OPS: ReadonlySet<string> = new Set<DocOp["op"]>([
  "set_title", "replace_block", "insert_block", "delete_block", "move_block", "set_table_cells", "set_fields", "set_cells", "insert_rows", "delete_rows",
  "insert_cols", "delete_cols", "add_sheet", "rename_sheet", "delete_sheet", "set_charts", "replace_slide", "insert_slide",
  "delete_slide", "move_slide", "set_email",
]);

/** The names are checked here; `docs.apply` checks each change against the document. */
function operations(value: unknown): DocOp[] {
  const ops = list(value, 5000);
  for (const op of ops) if (!OPS.has(object(op).op as string)) throw badRequest();
  return ops as DocOp[];
}

const blocks = (value: unknown): Block[] => {
  const all = list(value, 50_000);
  for (const block of all) oneOf(object(block).type, ["heading", "paragraph", "list_item", "quote", "table", "image"]);
  return all as Block[];
};

const choice = (value: unknown): string[] | "all" => (value === "all" ? "all" : ids(value, 5000));

function saveInput(body: Json): SaveInput {
  const input: SaveInput = { format: oneOf(body.format, FORMATS), mode: oneOf(body.mode, ["copy", "overwrite"]) };
  if (body.path !== undefined) input.path = absolutePath(body);
  if (body.marked !== undefined) input.marked = flag(body, "marked");
  return input;
}

export function absolutePath(body: Json): string {
  const value = text(body, "path", PATH);
  if (value.includes("\0") || !path.isAbsolute(value)) throw badRequest();
  return value;
}

/** A refused write brings the current document: it goes through the same filter as any other. */
async function withDoc<T>(guard: Guard, run: () => T | Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof GatewayError && error.doc) throw new GatewayError(error.code, error.words, docFor(guard, error.doc));
    throw error;
  }
}

let uploading = 0;

export const docRoutes: Route[] = [
  scoped("POST", "/api/sessions/:id/docs", async ({ services, guard, param, body }) => {
    const sessionId = param("id");
    guard.newDoc(sessionId);
    const from = await body();
    const { docs } = services;
    if (from.kind !== undefined) {
      const title = maybe(from, "title", () => text(from, "title", TITLE, 0));
      return docFor(guard, docs.start(sessionId, { kind: oneOf(from.kind, KINDS), ...(title ? { title } : {}), author: "user" }));
    }
    if (from.uploadId !== undefined) return docFor(guard, await docs.open(sessionId, { uploadId: id(from.uploadId) }));
    guard.admin();
    if (from.exampleId !== undefined) return docs.open(sessionId, { exampleId: id(from.exampleId) });
    return docs.open(sessionId, { path: absolutePath(from) });
  }),
  admin("POST", "/api/docs/word", async ({ services, guard, body }) => {
    const from = await body();
    const sessionId = id(from.sessionId);
    maybe(from, "host", () => oneOf(from.host, HOSTS));
    const docId = maybe(from, "docId", () => id(from.docId));
    if (docId) guard.doc(docId, true);
    return services.docs.fromWord({
      sessionId,
      title: text(from, "title", TITLE, 0),
      content: { kind: "text", blocks: blocks(from.blocks) },
      ...(docId ? { docId } : {}),
    });
  }),
  scoped("GET", "/api/docs/:id", ({ services, guard, param }) => {
    guard.doc(param("id"));
    return docFor(guard, services.docs.get(param("id")));
  }),
  admin("DELETE", "/api/docs/:id", ({ services, param, query }) => {
    services.docs.close(param("id"), id(query.get("session")));
    return noContent;
  }),
  scoped("POST", "/api/docs/:id/ops", async ({ services, guard, device, param, body }) => {
    guard.doc(param("id"), true);
    const from = await body();
    const by = { deviceId: device.id, author: "user" as const };
    const step = maybe(from, "step", () => flag(from, "step")) ?? false;
    return withDoc(guard, () => docFor(guard, services.docs.apply(param("id"), whole(from, "baseRevision"), operations(from.ops), by, { step })));
  }),
  scoped("POST", "/api/docs/:id/undo", ({ services, guard, device, param }) => {
    guard.doc(param("id"), true);
    return withDoc(guard, () => docFor(guard, services.docs.undo(param("id"), device.id)));
  }),
  scoped("POST", "/api/docs/:id/redo", ({ services, guard, device, param }) => {
    guard.doc(param("id"), true);
    return withDoc(guard, () => docFor(guard, services.docs.redo(param("id"), device.id)));
  }),
  scoped("POST", "/api/docs/:id/changes/:setId", async ({ services, guard, device, param, body }) => {
    guard.doc(param("id"), true);
    const from = await body();
    const accept = maybe(from, "accept", () => choice(from.accept));
    const reject = maybe(from, "reject", () => choice(from.reject));
    if (accept === undefined && reject === undefined) throw badRequest();
    return withDoc(guard, () => {
      const settled = services.docs.settle(
        param("id"),
        param("setId"),
        { ...(accept === undefined ? {} : { accept }), ...(reject === undefined ? {} : { reject }) },
        device.id,
      );
      return { changeSet: changesFor(guard, settled.changeSet), doc: docFor(guard, settled.doc) };
    });
  }),
  scoped("POST", "/api/docs/:id/save", async ({ services, guard, param, body }) => {
    guard.doc(param("id"), true);
    const input = saveInput(await body());
    // From a phone: a copy in the usual folder. Where else, and over what, is decided at the computer.
    if (input.mode === "overwrite" || input.path !== undefined) guard.admin();
    return withDoc(guard, async () => {
      const saved = await services.docs.save(param("id"), input);
      return { ...saved, doc: docFor(guard, saved.doc) };
    });
  }),
  scoped("GET", "/api/docs/:id/download", async ({ services, guard, param, query }) => {
    guard.doc(param("id"));
    const marked = ["1", "true"].includes(query.get("marked") ?? "");
    const { locale } = services.settings.get();
    const file = await services.docs.download(param("id"), oneOf(query.get("format"), FORMATS), marked);
    return new Reply(200, undefined, { bytes: file.bytes, mime: file.mime, name: file.fileName, warnings: file.warnings.map((one) => one[locale]) });
  }),
  scoped("GET", "/api/docs/:id/history", ({ services, guard, param }) => {
    guard.doc(param("id"));
    const entries = services.docs.history(param("id"));
    return guard.isAdmin() ? entries : entries.filter((entry) => entry.kind === "revision");
  }),
  scoped("POST", "/api/docs/:id/restore", async ({ services, guard, param, body }) => {
    guard.doc(param("id"), true);
    const entry = entryId((await body()).entryId);
    // Restoring a file writes over it.
    if (!guard.isAdmin() && !services.docs.history(param("id")).some((one) => one.id === entry && one.kind === "revision")) {
      throw notAllowed();
    }
    return withDoc(guard, async () => docFor(guard, await services.docs.restore(param("id"), entry)));
  }),
  scoped("GET", "/api/docs/:id/source", ({ services, guard, param }) => {
    guard.doc(param("id"));
    return new Reply(200, undefined, services.docs.source(param("id")));
  }),
  scoped("GET", "/api/docs/:id/assets/:assetId", ({ services, guard, param }) => {
    guard.doc(param("id"));
    return new Reply(200, undefined, services.docs.asset(param("id"), param("assetId")));
  }),
  scoped("POST", "/api/uploads", async ({ req, services, query }) => {
    const name = cleanName((query.get("name") ?? "").split(/[/\\]/).pop()!, 255);
    if (uploading >= UPLOADS_AT_ONCE) {
      throw new HttpError(
        "busy",
        { en: "Other files are still being added. Wait, then try again.", fr: "D’autres fichiers s’ajoutent encore. Attendez, puis réessayez." },
        429,
        { "Retry-After": "2" },
      );
    }
    uploading += 1;
    try {
      return services.docs.putUpload(name, await readUpload(req, UPLOAD_LIMIT));
    } finally {
      uploading -= 1;
    }
  }),
];
