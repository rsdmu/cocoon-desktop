import type { IncomingMessage } from "node:http";
import { HttpError, badRequest, tooLarge } from "./errors.js";

const JSON_LIMIT = 2 * 1024 * 1024;
export const UPLOAD_LIMIT = 200 * 1024 * 1024;
const JSON_TIME = 15_000;
/** A file that brings less than this in each of these moments would hold its place for nothing. */
const UPLOAD_WINDOW = 30_000;
const UPLOAD_PACE = 256 * 1024;
const MAX_DEPTH = 40;

export type Json = Record<string, unknown>;

const tooSlow = (): HttpError =>
  new HttpError(
    "bad_request",
    { en: "The connection is too slow. Try again.", fr: "La connexion est trop lente. Réessayez." },
    408,
    { Connection: "close" },
  );

/** Reads up to `limit` bytes, and never keeps one more. With a `pace`, the time begins again as long as that much came in it. */
function collect(req: IncomingMessage, limit: number, time: number, pace = Infinity): Promise<Buffer> {
  const declared = Number(req.headers["content-length"] ?? 0);
  if (declared > limit) return Promise.reject(tooLarge());
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let before = 0;
    const timer = setInterval(() => {
      if (size - before < pace) end(tooSlow());
      before = size;
    }, time);
    const end = (error: Error | null): void => {
      clearInterval(timer);
      req.off("data", onData).off("end", onEnd).off("error", onLost).off("close", onLost);
      if (error) {
        chunks.length = 0;
        reject(error);
      } else resolve(Buffer.concat(chunks, size));
    };
    const onData = (chunk: Buffer): void => {
      size += chunk.length;
      if (size > limit) return end(tooLarge());
      chunks.push(chunk);
    };
    const onEnd = (): void => end(null);
    const onLost = (): void => end(badRequest());
    req.on("data", onData).on("end", onEnd).on("error", onLost).on("close", onLost);
  });
}

const FORBIDDEN = new Set(["__proto__", "constructor", "prototype"]);

/** Refuses the keys that reach a prototype, and nesting made to exhaust the stack. */
function assertPlain(value: unknown, depth = 0): void {
  if (value === null || typeof value !== "object") return;
  if (depth > MAX_DEPTH) throw badRequest();
  if (Array.isArray(value)) {
    for (const item of value) assertPlain(item, depth + 1);
    return;
  }
  for (const key of Object.keys(value)) {
    if (FORBIDDEN.has(key)) throw badRequest();
    assertPlain((value as Json)[key], depth + 1);
  }
}

/** The JSON object of a request; an empty body without a type is `{}`. */
export async function readJson(req: IncomingMessage): Promise<Json> {
  const type = req.headers["content-type"];
  const hasBody = req.headers["transfer-encoding"] !== undefined || Number(req.headers["content-length"] ?? 0) > 0;
  if (!hasBody && type === undefined) return {};
  if (!/^application\/json\s*(;\s*charset="?utf-8"?\s*)?$/i.test(type ?? "") || req.headers["content-encoding"]) {
    throw new HttpError("bad_request", badRequest().words, 415);
  }
  const bytes = await collect(req, JSON_LIMIT, JSON_TIME);
  if (bytes.length === 0) return {};
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw badRequest();
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw badRequest();
  assertPlain(value);
  return value as Json;
}

/** What a file says of its size, before it is read. */
export const sizeOf = (req: IncomingMessage): number => {
  const said = Number(req.headers["content-length"] ?? UPLOAD_LIMIT);
  if (said > UPLOAD_LIMIT) throw tooLarge();
  return said;
};

export const readUpload = (req: IncomingMessage, limit: number, time = UPLOAD_WINDOW): Promise<Buffer> => collect(req, limit, time, UPLOAD_PACE);

/* ───────── Reading fields: each gives a checked value or refuses the request ───────── */

export function text(body: Json, key: string, max: number, min = 1): string {
  const value = body[key];
  if (typeof value !== "string" || value.length > max || value.length < min) throw badRequest();
  return value;
}

export function maybe<T>(body: Json, key: string, read: () => T): T | undefined {
  return body[key] === undefined ? undefined : read();
}

export function flag(body: Json, key: string): boolean {
  const value = body[key];
  if (typeof value !== "boolean") throw badRequest();
  return value;
}

export function whole(body: Json, key: string): number {
  const value = body[key];
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw badRequest();
  return value;
}

export function oneOf<const T extends string>(value: unknown, choices: readonly T[]): T {
  if (typeof value !== "string" || !(choices as readonly string[]).includes(value)) throw badRequest();
  return value as T;
}

export function object(value: unknown): Json {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw badRequest();
  return value as Json;
}

export function list(value: unknown, max: number): unknown[] {
  if (!Array.isArray(value) || value.length > max) throw badRequest();
  return value;
}

/** A map whose values all pass `test`: settings of a plugin, switches of a connection. */
export function mapOf<T>(value: unknown, max: number, test: (item: unknown) => item is T): Record<string, T> {
  const entries = Object.entries(object(value));
  if (entries.length > max) throw badRequest();
  const out: Record<string, T> = {};
  for (const [key, item] of entries) {
    if (key.length > 200 || !test(item)) throw badRequest();
    out[key] = item;
  }
  return out;
}

export const isFlag = (value: unknown): value is boolean => typeof value === "boolean";
export const isText = (value: unknown): value is string => typeof value === "string" && value.length <= 8192;
export const isTextOrFlag = (value: unknown): value is string | boolean => isFlag(value) || isText(value);

const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export function id(value: unknown): string {
  // « constructor » is a well-formed id that would find something in any plain object.
  if (typeof value !== "string" || !ID.test(value) || value in Object.prototype) throw badRequest();
  return value;
}

/** An entry of a history says what it is: `rev:…`, `file:…`. */
export function entryId(value: unknown): string {
  const [kind, rest, more] = typeof value === "string" ? value.split(":") : [];
  if (more !== undefined || !kind) throw badRequest();
  return rest === undefined ? id(kind) : `${id(kind)}:${id(rest)}`;
}

export const ids = (value: unknown, max: number): string[] => list(value, max).map(id);

/** A name to show: one line, no control character, no order-changing mark that could disguise it. */
export function cleanName(value: string, max: number): string {
  const name = value
    .replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .trim()
    .slice(0, max);
  if (!name) throw badRequest();
  return name;
}
