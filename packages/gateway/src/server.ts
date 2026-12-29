import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import { GATEWAY } from "@cocoon/shared";
import { describeError, HttpError } from "./http/errors.js";
import { createRouter, sendJson } from "./http/router.js";
import { computerRoutes } from "./http/routes/computer.js";
import { docRoutes } from "./http/routes/docs.js";
import { entryRoutes } from "./http/routes/entry.js";
import { linkRoutes } from "./http/routes/links.js";
import { memoryRoutes } from "./http/routes/memory.js";
import { sessionRoutes } from "./http/routes/sessions.js";
import { recordingRoutes } from "./http/routes/recordings.js";
import { voiceRoutes } from "./http/routes/voice.js";
import { createPortions } from "./http/portions.js";
import { assertOwnAddress, assertOwnPage, createRateLimit, type Door } from "./http/security.js";
import { createEventHub } from "./http/sse.js";
import { createStatics } from "./http/statics.js";
import { GatewayError, type Services } from "./ports.js";

export interface GatewayOptions {
  /** The built interface. */
  rendererDir: string;
  port?: number;
  wordPort?: number;
  phonePort?: number;
  /** An error nobody expected, with its cause. The client only gets calm words. */
  onError?: (error: unknown) => void;
  pingTime?: number;
}

export interface Gateway {
  start(): Promise<{ port: number }>;
  startWord(): Promise<void>;
  stopWord(): Promise<void>;
  /** `host`: the one address of this computer that phones will use. */
  startPhone(host: string): Promise<{ port: number }>;
  stopPhone(): Promise<void>;
  stop(): Promise<void>;
}

interface Listener {
  host: string;
  port: number;
  close(): Promise<void>;
}

const NEXT_PORTS = 20;
const LAST_WORDS_MS = 500;
const NONE: ReadonlySet<number> = new Set();
const LIMITS: http.ServerOptions = {
  maxHeaderSize: 16 * 1024,
  headersTimeout: 10_000,
  // Long enough for a large file over a slow local network; `body.ts` watches the pace.
  requestTimeout: 15 * 60_000,
  keepAliveTimeout: 5_000,
  connectionsCheckingInterval: 5_000,
};

const toStderr = (error: unknown): void => {
  process.stderr.write(`gateway: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
};

export function createGateway(services: Services, options: GatewayOptions): Gateway {
  const onError = options.onError ?? toStderr;
  const hub = createEventHub(services, options.pingTime);
  const router = createRouter([...entryRoutes, ...sessionRoutes, ...memoryRoutes, ...docRoutes, ...linkRoutes, ...computerRoutes, ...voiceRoutes, ...recordingRoutes], {
    services,
    hub,
    limit: createRateLimit(),
    portions: createPortions(),
  });
  const statics = createStatics(options.rendererDir, () => services.voice.status() !== null);
  const open = new Map<Door, Promise<Listener>>();
  /** Word's address is written in its manifest: the window must never settle on its port. */
  const ownPorts = new Set([options.wordPort ?? GATEWAY.wordPort, options.phonePort ?? GATEWAY.phonePort]);

  const answer = async (req: http.IncomingMessage, res: http.ServerResponse, door: Door, hosts: ReadonlySet<string>): Promise<void> => {
    try {
      assertOwnAddress(req, hosts, door === "main" ? "http" : "https");
      const target = req.url ?? "";
      if (!target.startsWith("/") || target.startsWith("//")) throw badTarget();
      const url = new URL(target, "http://cocoon.invalid");
      if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
        assertOwnPage(req);
        await router.handle(req, res, url, door);
      } else await statics(req, res, url, door);
    } catch (error) {
      const { status, headers, body, known } = describeError(error);
      if (!known) onError(error);
      if (res.headersSent || res.destroyed) {
        res.destroy();
        return;
      }
      sendJson(res, status, body, headers, req.complete ? undefined : drained(req));
    }
  };

  const listen = async (door: Door, host: string, port: number, tries: number, tls?: { key: string; cert: string }): Promise<Listener> => {
    const hosts = new Set<string>();
    const onRequest = (req: http.IncomingMessage, res: http.ServerResponse): void => void answer(req, res, door, hosts);
    const server = tls
      ? https.createServer({ ...LIMITS, key: tls.key, cert: tls.cert, minVersion: "TLSv1.2", handshakeTimeout: 10_000 }, onRequest)
      : http.createServer(LIMITS, onRequest);
    server.maxConnections = 256;
    server.on("upgrade", (_req, socket) => socket.destroy());
    server.on("clientError", (_error, socket) => {
      if (socket.writable) socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
      else socket.destroy();
    });
    const actual = await bind(server, host, port, tries, door === "main" ? ownPorts : NONE);
    server.on("error", onError);
    const names = door === "main" ? ["127.0.0.1", "localhost"] : door === "word" ? ["localhost"] : [host];
    for (const name of names) hosts.add(`${name}:${actual}`);
    return {
      host,
      port: actual,
      close: () =>
        new Promise((resolve) => {
          server.close(() => resolve());
          server.closeIdleConnections();
          // A moment for the last words of a stream: « you were removed ».
          setTimeout(() => server.closeAllConnections(), LAST_WORDS_MS);
        }),
    };
  };

  /** One listener a door; a second call while it opens gets the same one. */
  const openDoor = (door: Door, make: () => Promise<Listener>): Promise<Listener> => {
    const existing = open.get(door);
    if (existing) return existing;
    const made = make();
    open.set(door, made);
    made.catch(() => open.get(door) === made && open.delete(door));
    return made;
  };

  const closeDoor = async (door: Door): Promise<void> => {
    const existing = open.get(door);
    open.delete(door);
    await (await existing?.catch(() => null))?.close();
  };

  return {
    async start() {
      const { port } = await openDoor("main", () => listen("main", "127.0.0.1", options.port ?? GATEWAY.port, NEXT_PORTS));
      return { port };
    },
    async startWord() {
      await openDoor("word", async () =>
        listen("word", "127.0.0.1", options.wordPort ?? GATEWAY.wordPort, 0, services.tls.forLocalhost()),
      );
    },
    stopWord: () => closeDoor("word"),
    async startPhone(host) {
      // One address, never « every address »: a second network stays closed.
      if (isIP(host) !== 4 || host === "0.0.0.0") throw noNetwork();
      const current = await open.get("phone")?.catch(() => null);
      if (current && current.host !== host) await closeDoor("phone");
      const { port } = await openDoor("phone", async () =>
        listen("phone", host, options.phonePort ?? GATEWAY.phonePort, 0, services.tls.forNetwork([host])),
      );
      return { port };
    },
    stopPhone: () => closeDoor("phone"),
    async stop() {
      hub.close();
      await Promise.all([closeDoor("main"), closeDoor("word"), closeDoor("phone")]);
    },
  };
}

/**
 * The end of a refused body, or one second. Hanging up while the client still writes would lose
 * the answer that says why.
 */
function drained(req: http.IncomingMessage): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, 1_000);
    const done = (): void => {
      clearTimeout(timer);
      resolve();
    };
    req.on("end", done).on("close", done).on("error", done).resume();
  });
}

/** Binds to `port`, or to one of the `tries` after it when another program has it. */
async function bind(server: http.Server, host: string, port: number, tries: number, taboo: ReadonlySet<number>): Promise<number> {
  for (let next = port; ; next += 1) {
    if (taboo.has(next) && next !== port) continue;
    try {
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen({ host, port: next, exclusive: true }, () => {
          server.off("error", reject);
          resolve();
        });
      });
      const address = server.address();
      return typeof address === "object" && address ? address.port : next;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      const taken = code === "EADDRINUSE" || code === "EACCES";
      if (taken && next < port + tries && next < 65_535) continue;
      if (taken) throw portTaken();
      if (code === "EADDRNOTAVAIL") throw noNetwork();
      throw error;
    }
  }
}

const badTarget = (): GatewayError =>
  new HttpError("bad_request", { en: "Cocoon could not read this address.", fr: "Cocoon n’a pas pu lire cette adresse." }, 400);

const portTaken = (): GatewayError =>
  new GatewayError("busy", {
    en: "Another program blocks Cocoon. Close it, then try again.",
    fr: "Un autre programme bloque Cocoon. Fermez-le, puis réessayez.",
  });

const noNetwork = (): GatewayError =>
  new GatewayError("offline", {
    en: "Connect this computer to Wi-Fi, then try again.",
    fr: "Connectez cet ordinateur au Wi-Fi, puis réessayez.",
  });
