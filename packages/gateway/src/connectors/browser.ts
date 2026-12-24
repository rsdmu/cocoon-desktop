import { lookup as dnsLookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { pipeline, type Readable } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import type { Bilingual, ConnectorItem, ErrorCode } from "@cocoon/shared";
import { GatewayError } from "../ports.js";
import { capText, cleanText, decodeBytes } from "./characters.js";
import { htmlToText } from "./html.js";
import { isPublicAddress } from "./publicAddress.js";

/**
 * Reads one public web page that the person named. It only reads: no cookie, no form, no script.
 * A page may point anywhere, so each address is resolved, checked, then connected to as checked:
 * a name cannot lead to this computer or its network, even if it changes between the two.
 */

const TIMEOUT_MS = 10_000;
const MAX_BYTES = 3 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const MAX_URL = 2048;
const TYPES = ["text/html", "text/plain", "application/json"];

export interface BrowserReaderDeps {
  /** Replaces the connection in tests. The global `fetch` is ignored: it would resolve the name again. */
  fetch?: typeof fetch;
  resolve?: (host: string) => Promise<string[]>;
  /** Tests only: allows this computer, plain http and any port. */
  allowPrivate?: boolean;
  /** Tests only. */
  timeoutMs?: number;
}

export interface BrowserReader {
  items(query: string): Promise<ConnectorItem[]>;
  read(url: string, signal: AbortSignal): Promise<{ text: string; title: string; url: string }>;
}

const refusal = (code: ErrorCode, en: string, fr: string) => (): GatewayError => {
  const words: Bilingual = { en, fr };
  return new GatewayError(code, words);
};

const refuse = {
  address: refusal("bad_request", "This is not the address of a web page. Check it and try again.", "Ce n’est pas l’adresse d’une page Web. Vérifiez-la et réessayez."),
  credentials: refusal("bad_request", "This address contains a name or a password. Remove it and try again.", "Cette adresse contient un nom ou un mot de passe. Retirez-le et réessayez."),
  port: refusal("not_allowed", "Cocoon reads only ordinary web pages. This address uses another port.", "Cocoon lit seulement les pages Web ordinaires. Cette adresse utilise un autre port."),
  private: refusal("not_allowed", "This address leads to a private network. Cocoon reads only public pages.", "Cette adresse mène à un réseau privé. Cocoon lit seulement les pages publiques."),
  unknownSite: refusal("offline", "This site cannot be found. Check the address and your internet connection.", "Ce site est introuvable. Vérifiez l’adresse et votre connexion Internet."),
  unreachable: refusal("offline", "This page does not answer. Check your internet connection and try again.", "Cette page ne répond pas. Vérifiez votre connexion Internet et réessayez."),
  insecure: refusal("not_allowed", "This site has no valid secure connection, so Cocoon did not read it.", "Ce site n’a pas de connexion sécurisée valide. Cocoon ne l’a donc pas lu."),
  slow: refusal("offline", "This page took too long to answer. Try again later.", "Cette page a mis trop de temps à répondre. Réessayez plus tard."),
  redirects: refusal("unsupported", "This page sends Cocoon from address to address without end. Open it in your browser.", "Cette page renvoie Cocoon d’une adresse à l’autre sans fin. Ouvrez-la dans votre navigateur."),
  signIn: refusal("not_allowed", "This page asks you to sign in or refuses to be read. Open it in your browser and copy the words you need.", "Cette page demande une connexion ou refuse la lecture. Ouvrez-la dans votre navigateur et copiez les mots utiles."),
  missing: refusal("not_found", "This page does not exist anymore. Check the address.", "Cette page n’existe plus. Vérifiez l’adresse."),
  busy: refusal("busy", "This site has too many visits now. Try again in a few minutes.", "Ce site reçoit trop de visites en ce moment. Réessayez dans quelques minutes."),
  siteFailed: refusal("offline", "This site has a problem now. Try again later.", "Ce site a un problème en ce moment. Réessayez plus tard."),
  tooLarge: refusal("too_large", "This page is larger than 3 MB. Copy the part you need into the conversation.", "Cette page dépasse 3 Mo. Copiez la partie utile dans la conversation."),
  pdf: refusal("unsupported", "This address is a PDF. Download it, then open it in Cocoon as a file.", "Cette adresse est un PDF. Téléchargez-le, puis ouvrez-le dans Cocoon comme un fichier."),
  type: refusal("unsupported", "This address is not a page with words. If it is a file, download it, then open it in Cocoon.", "Cette adresse n’est pas une page de texte. Si c’est un fichier, téléchargez-le, puis ouvrez-le dans Cocoon."),
  empty: refusal("unsupported", "Cocoon found no words on this page. Open it in your browser and copy the words you need.", "Cocoon n’a trouvé aucun mot sur cette page. Ouvrez-la dans votre navigateur et copiez les mots utiles."),
};

/* ───────── Addresses ───────── */

const bareHost = (url: URL): string => url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");

/** `URL` already turns 0x7f.1, 017700000001 or 2130706433 into 127.0.0.1. */
function parseAddress(value: string, base?: URL): URL {
  const text = value.trim();
  if (!text || text.length > MAX_URL) throw refuse.address();
  let url: URL;
  try {
    url = base ? new URL(text, base) : new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    throw refuse.address();
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw refuse.address();
  if (url.username || url.password) throw refuse.credentials();
  if (!bareHost(url)) throw refuse.address();
  url.hash = "";
  return url;
}

/** What someone types for a page, and not the name of a file or an email address. */
function looksLikePage(query: string): URL | null {
  const text = query.trim();
  if (!text || /\s/.test(text)) return null;
  const withScheme = /^https?:\/\//i.test(text);
  if (!withScheme) {
    const host = text.split(/[/?#]/, 1)[0].replace(/:\d{1,5}$/, "");
    if (!/\.(?:xn--[a-z0-9-]+|\p{L}{2,})\.?$/iu.test(host)) return null;
    if (host === text && /\.(?:pdf|docx?|xlsx?|pptx?|csv|txt|eml|png|jpe?g|html?)$/i.test(text)) return null;
  }
  try {
    const url = parseAddress(text);
    url.protocol = "https:";
    return url;
  } catch {
    return null;
  }
}

/* ───────── Connection ───────── */

interface Answer {
  status: number;
  header(name: string): string;
  body(): Promise<Uint8Array>;
  close(): void;
}

const HEADERS = {
  "user-agent": "Cocoon",
  accept: "text/html, text/plain;q=0.9, application/json;q=0.8",
  "accept-encoding": "gzip, deflate, br",
};

async function collect(chunks: AsyncIterable<Uint8Array>): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of chunks) {
    size += chunk.byteLength;
    if (size > MAX_BYTES) throw refuse.tooLarge();
    parts.push(chunk);
  }
  return Buffer.concat(parts);
}

/** The size is counted after unpacking, so that a small packed answer cannot fill the memory. */
function unpack(response: http.IncomingMessage): Readable {
  const encoding = (response.headers["content-encoding"] ?? "identity").trim().toLowerCase();
  if (encoding === "identity" || encoding === "") return response;
  const unpacker =
    encoding === "gzip" || encoding === "x-gzip" ? createGunzip()
    : encoding === "deflate" ? createInflate()
    : encoding === "br" ? createBrotliDecompress()
    : null;
  if (!unpacker) throw refuse.type();
  // The reader of `unpacker` receives any failure; nothing is left to do here.
  return pipeline(response, unpacker, () => undefined);
}

/** Connects to the addresses that were checked. The certificate is still checked for the name. */
function connect(url: URL, addresses: string[], signal: AbortSignal): Promise<Answer> {
  const checked = addresses.map((address) => ({ address, family: isIP(address) }));
  const lookup: LookupFunction = (_host, options, callback) => {
    if (options.all) callback(null, checked);
    else callback(null, checked[0].address, checked[0].family);
  };
  return new Promise((resolve, reject) => {
    const options = { method: "GET", headers: HEADERS, agent: false as const, lookup, signal };
    const request = url.protocol === "https:"
      ? https.request(url, { ...options, rejectUnauthorized: true })
      : http.request(url, options);
    request.on("error", reject);
    request.on("response", (response) => {
      response.on("error", () => undefined);
      resolve({
        status: response.statusCode ?? 0,
        header: (name) => String(response.headers[name] ?? ""),
        body: () => collect(unpack(response)),
        close: () => request.destroy(),
      });
    });
    request.end();
  });
}

async function connectWith(fetcher: typeof fetch, url: URL, signal: AbortSignal): Promise<Answer> {
  const response = await fetcher(url.href, { method: "GET", headers: HEADERS, redirect: "manual", credentials: "omit", signal });
  return {
    status: response.status,
    header: (name) => response.headers.get(name) ?? "",
    body: async () => (response.body ? collect(response.body as unknown as AsyncIterable<Uint8Array>) : new Uint8Array()),
    close: () => void response.body?.cancel().catch(() => undefined),
  };
}

function connectionError(error: unknown): GatewayError {
  if (error instanceof GatewayError) return error;
  const { code = "" } = error as NodeJS.ErrnoException;
  const insecure = /CERT|TLS|SSL|EPROTO|UNABLE_TO_|SIGNATURE/.test(code);
  return insecure ? refuse.insecure() : refuse.unreachable();
}

function checkStatus(status: number): void {
  if (status >= 200 && status < 300) return;
  if (status === 401 || status === 403 || status === 407 || status === 451) throw refuse.signIn();
  if (status === 404 || status === 410) throw refuse.missing();
  if (status === 429) throw refuse.busy();
  throw refuse.siteFailed();
}

/* ───────── The reader ───────── */

async function systemResolve(host: string): Promise<string[]> {
  return (await dnsLookup(host, { all: true, verbatim: true })).map(({ address }) => address);
}

/** A slow name server cannot be stopped, so we stop waiting for it. */
function orAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = (): void => reject(signal.reason as Error);
    if (signal.aborted) stop();
    signal.addEventListener("abort", stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
  });
}

export function createBrowserReader(deps: BrowserReaderDeps = {}): BrowserReader {
  const resolveName = deps.resolve ?? systemResolve;
  const fetcher = deps.fetch && deps.fetch !== globalThis.fetch ? deps.fetch : null;
  const allowPrivate = deps.allowPrivate === true;

  /** The addresses of the site, all of them public. One private address refuses the whole name. */
  async function check(url: URL, signal: AbortSignal): Promise<string[]> {
    if (!allowPrivate && url.port !== "" && url.port !== "80") throw refuse.port();
    const host = bareHost(url);
    let addresses = [host];
    if (isIP(host) === 0) {
      const inner = !host.includes(".") || /\.(?:localhost|local|internal|lan|home|corp|intranet|home\.arpa)$/i.test(host);
      if (!allowPrivate && inner) throw refuse.private();
      try {
        addresses = await orAborted(resolveName(host), signal);
      } catch (error) {
        if (signal.aborted) throw error;
        throw refuse.unknownSite();
      }
    }
    if (addresses.length === 0) throw refuse.unknownSite();
    if (!allowPrivate && !addresses.every(isPublicAddress)) throw refuse.private();
    return addresses;
  }

  async function open(start: URL, signal: AbortSignal): Promise<{ answer: Answer; url: URL }> {
    let url = start;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      if (!allowPrivate) url.protocol = "https:";
      const addresses = await check(url, signal);
      const answer = fetcher ? await connectWith(fetcher, url, signal) : await connect(url, addresses, signal);
      const isRedirect = [301, 302, 303, 307, 308].includes(answer.status);
      if (!isRedirect) return { answer, url };
      const location = answer.header("location");
      answer.close();
      url = parseAddress(location, url);
    }
    throw refuse.redirects();
  }

  async function load(start: URL, signal: AbortSignal): Promise<{ text: string; title: string; url: string }> {
    const { answer, url } = await open(start, signal);
    try {
      checkStatus(answer.status);
      const contentType = answer.header("content-type");
      const type = contentType.split(";", 1)[0].trim().toLowerCase();
      if (type === "application/pdf") throw refuse.pdf();
      if (!TYPES.includes(type)) throw refuse.type();
      if (Number(answer.header("content-length")) > MAX_BYTES) throw refuse.tooLarge();
      const isHtml = type === "text/html";
      const words = decodeBytes(await answer.body(), contentType, isHtml);
      const page = isHtml ? htmlToText(words) : { title: "", text: capText(cleanText(words).trim()) };
      if (!page.text) throw refuse.empty();
      return { text: page.text, title: page.title || bareHost(url), url: url.href };
    } finally {
      answer.close();
    }
  }

  return {
    async items(query) {
      const url = looksLikePage(query);
      if (!url) return [];
      const path = url.pathname === "/" ? "" : url.pathname;
      const title = `${bareHost(url).replace(/^www\./, "")}${path}`;
      return [{ id: url.href, connectorId: "browser", kind: "page", title, subtitle: url.href }];
    },

    async read(address, signal) {
      const late = AbortSignal.timeout(deps.timeoutMs ?? TIMEOUT_MS);
      try {
        return await load(parseAddress(address), AbortSignal.any([signal, late]));
      } catch (error) {
        // The person pressed stop: this is not a failure of the page.
        if (signal.aborted) throw signal.reason;
        if (late.aborted) throw refuse.slow();
        throw connectionError(error);
      }
    },
  };
}
