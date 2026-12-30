// Fake services and raw sockets for http.test.mjs.
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { load } from "./_dist.mjs";

const { GatewayError } = await load("gateway/ports.js");

export const DESK = "desk-token-0123456789abcdef";
export const WEB = "browser-token-0123456789abcdef";
export const PHONE = "phone-token-0123456789abcdef";
export const ONE_DOC = "onedoc-token-0123456789abcdef";
export const WAITING = "waiting-token-0123456789abcdef";

export const device = (id, kind, scope) => ({ id, kind, name: id, status: "offline", code: "1234", scope, createdAt: "", lastSeenAt: "", expiresAt: null });
export const everything = { sessionId: null, docId: null, canEdit: true, canApprove: true };
const onPhone = (sessionId, docId) => ({ sessionId, docId, canEdit: true, canApprove: false });
export const doc = (id, more = {}) => ({ id, title: id, revision: 3, sourcePath: `/Users/me/${id}.docx`, savedPath: null, content: { kind: "text", blocks: [] }, ...more });
export const summary = (id, docs) => ({ id, title: id, activeDocId: docs[0] ?? null, docs: docs.map((d) => ({ id: d, title: d, sourcePath: `/Users/me/${d}.docx` })) });
/** The step that says which lines of the memory were followed. */
export const followed = { id: "st_1", kind: "read", label: { en: "Followed your memory", fr: "Mémoire suivie" }, detail: "REMEMBERED", status: "done", startedAt: "" };
const said = (id, role, text, more = {}) => ({ id, sessionId: "s_1", role, text, status: "done", steps: [], citations: [], attachments: [], ...more });
const cited = [{ sourcePath: "/Users/me/lease.docx", fileName: "lease.docx", location: "page 1", excerpt: "" }, { sourcePath: "doc:doc_1", fileName: "doc_1", location: "", excerpt: "" }];
const [lease, draft] = cited;
/** The lease on the computer beside the draft in Cocoon. */
const compared = {
  before: { sourcePath: lease.sourcePath, fileName: lease.fileName }, after: { sourcePath: draft.sourcePath, fileName: draft.fileName }, notes: [],
  differences: [{ id: "d_1", kind: "changed", before: "Rent: 900", after: "Rent: 950", from: lease, to: draft }, { id: "d_2", kind: "removed", before: "No pets.", after: "", from: lease }],
};
/** The same, once the lease is the newer one. */
const turned = { before: compared.after, after: compared.before, notes: [], differences: [{ id: "d_1", kind: "changed", before: "Rent: 950", after: "Rent: 900", from: draft, to: lease }] };
/** One conversation on three things: doc_1, doc_2, and no document at all. */
export const TALK = [
  said("m_1", "user", "ask ONE", { attachments: [{ kind: "file", path: "/Users/me/tax.pdf", name: "tax.pdf" }, { kind: "upload", uploadId: "u_1", name: "b" }] }), said("m_one", "assistant", "said ONE", { docId: "doc_1", citations: cited, compared, used: [{ id: "mem_1", text: "REMEMBERED", createdAt: "" }], steps: [followed], offer: { id: "of_1", text: "REMEMBERED?" }, forgotten: { id: "mem_2", text: "REMEMBERED once", createdAt: "", session: { id: "s_9", title: "REMEMBERED there" } } }),
  said("m_ask", "user", "ask TWO"), said("m_two", "assistant", "said TWO", { docId: "doc_2" }),
  said("m_plain", "user", "ask NOTHING"), said("m_none", "assistant", "said NOTHING"),
  said("m_mine", "user", "ask from the phone", { docId: "doc_1" }), said("m_last", "assistant", "said to the phone", { docId: "doc_1", compared: turned }),
  said("m_doubt", "user", "a change of ONE"), said("m_reply", "assistant", "said NOTHING of it"), said("m_change", "assistant", "changed ONE", { docId: "doc_1" }),
];
export const SETTINGS = {
  locale: "fr", theme: "dark", textSize: "large", tone: "formal", shortcuts: { send: "Mod+Enter" }, exportStyle: "marked",
  letterhead: { name: "PRIVATE", signature: "PRIVATE" }, terminology: [{ use: "PRIVATE", insteadOf: "x" }], saveFolder: "/PRIVATE",
};
/** A blank filled with the lease of the computer, another with the draft in Cocoon, and one the person asked for. */
export const changeSet = (id, docId) => ({ id, docId, changes: [
  { id: "c_1", op: { op: "set_title", title: "Ana" }, before: "Name:", after: "Name: Ana", sources: cited },
  { id: "c_2", op: { op: "set_cells", sheetId: "sh", cells: [{ row: 1, col: 1, cell: null }, { row: 1, col: 2, cell: { value: 5, from: cited[0] } }] }, before: "a", after: "b" },
] });
export const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Every call is noted, so that a refused request can be shown to have reached nothing. */
export function fakes() {
  const calls = [];
  const note = (name, value) => (...args) => {
    calls.push([name, ...args]);
    return typeof value === "function" ? value(...args) : value;
  };
  const group = (name, answers) => Object.fromEntries(Object.entries(answers).map(([key, value]) => [key, note(`${name}.${key}`, value)]));
  const listeners = new Set();
  const people = new Map([
    [DESK, device("d_desk", "desktop", everything)],
    [WEB, device("d_web", "browser", everything)],
    [PHONE, device("d_phone", "phone", onPhone("s_1", null))],
    [ONE_DOC, device("d_one", "phone", onPhone("s_1", "doc_1"))],
    [WAITING, { ...device("d_wait", "phone", onPhone("", null)), status: "waiting" }],
  ]);
  const home = { doc_1: "s_1", doc_2: "s_1", doc_9: "s_2" };
  const all = [summary("s_1", ["doc_2", "doc_1"]), summary("s_2", ["doc_9"])];
  const find = (id) => all.find((session) => session.id === id);
  const same = (id) => doc(id);
  const services = {
    version: "1.2.3",
    bus: { emit: (event) => [...listeners].forEach((l) => l(event)), on: (l) => (listeners.add(l), () => listeners.delete(l)) },
    settings: group("settings", { get: SETTINGS, patch: (v) => v, reset: (keys) => ({ keys }) }),
    grants: group("grants", { list: [{ id: "g_1", path: "/PRIVATE" }], grant: (p, kind) => ({ id: "g_2", path: p, kind }), revoke: undefined, assert: (p) => p }),
    sessions: {
      ...group("sessions", {
        list: all,
        create: (input) => ({ ...summary("s_3", []), ...input }),
        get: (id) => ({ ...find(id), messages: id === "s_1" ? TALK : [], approvals: id === "s_1" ? [{ id: "a_one", messageId: "m_one" }, { id: "a_two", messageId: "m_two" }] : [], changeSets: [changeSet("c1", "doc_1"), changeSet("c2", "doc_2")] }),
        patch: (id, values) => ({ ...find(id), ...values }),
        remove: undefined,
        removeAll: undefined,
      }),
      getMessage(id) {
        const found = [...TALK, { ...TALK[0], id: "m_2", sessionId: "s_2" }].find((message) => message.id === id);
        if (!found) throw new GatewayError("not_found", { en: "Gone.", fr: "Disparu." });
        return found;
      },
      sessionOfDoc: (id) => home[id] ?? null,
    },
    docs: group("docs", {
      open: () => doc("doc_1"),
      start: () => doc("doc_1"),
      fromWord: () => doc("doc_1"),
      get: same,
      close: undefined,
      apply(id, base) {
        if (base !== 3) throw new GatewayError("stale", { en: "Changed since.", fr: "Modifié depuis." }, doc(id));
        return doc(id, { revision: 4 });
      },
      undo: same,
      redo: same,
      settle: (id) => ({ doc: doc(id), changeSet: changeSet("c1", id) }),
      save: (id) => ({ receipt: {}, fileName: "a.docx", doc: doc(id) }),
      download: (_id, format) => ({ bytes: Buffer.from("PK"), mime: "application/zip", fileName: 'Été "1"\r\n(a/b).docx', warnings: format === "txt" ? [{ en: "No image.", fr: "L’image\r\nmanque." }] : [] }),
      history: () => [{ id: "h_rev", kind: "revision" }, { id: "h_file", kind: "file" }],
      restore: same,
      source: () => ({ bytes: Buffer.from("%PDF"), mime: "application/pdf" }),
      asset: () => ({ bytes: Buffer.from("x"), mime: "text/html\r\nX-Bad: 1" }),
      putUpload: (name, bytes) => ({ uploadId: "u_1", name, size: bytes.length }),
    }),
    files: group("files", { copies: { files: 2, bytes: 5000 }, deleteCopies: { files: 0, bytes: 0 } }),
    memory: {
      ...group("memory", { list: [{ id: "mem_1", text: "REMEMBERED" }], change: (id, text) => ({ id, text }), remove: undefined, clear: undefined, seen: undefined, undo: (id) => TALK.find((message) => message.id === id), answer: (id) => TALK.find((message) => message.id === id) }),
      // Off for phones. A test turns it on.
      open: ({ device: { kind } }) => (kind === "phone" ? "phone" : "open"),
    },
    engine: group("engine", { send: {}, stop: (id) => TALK.find((message) => message.id === id), retry: {}, warm: undefined }),
    approvals: group("approvals", { decide: {} }),
    connectors: group("connectors", { list: [{ id: "browser", account: "PRIVATE" }], setup: {}, connect: {}, cancel: {}, disconnect: {}, patch: {}, items: [] }),
    plugins: group("plugins", { list: [{ id: "p", settingsValues: { key: "PRIVATE" } }], install: {}, accept: {}, patch: {}, remove: undefined }),
    devices: {
      ...group("devices", {
        hello(key) {
          if (key !== "right") throw new GatewayError("not_signed_in", { en: "Old key.", fr: "Ancienne clé." });
          return { token: DESK };
        },
        ask: { id: "a_1", secret: "s", code: "1234" },
        askState: { status: "waiting" },
        pair: {},
        endPairing: undefined,
        decide: {},
        revoke: undefined,
        seen: undefined,
      }),
      list: () => [...people.values()],
      authenticate: (token) => people.get(token) ?? null,
      allows(scope, target) {
        if ((target.write && !scope.canEdit) || (target.approve && !scope.canApprove)) return false;
        if (scope.sessionId === null) return true;
        if (scope.sessionId === "" || target.admin || target.sessionId !== scope.sessionId) return false;
        return target.docId === undefined || scope.docId === null || target.docId === scope.docId;
      },
    },
    word: group("word", { status: {}, install: {}, remove: {} }),
    system: {
      ...group("system", {
        prepareModel: undefined,
        cancelModel: {},
        rollbackModel: {},
        diagnostics() {
          throw new Error("secret /Users/me/file at Object.<anonymous>");
        },
      }),
      model: () => ({ ready: true }),
      licences: () => "MIT",
      examples: () => [{ id: "e" }],
    },
    voice: { ...group("voice", { status: null, prepare: undefined, cancel: {}, remove: {}, dictate: "Bonjour", drop: undefined }),
      recordings: group("recordings", { of: [], get: {}, begin: {}, patch: {}, remove: undefined, add: {}, sound: Buffer.from("RIFF"), dropSound: {}, lines: { lines: [], total: 0 }, type: {}, pause: {}, resume: {}, finish: {} }) },
    host: { abilities: () => ({ nativePicker: true, pdf: true, reveal: true, removal: ["keep", "delete"] }), ...group("host", { pick: ["/a/b"], reveal: undefined, remove: undefined }) },
  };
  return { services, calls, people, listeners };
}

export const freePort = () =>
  new Promise((resolve) => {
    const probe = net.createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

/** One raw request, so that Host and Origin are exactly what the test says. */
export function ask(port, method, target, { token = DESK, json, bytes, headers = {}, tls = false } = {}) {
  const payload = json === undefined ? bytes : Buffer.from(JSON.stringify(json));
  return new Promise((resolve, reject) => {
    const req = (tls ? https : http).request(
      {
        host: "127.0.0.1", port, method, path: target, agent: false, rejectUnauthorized: false,
        headers: {
          ...(tls ? { Host: `localhost:${port}` } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(json === undefined ? {} : { "Content-Type": "application/json" }),
          ...(payload ? { "Content-Length": payload.length } : {}),
          ...headers,
        },
      },
      (res) => {
        const parts = [];
        res.on("data", (part) => parts.push(part));
        res.on("end", () => {
          const text = Buffer.concat(parts).toString();
          const isJson = res.headers["content-type"]?.startsWith("application/json");
          resolve({ status: res.statusCode, headers: res.headers, text, body: isJson && text ? JSON.parse(text) : null });
        });
      },
    );
    req.on("error", reject);
    req.end(payload);
  });
}

/** An open event stream. `until` waits for an event that fits. */
export function listen(port, token) {
  const events = [];
  return new Promise((resolve, reject) => {
    const req = http.get({ host: "127.0.0.1", port, path: "/api/events", agent: false, headers: { Authorization: `Bearer ${token}` } }, (res) => {
      let text = "";
      const closed = new Promise((done) => res.on("close", done));
      res.on("error", () => {});
      res.on("data", (part) => {
        text += part;
        for (let end; (end = text.indexOf("\n\n")) >= 0; text = text.slice(end + 2)) events.push(JSON.parse(text.slice(6, end)));
      });
      const until = async (fits) => {
        for (let i = 0; i < 300; i += 1) {
          const found = events.find(fits);
          if (found) return found;
          await pause(10);
        }
        throw new Error("no such event");
      };
      resolve({ res, events, until, closed, end: () => req.destroy() });
    });
    req.on("error", reject);
  });
}
