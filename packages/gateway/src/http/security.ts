import type { IncomingMessage } from "node:http";
import { HttpError } from "./errors.js";

/** The three doors: this computer, the Word pane, a phone on the local network. */
export type Door = "main" | "word" | "phone";

const refused = (status: number): HttpError =>
  new HttpError(
    "not_allowed",
    { en: "Cocoon does not answer to this address.", fr: "Cocoon ne répond pas à cette adresse." },
    status,
  );

/**
 * A page of another site can reach a local port, by a name that points here (DNS rebinding) or by
 * its own scripts. The exact Host stops the first, the exact Origin the second.
 */
export function assertOwnAddress(req: IncomingMessage, hosts: ReadonlySet<string>, scheme: "http" | "https"): void {
  const host = req.headers.host;
  if (!host || !hosts.has(host)) throw refused(421);
  const origins = req.headersDistinct.origin;
  if (origins && (origins.length !== 1 || origins[0] !== `${scheme}://${host}`)) throw refused(403);
}

/** Browsers say where a request comes from; only our own pages may call the API. */
export function assertOwnPage(req: IncomingMessage): void {
  const site = req.headers["sec-fetch-site"];
  if (site !== undefined && site !== "same-origin" && site !== "none") throw refused(403);
}

export function bearer(req: IncomingMessage): string | null {
  const match = /^Bearer ([A-Za-z0-9._~+/=-]{16,512})$/i.exec(req.headers.authorization ?? "");
  return match ? match[1]! : null;
}

const OFFICE_SCRIPTS = "https://officeapis.public.onecdn.static.microsoft https://appsforoffice.microsoft.com";
const OFFICE_FRAMES =
  "https://*.officeapps.live.com https://*.office.com https://*.cloud.microsoft https://*.sharepoint.com https://*.live.com";

function policy(word: boolean): string {
  const office = word ? ` ${OFFICE_SCRIPTS}` : "";
  return [
    "default-src 'none'",
    `script-src 'self' 'wasm-unsafe-eval'${office}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' blob: data:${office}`,
    "font-src 'self'",
    // `blob:`: the PDF viewer reads the bytes it already holds.
    `connect-src 'self' blob:${office}`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    `frame-ancestors ${word ? `'self' ${OFFICE_FRAMES}` : "'none'"}`,
  ].join("; ");
}

export const BASE_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Resource-Policy": "same-origin",
};

/** `hears`: this page may ask for the microphone. The browser, or the window, still asks the person. */
export function pageHeaders({ word, hears }: { word: boolean; hears: boolean }): Record<string, string> {
  return {
    "Content-Security-Policy": policy(word),
    "Permissions-Policy":
      `accelerometer=(), bluetooth=(), camera=(), display-capture=(), geolocation=(), gyroscope=(), hid=(), magnetometer=(), microphone=(${hears ? "self" : ""}), midi=(), payment=(), serial=(), usb=()`,
    // Office opens its own dialogs from the pane and needs to keep a hand on them.
    "Cross-Origin-Opener-Policy": word ? "same-origin-allow-popups" : "same-origin",
    ...(word ? {} : { "X-Frame-Options": "DENY" }),
  };
}

/** Bytes of a person's document: even opened alone, they run nothing. */
export const DATA_HEADERS: Record<string, string> = {
  ...BASE_HEADERS,
  "Cache-Control": "no-store",
  "Content-Security-Policy": "default-src 'none'; sandbox; frame-ancestors 'none'",
};

export interface RateLimit {
  /** Throws `busy` when the caller has used its turns of the last minute. */
  take(key: string, perMinute: number): void;
}

export function createRateLimit(now: () => number = Date.now): RateLimit {
  const turns = new Map<string, number[]>();
  return {
    take(key, perMinute) {
      const since = now() - 60_000;
      for (const [other, times] of turns) if (times[times.length - 1]! <= since) turns.delete(other);
      const recent = (turns.get(key) ?? []).filter((time) => time > since);
      if (recent.length >= perMinute) {
        throw new HttpError(
          "busy",
          { en: "Too many tries. Wait a minute.", fr: "Trop de tentatives. Attendez une minute." },
          429,
          { "Retry-After": String(Math.max(1, Math.ceil((recent[0]! - since) / 1000))) },
        );
      }
      recent.push(now());
      turns.set(key, recent);
    },
  };
}
