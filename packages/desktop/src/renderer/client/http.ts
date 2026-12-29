import type { AppState, ApiError, CanvasDoc, ErrorCode, GatewayEvent, MemoryReview } from "@cocoon/shared";
import { clientWords } from "./say.js";
import { readEvents } from "./sse.js";
import { ClientError, type CocoonClient } from "./types.js";

export interface HttpOptions {
  /** Where the gateway is; the page's own address by default. */
  base?: string;
  token: () => string | null;
  /** The token is refused: the page must be opened again from Cocoon. */
  onSignedOut: () => void;
}

const FIRST_WAIT_MS = 500;
/** Browsers refuse a `keepalive` request with a larger body. */
const KEEPALIVE_CHARS = 20_000;
const LAST_WAIT_MS = 10_000;
/** The gateway pings well inside this time. A silence longer than that is a dead link that nobody closed. */
const SILENCE_MS = 60_000;

const offline = () => new ClientError("offline", clientWords.offline);

function codeOf(status: number): ErrorCode {
  const codes: Record<number, ErrorCode> = { 400: "bad_request", 401: "not_signed_in", 403: "not_allowed", 404: "not_found", 409: "stale", 413: "too_large" };
  return codes[status] ?? "internal";
}

function errorOf(status: number, body: unknown): ClientError {
  const error = (body as Partial<ApiError> | null)?.error;
  if (error?.code && error.message?.en && error.message.fr) return new ClientError(error.code, error.message, error.doc);
  const words = status === 401 ? clientWords.signedOut : status === 413 ? clientWords.tooLarge : clientWords.internal;
  return new ClientError(codeOf(status), words);
}

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/** `attachment; filename="x"; filename*=UTF-8''y`: the second one keeps the accents. */
export function fileNameOf(header: string | null, otherwise: string): string {
  const long = header?.match(/filename\*=(?:UTF-8|utf-8)''([^;]+)/)?.[1];
  if (long) {
    try {
      return decodeURIComponent(long);
    } catch {
      // Badly written: the plain name below will do.
    }
  }
  return header?.match(/filename="?([^";]+)"?/)?.[1] ?? otherwise;
}

/** `X-Cocoon-Warnings`: a list of sentences, written so that a header can carry their accents. */
export function warningsOf(header: string | null): string[] {
  if (!header) return [];
  try {
    const told: unknown = JSON.parse(decodeURIComponent(header));
    return Array.isArray(told) ? told.filter((one) => typeof one === "string") : [];
  } catch {
    return [];
  }
}

function giveFile(blob: Blob, name: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  // Some browsers read the address after the click has returned.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

type Query = Record<string, string | boolean | null | undefined>;

/** Requests: the token, the errors in words, the bodies. */
function createWire({ base = "", token, onSignedOut }: HttpOptions) {
  const bearer = (): Record<string, string> => {
    const held = token();
    return held ? { authorization: `Bearer ${held}` } : {};
  };
  const address = (path: string, query: Query = {}): string => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== null && value !== "") search.set(key, String(value));
    return `${base}${path}${search.size ? `?${search}` : ""}`;
  };
  const failed = (status: number, body: unknown): ClientError => {
    if (status === 401) onSignedOut();
    return errorOf(status, body);
  };
  const call = async (method: string, path: string, body?: unknown, query?: Query, most?: number): Promise<Response> => {
    let response: Response;
    const sent = body === undefined ? undefined : JSON.stringify(body);
    try {
      response = await fetch(address(path, query), {
        method,
        headers: { ...bearer(), ...(body === undefined ? {} : { "content-type": "application/json" }) },
        body: sent,
        cache: "no-store",
        signal: most ? AbortSignal.timeout(most) : undefined,
        // The last words typed, or a last act, still leave when the page is closed or read again.
        keepalive: method !== "GET" && (sent?.length ?? 0) < KEEPALIVE_CHARS,
      });
    } catch {
      throw offline();
    }
    if (!response.ok) throw failed(response.status, parse(await response.text().catch(() => "")));
    return response;
  };
  const read = async <T>(work: Promise<Response>): Promise<T> => {
    const text = await (await work).text().catch(() => {
      throw offline();
    });
    return (text ? parse(text) : undefined) as T;
  };
  return {
    bearer, address, failed, call, ended: onSignedOut,
    get: <T>(path: string, query?: Query) => read<T>(call("GET", path, undefined, query)),
    post: <T>(path: string, body: unknown = {}, query?: Query) => read<T>(call("POST", path, body, query)),
    put: <T>(path: string, body: unknown) => read<T>(call("PUT", path, body)),
    patch: <T>(path: string, body: unknown, most?: number) => read<T>(call("PATCH", path, body, undefined, most)),
    remove: <T>(path: string, query?: Query) => read<T>(call("DELETE", path, undefined, query)),
    url: async (path: string): Promise<string> => URL.createObjectURL(await (await call("GET", path)).blob()),
  };
}
type Wire = ReturnType<typeof createWire>;

/** Stays open. After a cut it comes back, slower each time, or at once when the page is seen again. */
function follow(wire: Wire, isMe: (deviceId: string) => boolean, onEvent: (event: GatewayEvent) => void, onLink: (state: "on" | "off") => void, onGap: () => void): () => void {
  let closed = false;
  let opened = false;
  let wait = FIRST_WAIT_MS;
  let request: AbortController | null = null;
  let wake: (() => void) | null = null;

  const pause = (ms: number) => new Promise<void>((done) => {
    const timer = setTimeout(done, ms);
    wake = () => { clearTimeout(timer); done(); };
  });
  const again = () => {
    if (document.visibilityState === "hidden") return;
    wait = FIRST_WAIT_MS;
    wake?.();
  };

  const once = async (): Promise<void> => {
    const mine = new AbortController();
    request = mine;
    let silence: ReturnType<typeof setTimeout> | undefined;
    const alive = () => {
      clearTimeout(silence);
      silence = setTimeout(() => mine.abort(), SILENCE_MS);
    };
    alive();
    try {
      const response = await fetch(wire.address("/api/events"), { headers: { ...wire.bearer(), accept: "text/event-stream" }, signal: mine.signal, cache: "no-store" });
      if (!response.ok || !response.body) {
        if (response.status === 401) closed = true;
        throw wire.failed(response.status, null);
      }
      wait = FIRST_WAIT_MS;
      onLink("on");
      if (opened) onGap();
      opened = true;
      await readEvents(response.body, (data) => {
        const event = parse(data) as GatewayEvent | null;
        if (!event?.type || closed) return;
        if (event.type === "device" && event.device.status === "revoked" && isMe(event.device.id)) {
          // Said here and not left to a 401: the door of the phones may already be shut.
          closed = true;
          return void wire.ended();
        }
        onEvent(event);
      }, alive);
    } finally {
      clearTimeout(silence);
    }
  };

  const run = async (): Promise<void> => {
    while (!closed) {
      await once().catch(() => undefined);
      if (closed) break;
      onLink("off");
      await pause(wait);
      wait = Math.min(wait * 2, LAST_WAIT_MS);
    }
  };
  document.addEventListener("visibilitychange", again);
  window.addEventListener("online", again);
  void run();
  return () => {
    closed = true;
    request?.abort();
    wake?.();
    document.removeEventListener("visibilitychange", again);
    window.removeEventListener("online", again);
  };
}

/** `fetch` does not say how much has left: only this older way does. */
function upload(wire: Wire, file: File, onProgress?: (part: number) => void, stop?: AbortSignal): ReturnType<CocoonClient["upload"]> {
  return new Promise((done, refused) => {
    const request = new XMLHttpRequest();
    request.open("POST", wire.address("/api/uploads", { name: file.name }));
    for (const [name, value] of Object.entries({ ...wire.bearer(), "content-type": "application/octet-stream" })) request.setRequestHeader(name, value);
    request.upload.onprogress = (event) => { if (event.lengthComputable && event.total) onProgress?.(event.loaded / event.total); };
    request.onerror = () => refused(offline());
    request.onabort = () => refused(offline());
    request.onload = () => {
      const body = parse(request.responseText);
      if (request.status < 200 || request.status >= 300) return refused(wire.failed(request.status, body));
      onProgress?.(1);
      done(body as { uploadId: string; name: string; size: number });
    };
    stop?.addEventListener("abort", () => request.abort(), { once: true });
    request.send(file);
  });
}

/** The sound goes as it is: no JSON around it. */
async function sendWav<T>(wire: Wire, path: string, query: Record<string, string | undefined>, wav: Blob, signal?: AbortSignal): Promise<T> {
  const response = await fetch(wire.address(path, query), {
    method: "POST", headers: { ...wire.bearer(), "content-type": "audio/wav" }, body: wav, cache: "no-store", signal,
  }).catch(() => {
    throw offline();
  });
  const body = parse(await response.text().catch(() => ""));
  if (!response.ok) throw wire.failed(response.status, body);
  return body as T;
}

/** The choices leave one after the other: one that never ends would hold those made after it. */
const SETTINGS_MS = 8000;

/** The gateway by HTTP: one line for one route of `gateway.ts`. */
export function createHttpClient(options: HttpOptions): CocoonClient {
  const wire = createWire(options);
  let myId: string | null = null;
  const { get, post, put, patch, remove } = wire;
  const id = encodeURIComponent;
  const session = (one: string) => `/api/sessions/${id(one)}`;
  const doc = (one: string) => `/api/docs/${id(one)}`;
  const connector = (one: string) => `/api/connectors/${id(one)}`;
  const plugin = (one: string) => `/api/plugins/${id(one)}`;
  const recording = (one: string) => `/api/recordings/${id(one)}`;

  return {
    hello: (key, kind, name) => post("/api/hello", { key, kind, name }),
    ask: (kind, name) => post("/api/devices/ask", { kind, name }),
    askState: (one, secret) => post(`/api/devices/ask/${id(one)}`, { secret }),
    state: async () => {
      const state = await get<AppState>("/api/state");
      myId = state.me.deviceId;
      return state;
    },
    events: (onEvent, onLink, onGap) => follow(wire, (id) => id === myId, onEvent, onLink, onGap),

    sessions: (q) => get("/api/sessions", { q }),
    createSession: (title, how) => post("/api/sessions", { title, ...how }),
    session: (one) => get(session(one)),
    patchSession: (one, values) => patch(session(one), values),
    deleteSession: (one) => remove(session(one)),
    deleteAllSessions: () => remove("/api/sessions"),
    copies: () => get("/api/replaced"),
    deleteCopies: () => remove("/api/replaced"),
    send: (one, input) => post(`${session(one)}/messages`, input),
    stop: (one) => post(`/api/messages/${id(one)}/stop`),
    retry: (one) => post(`/api/messages/${id(one)}/retry`),

    undoRemembered: (one) => post(`/api/messages/${id(one)}/remembered/undo`),
    answerOffer: (one, answer) => post(`/api/messages/${id(one)}/offer`, { answer }),
    memory: () => get("/api/memory"),
    changeMemory: (one, text) => patch(`/api/memory/${id(one)}`, { text }),
    deleteMemory: (one) => remove(`/api/memory/${id(one)}`),
    deleteAllMemory: () => remove("/api/memory"),
    memoryReview: () => get<{ review: MemoryReview | null }>("/api/memory/review").then(({ review }) => review),
    undoMemoryReview: (one) => post(`/api/memory/review/${id(one)}/undo`),
    seenMemory: (ids) => post("/api/memory/seen", { ids }),

    openDoc: (one, input) => post(`${session(one)}/docs`, input),
    doc: (one) => get(doc(one)),
    closeDoc: (one, sessionId) => remove(doc(one), { session: sessionId }),
    applyOps: (one, baseRevision, ops, step) => post<CanvasDoc>(`${doc(one)}/ops`, { baseRevision, ops, ...(typeof step === "string" ? { join: step } : step ? { step } : {}) }),
    undo: (one) => post(`${doc(one)}/undo`),
    redo: (one) => post(`${doc(one)}/redo`),
    settle: (one, setId, choice) => post(`${doc(one)}/changes/${id(setId)}`, choice),
    save: (one, input) => post(`${doc(one)}/save`, input),
    async download(one, format, marked) {
      const response = await wire.call("GET", `${doc(one)}/download`, undefined, { format, marked });
      const blob = await response.blob().catch(() => { throw offline(); });
      giveFile(blob, fileNameOf(response.headers.get("content-disposition"), `document.${format}`));
      return warningsOf(response.headers.get("x-cocoon-warnings"));
    },
    history: (one) => get(`${doc(one)}/history`),
    restore: (one, entryId) => post(`${doc(one)}/restore`, { entryId }),
    sourceUrl: (one) => wire.url(`${doc(one)}/source`),
    assetUrl: (one, assetId) => wire.url(`${doc(one)}/assets/${id(assetId)}`),
    sendWordDoc: (input) => post("/api/docs/word", input),
    upload: (file, onProgress, stop) => upload(wire, file, onProgress, stop),

    decide: (one, approved, reason) => post(`/api/approvals/${id(one)}`, { approved, reason }),

    pick: (kind) => post("/api/grants", { kind }),
    grantPath: (path, kind) => post("/api/grants/path", { path, kind }),
    revokeGrant: (one) => remove(`/api/grants/${id(one)}`),
    removeApp: (content) => post("/api/app/remove", { content }),
    reveal: (path) => post("/api/reveal", { path }),

    connectors: () => get("/api/connectors"),
    setupConnector: (one, values) => put(`${connector(one)}/setup`, { values }),
    connect: (one) => post(`${connector(one)}/connect`),
    cancelConnect: (one) => post(`${connector(one)}/cancel`),
    disconnect: (one) => post(`${connector(one)}/disconnect`),
    patchConnector: (one, values) => patch(connector(one), values),
    connectorItems: (one, q, kind) => get(`${connector(one)}/items`, { q, kind }),

    plugins: () => get("/api/plugins"),
    installPlugin: (input) => post("/api/plugins", input),
    acceptPlugin: (one) => post(`${plugin(one)}/accept`),
    patchPlugin: (one, values) => patch(plugin(one), values),
    removePlugin: (one) => remove(plugin(one)),

    devices: () => get("/api/devices"),
    pairPhone: (sessionId, docId) => post("/api/devices/pair", { sessionId, docId: docId ?? undefined }),
    endPairing: () => remove("/api/devices/pair"),
    decideDevice: (one, approved) => post(`/api/devices/${id(one)}/decide`, { approved }),
    revokeDevice: (one) => remove(`/api/devices/${id(one)}`),
    word: () => get("/api/word"),
    installWord: (trustCertificate) => post("/api/word/install", { trustCertificate }),
    removeWord: () => post("/api/word/remove"),

    settings: () => get("/api/settings"),
    patchSettings: (values) => patch("/api/settings", values, SETTINGS_MS),
    resetSettings: (keys) => post("/api/settings/reset", { keys }),
    model: () => get("/api/model"),
    warmModel: () => post("/api/model/warm"),
    prepareModel: (upgrade) => post("/api/model/prepare", { upgrade }),
    cancelModel: () => post("/api/model/cancel"),
    rollbackModel: () => post("/api/model/rollback"),
    prepareVoice: () => post("/api/voice/prepare"),
    cancelVoice: () => post("/api/voice/cancel"),
    dictate: (one, part, last, wav, signal) => sendWav(wire, `/api/voice/dictations/${id(one)}`, { part: String(part), last: last ? "1" : undefined }, wav, signal),
    dropDictation: (one) => remove(`/api/voice/dictations/${id(one)}`),
    recordings: (one) => get(`${session(one)}/recordings`),
    createRecording: (one, title) => post(`${session(one)}/recordings`, { title }),
    patchRecording: (one, values) => patch(recording(one), values),
    sendSound: (one, part, wav) => sendWav(wire, `${recording(one)}/sound`, { part: String(part) }, wav),
    deleteSound: (one) => remove(`${recording(one)}/sound`),
    recordingLines: (one, from) => get(`${recording(one)}/lines`, { from: String(from) }),
    typeInRecording: (one, text) => post(`${recording(one)}/typed`, { text }),
    moveRecording: (one, to) => post(`${recording(one)}/${to}`),
    diagnostics: () => get("/api/diagnostics"),
    licences: async () => (await get<{ text: string }>("/api/licences")).text,
  };
}
