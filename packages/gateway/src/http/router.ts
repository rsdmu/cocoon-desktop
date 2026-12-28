import type { IncomingMessage, ServerResponse } from "node:http";
import type { Device } from "@cocoon/shared";
import type { Services } from "../ports.js";
import { id, readJson, type Json } from "./body.js";
import { HttpError, badRequest, notFound, notSignedIn } from "./errors.js";
import type { Portion, Portions } from "./portions.js";
import { DATA_HEADERS, bearer, type Door, type RateLimit } from "./security.js";
import { createGuard, type Guard } from "./scope.js";
import type { EventHub } from "./sse.js";

/** An answer other than « 200 and this JSON ». */
export class Reply {
  constructor(
    readonly status: number,
    readonly json?: unknown,
    readonly file?: { bytes: Buffer; mime: string; name?: string; warnings?: string[] },
  ) {}
}
export const noContent = new Reply(204);
/** The handler keeps the response open and writes to it itself. */
export const streaming = Symbol("streaming");

export interface OpenContext {
  req: IncomingMessage;
  res: ServerResponse;
  door: Door;
  query: URLSearchParams;
  services: Services;
  hub: EventHub;
  limit: RateLimit;
  /** A path parameter, already checked. */
  param(name: string): string;
  body(): Promise<Json>;
}

export interface Context extends OpenContext {
  device: Device;
  token: string;
  guard: Guard;
  /** What this device may still take of the computer. */
  portion: Portion;
}

type Answer = unknown | Promise<unknown>;
type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/**
 * `open`: before there is a token. `admin`: the person at the computer. `scoped`: a phone too, and
 * then the handler itself asks `guard` about the conversation or the document it touches.
 */
export type Route =
  | { method: Method; path: string; access: "open"; run(context: OpenContext): Answer }
  | { method: Method; path: string; access: "scoped" | "admin"; run(context: Context): Answer };

export const open = (method: Method, path: string, run: (context: OpenContext) => Answer): Route => ({ method, path, access: "open", run });
export const scoped = (method: Method, path: string, run: (context: Context) => Answer): Route => ({ method, path, access: "scoped", run });
export const admin = (method: Method, path: string, run: (context: Context) => Answer): Route => ({ method, path, access: "admin", run });

export interface Router {
  handle(req: IncomingMessage, res: ServerResponse, url: URL, door: Door): Promise<void>;
}

export function createRouter(routes: Route[], { portions, ...deps }: { services: Services; hub: EventHub; limit: RateLimit; portions: Portions }): Router {
  const table = routes.map((route) => ({ route, parts: route.path.split("/") }));

  const match = (method: string, pathname: string): { route: Route; params: Map<string, string> } => {
    const given = pathname.split("/");
    const allowed = new Set<string>();
    // The table is written with fixed words before parameters, so the first that fits is the right one.
    for (const { route, parts } of table) {
      if (parts.length !== given.length) continue;
      if (!parts.every((part, at) => part.startsWith(":") || part === given[at])) continue;
      allowed.add(route.method);
      if (route.method !== method) continue;
      const params = new Map<string, string>();
      parts.forEach((part, at) => part.startsWith(":") && params.set(part.slice(1), id(decode(given[at]!))));
      return { route, params };
    }
    if (allowed.size > 0) throw new HttpError("bad_request", badRequest().words, 405, { Allow: [...allowed].join(", ") });
    throw notFound();
  };

  return {
    async handle(req, res, url, door) {
      const { route, params } = match(req.method ?? "", url.pathname);
      const context: OpenContext = {
        req,
        res,
        door,
        query: url.searchParams,
        ...deps,
        param: (name) => params.get(name)!,
        body: () => readJson(req),
      };
      let answer: unknown;
      if (route.access === "open") answer = await route.run(context);
      else {
        const token = bearer(req);
        const device = token ? deps.services.devices.authenticate(token) : null;
        // The door on the network is for phones only, whatever token is shown there.
        if (!token || !device || (door === "phone" && device.kind !== "phone")) throw notSignedIn();
        const guard = createGuard(deps.services, device);
        if (route.access === "admin") guard.admin();
        answer = await route.run({ ...context, device, token, guard, portion: portions(device) });
      }
      if (answer !== streaming) send(res, answer);
    },
  };
}

function decode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    throw badRequest();
  }
}

/** A client that stops reading its answer is let go. */
const SEND_TIME = 60_000;

function send(res: ServerResponse, answer: unknown): void {
  if (res.destroyed) return;
  res.setTimeout(SEND_TIME, () => res.destroy());
  const reply = answer instanceof Reply ? answer : new Reply(200, answer);
  if (reply.file) {
    const { bytes, mime, name, warnings = [] } = reply.file;
    const headers: Record<string, string | number> = { ...DATA_HEADERS, "Content-Type": safeMime(mime), "Content-Length": bytes.length };
    if (name !== undefined) headers["Content-Disposition"] = disposition(name);
    if (warnings.length) headers["X-Cocoon-Warnings"] = encodeURIComponent(JSON.stringify(warnings));
    res.writeHead(reply.status, headers).end(bytes);
    return;
  }
  if (reply.status === 204) {
    res.writeHead(204, DATA_HEADERS).end();
    return;
  }
  sendJson(res, reply.status, reply.json ?? {});
}

/** `hold`: what to wait for, once the answer is written, before the connection may close. */
export function sendJson(res: ServerResponse, status: number, value: unknown, headers: Record<string, string> = {}, hold?: Promise<void>): void {
  const bytes = Buffer.from(JSON.stringify(value));
  res.writeHead(status, { ...DATA_HEADERS, ...headers, "Content-Type": "application/json; charset=utf-8", "Content-Length": bytes.length });
  if (!hold) {
    res.end(bytes);
    return;
  }
  res.write(bytes);
  void hold.then(() => {
    res.end();
    if (!res.req.complete) res.req.destroy();
  });
}

const safeMime = (mime: string): string => (/^[\w.+-]+\/[\w.+-]+(; ?charset=[\w-]+)?$/i.test(mime) ? mime : "application/octet-stream");

/** RFC 6266: a plain name for old readers, the real one as RFC 5987. */
function disposition(name: string): string {
  const safe = name.replace(/[\u0000-\u001f\u007f/\\]|\p{Surrogate}/gu, "_");
  const plain = safe.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7e]|["%]/g, "_");
  const full = encodeURIComponent(safe).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${plain}"; filename*=UTF-8''${full}`;
}
