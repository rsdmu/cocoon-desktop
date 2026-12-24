import type { Bilingual } from "@cocoon/shared";
import { GatewayError } from "../ports.js";
import { fail, type CallInit, type FetchLike, type Http, type Reply } from "./types.js";

const MAX_JSON_BYTES = 8 * 1024 * 1024;
const MAX_HOPS = 3;

/** The request may have been carried out, but its answer never came. */
export class LostAnswer extends Error {}

/**
 * The only door to the network for the accounts. It reaches the origins of the endpoints and,
 * for a file that Microsoft hands over by redirect, the listed file hosts. Nothing else.
 */
export function createHttp(input: { name: string; fetch: FetchLike; endpoints: string[]; fileHosts: string[]; closing: AbortSignal }): Http {
  const origins = new Set(input.endpoints.map((url) => new URL(url).origin));
  const isEndpoint = (url: URL): boolean => origins.has(url.origin);
  const isFileHost = (url: URL): boolean =>
    url.protocol === "https:" && url.port === "" && input.fileHosts.some((host) => url.hostname.endsWith(host.slice(1)));

  async function send(address: string, init: CallInit & { timeoutMs: number; once?: boolean }): Promise<Reply> {
    let url = new URL(address);
    if (!isEndpoint(url)) throw forbiddenHost(input.name);
    const signals = [AbortSignal.timeout(init.timeoutMs), input.closing];
    if (init.signal) signals.push(init.signal);
    const signal = AbortSignal.any(signals);
    let headers: Record<string, string> = { ...init.headers };

    try {
      for (let hop = 0; ; hop += 1) {
        const response = await input.fetch(url, {
          method: init.method ?? "GET",
          headers,
          body: init.body === undefined ? undefined : typeof init.body === "string" ? init.body : new Uint8Array(init.body),
          redirect: "manual",
          signal,
        });
        const target = response.status >= 300 && response.status < 400 ? response.headers.get("location") : null;
        if (target === null) return await readBody(response, init.maxBytes);
        await response.body?.cancel();
        const next = new URL(target, url);
        const mayFollow = !init.once && (init.method ?? "GET") === "GET" && hop < MAX_HOPS;
        if (!mayFollow || !(isEndpoint(next) || isFileHost(next))) throw forbiddenHost(input.name);
        // The token belongs to the first host only.
        if (next.origin !== url.origin) headers = {};
        url = next;
      }
    } catch (error) {
      if (error instanceof GatewayError) throw error;
      if (init.once && !neverLeft(error)) throw new LostAnswer();
      if (init.signal?.aborted) throw init.signal.reason;
      throw offline(input.name);
    }
  }
  return { send };
}

function offline(name: string): GatewayError {
  return fail(
    "offline",
    `${name} cannot be reached. Check the internet connection, then try again.`,
    `${name} est injoignable. Vérifiez la connexion Internet, puis réessayez.`,
  );
}

function forbiddenHost(name: string): GatewayError {
  return fail(
    "not_allowed",
    `${name} pointed to an address that is not on the list. Cocoon did not follow it.`,
    `${name} a renvoyé vers une adresse qui n’est pas sur la liste. Cocoon ne l’a pas suivie.`,
  );
}

/** True only when no connection was made: then the request was surely not carried out. */
function neverLeft(error: unknown): boolean {
  const codes = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ENETUNREACH", "EHOSTUNREACH", "UND_ERR_CONNECT_TIMEOUT"]);
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current instanceof Error; depth += 1) {
    if (codes.has((current as NodeJS.ErrnoException).code ?? "")) return true;
    current = current.cause;
  }
  return false;
}

async function readBody(response: Response, maxBytes = MAX_JSON_BYTES): Promise<Reply> {
  const chunks: Buffer[] = [];
  let size = 0;
  let cut = false;
  if (response.body) {
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const room = maxBytes - size;
      chunks.push(Buffer.from(value.subarray(0, room)));
      size += Math.min(value.length, room);
      if (value.length > room) {
        cut = true;
        await reader.cancel();
        break;
      }
    }
  }
  return { status: response.status, bytes: Buffer.concat(chunks), cut };
}

/** An answer that is not valid JSON is an empty one: each reader checks the fields it needs. */
export function parseJson(reply: Reply): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(reply.bytes.toString("utf8"));
    return record(value);
  } catch {
    return {};
  }
}

export const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
export const text = (value: unknown): string => (typeof value === "string" ? value : "");
export const records = (value: unknown): Array<Record<string, unknown>> => (Array.isArray(value) ? value.map(record) : []);

/** The body of a refusal is never shown nor kept: it can repeat what was sent. */
export function refusal(name: string, status: number): GatewayError {
  if (status === 403) {
    return fail(
      "not_allowed",
      `${name} refused this. The account or its administrator does not allow it.`,
      `${name} a refusé. Le compte ou son administrateur ne le permet pas.`,
    );
  }
  if (status === 404 || status === 410) {
    return fail("not_found", `${name} no longer has this item.`, `${name} n’a plus cet élément.`);
  }
  if (status === 429 || status >= 500) {
    return fail(
      "busy",
      `${name} asks to wait a little. Try again in a minute.`,
      `${name} demande de patienter un peu. Réessayez dans une minute.`,
    );
  }
  return fail("internal", `${name} did not accept the request.`, `${name} n’a pas accepté la demande.`);
}

export const wordsOf = (error: unknown): Bilingual =>
  error instanceof GatewayError
    ? error.words
    : { en: "Something went wrong. Try again.", fr: "Un problème est survenu. Réessayez." };
