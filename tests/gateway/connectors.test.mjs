// The accounts against a false Google and a false Microsoft on this computer. Nothing goes out.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer, get as httpGet } from "node:http";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { load } from "./_dist.mjs";

const { createConnectors } = await load("gateway/connectors/index.js");
const { approvalFacts } = await load("gateway/connectors/approval.js");
const { capText, buildMime } = await load("gateway/connectors/text.js");
const { createHttp } = await load("gateway/connectors/http.js");

const G = "google_workspace";
const M = "microsoft_365";
const GOOGLE_SETUP = { clientId: "test-client-1234.apps.googleusercontent.com", clientSecret: "test_setup_value" };
const MS_SETUP = { clientId: "00000000-1111-2222-3333-444444444444" };
const signal = () => new AbortController().signal;
const b64 = (value) => Buffer.from(value).toString("base64url");
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(test) {
  for (let i = 0; i < 300; i += 1) {
    if (test()) return;
    await wait(10);
  }
  throw new Error("waited too long");
}

let base;
let world;
const freshWorld = () => ({
  requests: [], device: "pending", interval: 0, deviceLife: 900, tokenLife: 3600, refresh: "ok", refreshes: 0, live: new Set(), count: 0,
  sent: [], uploads: [], revoked: [], sendMode: "ok", grant: null, scope: "", challenge: "", hang: false, redirect: "", revokeStatus: 200,
});

function issue(scope) {
  world.count += 1;
  const token = `access-${world.count}`;
  world.live.add(token);
  return { access_token: token, refresh_token: `refresh-${world.count}`, expires_in: world.tokenLife, scope: world.grant ?? scope };
}

const server = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks);
  const url = new URL(req.url, base);
  const path = decodeURIComponent(url.pathname);
  world.requests.push({ method: req.method, path, query: url.searchParams, headers: req.headers });
  const json = (status, value) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(value));
  };
  const fields = new URLSearchParams(body.toString());

  if (path === "/google/token" || path.endsWith("/oauth2/v2.0/token")) {
    if (fields.get("grant_type") === "refresh_token") {
      world.refreshes += 1;
      await wait(20);
      return world.refresh === "ok" ? json(200, issue(world.scope)) : json(world.refresh === "down" ? 503 : 400, { error: "invalid_grant", detail: "SECRET-DETAIL" });
    }
    if (fields.get("grant_type") === "authorization_code") {
      const proof = createHash("sha256").update(fields.get("code_verifier")).digest("base64url");
      if (fields.get("code") !== "good-code" || proof !== world.challenge || fields.get("client_secret") !== GOOGLE_SETUP.clientSecret) return json(400, { error: "invalid_grant" });
      return json(200, issue(world.scope));
    }
    if (world.device === "pending") return json(400, { error: "authorization_pending" });
    if (world.device === "declined") return json(400, { error: "authorization_declined" });
    return json(200, issue(world.scope));
  }
  if (path.endsWith("/devicecode")) {
    if (world.device === "unknown") return json(400, { error: "unauthorized_client" });
    world.scope = fields.get("scope");
    return json(200, { device_code: "dev", user_code: "ABCD-1234", verification_uri: world.page ?? "https://microsoft.com/devicelogin", expires_in: world.deviceLife, interval: world.interval });
  }
  if (path === "/google/revoke") {
    world.revoked.push(fields.get("token"));
    return json(world.revokeStatus, {});
  }

  if (!world.live.has((req.headers.authorization ?? "").replace("Bearer ", ""))) return json(401, { error: "x" });
  if (world.hang) return undefined;
  if (path === "/google/userinfo") return json(200, { email: "marie@exemple.ca" });
  if (path === "/graph/me") return json(200, { mail: "jean@exemple.ca" });

  if (path === "/gmail/users/me/messages/send" || path === "/graph/me/sendMail") {
    world.sent.push(JSON.parse(body.toString()));
    if (world.sendMode === "cut") return req.socket.destroy();
    if (world.sendMode === "500") return json(500, {});
    if (world.sendMode === "400") return json(400, { error: "SECRET-DETAIL" });
    if (path.startsWith("/gmail")) return json(200, { id: "s" });
    res.writeHead(202);
    return res.end();
  }
  if (path === "/upload/files" || req.method === "PUT") {
    world.uploads.push({ path, body });
    return json(200, { id: "f" });
  }
  if (path === "/gmail/users/me/messages") return json(200, { messages: [{ id: "m1" }] });
  if (path === "/gmail/users/me/messages/m1") {
    const headers = [{ name: "Subject", value: "Budget" }, { name: "From", value: "Paul <paul@exemple.ca>" }];
    const parts = [{ mimeType: "text/plain", body: { data: b64("Le budget est de 1 200 $.") } }, { mimeType: "application/pdf", filename: "plan.pdf", body: {} }];
    return json(200, { internalDate: String(Date.now() - 1000), payload: { headers, parts } });
  }
  if (path === "/drive/files") return json(200, { files: [{ id: "d1", name: "Notes", modifiedTime: "2026-01-02T00:00:00Z" }] });
  if (path === "/drive/files/d1") return json(200, { name: "Notes", mimeType: "application/vnd.google-apps.document", modifiedTime: "2026-01-02T00:00:00Z" });
  if (path === "/drive/files/d1/export") return res.end("x".repeat(400_000));
  if (path === "/drive/files/d2") return json(200, { name: "Plan.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
  if (path === "/calendar/calendars/primary/events") return json(200, { items: Array.from({ length: 30 }, (_, i) => ({ id: `e${i}`, summary: `Réunion ${i}`, start: { date: "2026-02-01" } })) });
  if (path === "/calendar/calendars/primary/events/e1") return json(200, { summary: "Réunion", start: { date: "2026-02-01" }, end: { date: "2026-02-02" }, location: "Québec" });
  if (path === "/graph/me/messages") return json(200, { value: [{ id: "A=1", subject: "Contrat", from: { emailAddress: { address: "a@b.ca" } }, receivedDateTime: "2026-01-01T00:00:00Z" }] });
  if (path === "/graph/me/messages/A=1") return json(200, { subject: "Contrat", body: { contentType: "html", content: "<style>x</style><p>Bonjour&nbsp;Zoé</p>" }, hasAttachments: true });
  if (path.startsWith("/graph/me/drive/root/search")) return json(200, { value: [{ id: "f1", name: "l'été.txt", file: {} }, { id: "folder", name: "Dossier" }] });
  if (path === "/graph/me/drive/items/f1") return json(200, { name: "note.txt", file: { mimeType: "text/plain" } });
  if (path === "/graph/me/drive/items/f1/content") {
    res.writeHead(302, { location: world.redirect || `${base}/graph/raw` });
    return res.end();
  }
  if (path === "/graph/raw") return res.end("Contenu de la note");
  if (path === "/graph/me/calendarView") return json(200, { value: [{ id: "v1", subject: "Dîner", start: { dateTime: "2026-01-05T12:00:00.0000000" } }, { id: "v2", subject: "Budget annuel" }] });
  return json(404, {});
});

let connectors;
let events;
let opened;
let records;
let approvals;
let locale;

function make(limits = {}) {
  return createConnectors({
    vault: { read: (name) => structuredClone(records.get(name) ?? null), write: (name, value) => void records.set(name, structuredClone(value)) },
    bus: { emit: (event) => events.push(structuredClone(event)), on: () => () => {} },
    host: { openExternal: async (url) => void opened.push(url) },
    approvals: { get: (id) => approvals.get(id) ?? null },
    settings: { get: () => ({ locale }) },
    endpoints: {
      google: { auth: `${base}/google/auth`, token: `${base}/google/token`, revoke: `${base}/google/revoke`, userinfo: `${base}/google/userinfo`, gmail: `${base}/gmail`, drive: `${base}/drive`, upload: `${base}/upload`, calendar: `${base}/calendar` },
      microsoft: { login: `${base}/login`, graph: `${base}/graph` },
    },
    limits: { minPollMs: 10, requestMs: 15_000, sendMs: 15_000, ...limits },
    browser: { items: async (q) => [{ id: q, connectorId: "browser", kind: "page", title: q, subtitle: "" }], read: async (url) => ({ text: "page", title: "Titre", url }) },
  });
}

const one = (id) => connectors.list().find((connector) => connector.id === id);
const visit = (url) =>
  new Promise((resolve, reject) => {
    httpGet(url, (res) => {
      res.resume();
      res.on("end", () => resolve(res.statusCode));
    }).on("error", reject);
  });

/** What the page of Google does once the person has answered. */
async function answerGoogle(url, values = {}) {
  const page = new URL(url);
  world.scope = page.searchParams.get("scope");
  world.challenge = page.searchParams.get("code_challenge");
  const back = new URL(page.searchParams.get("redirect_uri"));
  back.search = new URLSearchParams({ state: page.searchParams.get("state"), code: "good-code", ...values }).toString();
  return visit(back);
}

async function onGoogle({ write = false } = {}) {
  connectors.setup(G, GOOGLE_SETUP);
  if (write) connectors.patch(G, { readOnly: false });
  const { signIn } = await connectors.connect(G);
  await answerGoogle(signIn.url);
  await until(() => one(G).state !== "signing_in");
  assert.equal(one(G).state, "on");
}
async function onMicrosoft({ write = false } = {}) {
  connectors.setup(M, MS_SETUP);
  if (write) connectors.patch(M, { readOnly: false });
  world.device = "ok";
  await connectors.connect(M);
  await until(() => one(M).state !== "signing_in");
  assert.equal(one(M).state, "on");
}

const MAIL = { to: ["zoe@exemple.ca"], subject: "Été", body: "Bonjour Zoé" };
function approve(connectorId, action = "send_email", payload = MAIL, values = {}) {
  const id = `a${approvals.size}`;
  approvals.set(id, { id, connectorId, actionType: action, status: "approved", payloadPreview: "", facts: approvalFacts(action, payload), ...values });
  return { connectorId, approvalId: id, action, payload };
}

before(async () => {
  world = freshWorld();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.closeAllConnections();
  server.close();
});
beforeEach(() => {
  world = freshWorld();
  events = [];
  opened = [];
  records = new Map();
  approvals = new Map();
  locale = "en";
  connectors = make();
});
afterEach(() => connectors.dispose());

describe("setup", () => {
  it("shows what is filled, never its value", () => {
    assert.equal(one(G).state, "needs_setup");
    const connector = connectors.setup(G, GOOGLE_SETUP);
    assert.equal(connector.state, "off");
    assert.ok(connector.setup.every((field) => field.filled));
    assert.ok(!JSON.stringify([connectors.list(), events]).includes(GOOGLE_SETUP.clientSecret));
  });
  it("refuses a value that does not look right, an unknown one and an unknown connection", () => {
    assert.throws(() => connectors.setup(M, { clientId: "nope" }), { code: "bad_request" });
    assert.throws(() => connectors.setup(M, { ...MS_SETUP, tenant: "../x" }), { code: "bad_request" });
    assert.throws(() => connectors.setup(M, { other: "x" }), { code: "bad_request" });
    assert.throws(() => connectors.setup("constructor", {}), { code: "not_found" });
  });
  it("does not sign in before it is filled", async () => {
    await assert.rejects(connectors.connect(M), { code: "bad_request" });
  });
  it("new values forget the account, the same ones keep it", async () => {
    await onMicrosoft();
    assert.equal(connectors.setup(M, MS_SETUP).state, "on");
    assert.equal(connectors.setup(M, { ...MS_SETUP, tenant: "organizations" }).state, "off");
  });
});

describe("sign-in with Google", () => {
  it("opens the page, checks PKCE and gives the account, read only", async () => {
    await onGoogle();
    const asked = new URL(opened[0]).searchParams;
    assert.equal(asked.get("code_challenge_method"), "S256");
    assert.match(asked.get("redirect_uri"), /^http:\/\/127\.0\.0\.1:\d+$/);
    assert.ok(!/gmail\.send|drive\.file/.test(asked.get("scope")));
    assert.equal(one(G).account, "marie@exemple.ca");
    assert.equal(one(G).signIn, undefined);
    assert.ok(!JSON.stringify([events, connectors.list()]).match(/access-\d|refresh-\d/));
  });
  it("ignores an answer with a wrong state, then accepts the right one", async () => {
    connectors.setup(G, GOOGLE_SETUP);
    const { signIn } = await connectors.connect(G);
    assert.equal(await answerGoogle(signIn.url, { state: "wrong" }), 400);
    assert.equal(one(G).state, "signing_in");
    assert.equal(await answerGoogle(signIn.url), 200);
    await until(() => one(G).state === "on");
  });
  it("says that the access was refused", async () => {
    connectors.setup(G, GOOGLE_SETUP);
    const { signIn } = await connectors.connect(G);
    await answerGoogle(signIn.url, { code: "", error: "access_denied" });
    await until(() => one(G).state === "failed");
    assert.match(one(G).error.fr, /refusé/);
  });
  it("closes after its delay, and on cancel", async () => {
    await connectors.dispose();
    connectors = make({ signInMs: 50 });
    connectors.setup(G, GOOGLE_SETUP);
    await connectors.connect(G);
    await until(() => one(G).state === "failed");
    assert.match(one(G).error.en, /Time ran out/);
    const { signIn } = await connectors.connect(G);
    assert.equal(connectors.cancel(G).state, "off");
    await wait(20);
    await assert.rejects(answerGoogle(signIn.url));
    assert.equal(one(G).state, "off");
  });
  it("turns off what was not ticked on the page", async () => {
    world.grant = "openid email https://www.googleapis.com/auth/gmail.readonly";
    await onGoogle();
    assert.deepEqual(one(G).capabilities.filter((c) => c.enabled && c.access === "read").map((c) => c.id), ["read_mail"]);
  });
});

describe("sign-in with Microsoft", () => {
  it("shows the code, waits, then is on", async () => {
    connectors.setup(M, MS_SETUP);
    const connector = await connectors.connect(M);
    assert.equal(connector.state, "signing_in");
    assert.equal(connector.signIn.code, "ABCD-1234");
    assert.equal(world.requests[0].path, "/login/common/oauth2/v2.0/devicecode");
    assert.ok(!/Send|ReadWrite/.test(world.scope));
    await wait(50);
    assert.equal(one(M).state, "signing_in");
    world.device = "ok";
    await until(() => one(M).state === "on");
    assert.equal(one(M).account, "jean@exemple.ca");
  });
  it("says declined, too late and wrong setup", async () => {
    connectors.setup(M, MS_SETUP);
    world.device = "declined";
    await connectors.connect(M);
    await until(() => one(M).state === "failed");
    assert.match(one(M).error.en, /refused/);
    world.device = "pending";
    world.deviceLife = 0.05;
    await connectors.connect(M);
    await until(() => one(M).state === "failed");
    assert.match(one(M).error.en, /Time ran out/);
    world.device = "unknown";
    assert.match((await connectors.connect(M)).error.en, /setup values/);
  });
  it("does not show a sign-in page of another site", async () => {
    connectors.setup(M, MS_SETUP);
    world.page = "https://microsoft.com.example.org/devicelogin";
    assert.equal((await connectors.connect(M)).state, "failed");
  });
  it("cancel during the sign-in leaves nothing", async () => {
    connectors.setup(M, MS_SETUP);
    await connectors.connect(M);
    connectors.cancel(M);
    world.device = "ok";
    await wait(50);
    assert.equal(one(M).state, "off");
  });
});

describe("tokens", () => {
  it("refreshes once for several requests", async () => {
    await onGoogle();
    records.get(`connectors/${G}`).tokens.expiresAt = Date.now() + 1000;
    await Promise.all([connectors.items(G, "a"), connectors.items(G, "b")]);
    assert.equal(world.refreshes, 1);
  });
  it("refreshes when the account says that the token is too old", async () => {
    await onMicrosoft();
    world.live.clear();
    assert.ok((await connectors.items(M, "")).length > 0);
    assert.equal(world.refreshes, 1);
  });
  it("a refused refresh asks to sign in again and hides the details", async () => {
    await onGoogle();
    world.live.clear();
    world.refresh = "refused";
    await assert.rejects(connectors.items(G, ""), (error) => error.code === "connector_off" && !JSON.stringify(error).includes("SECRET"));
    assert.equal(one(G).state, "expired");
    assert.ok(one(G).error.fr);
    assert.equal(records.get(`connectors/${G}`).tokens, null);
  });
  it("a provider that is down does not end the session", async () => {
    await onGoogle();
    world.live.clear();
    world.refresh = "down";
    await assert.rejects(connectors.items(G, ""), { code: "busy" });
    assert.equal(one(G).state, "on");
  });
  it("a refresh that ends after a disconnect brings nothing back", async () => {
    await onMicrosoft();
    world.live.clear();
    const search = connectors.items(M, "");
    const refused = assert.rejects(search, { code: "connector_off" });
    await until(() => world.refreshes === 1);
    await connectors.disconnect(M);
    await refused;
    assert.equal(records.get(`connectors/${M}`).tokens, null);
  });
});

describe("search and read", () => {
  it("finds mails, files and events, 25 at most", async () => {
    await onGoogle();
    const all = await connectors.items(G, "l'été");
    assert.deepEqual(new Set(all.map((item) => item.kind)), new Set(["email", "file", "event"]));
    assert.ok(all.length <= 25);
    assert.equal((await connectors.items(G, "", "event")).length, 25);
    assert.ok(world.requests.find((r) => r.path === "/drive/files").query.get("q").includes("l\\'été"));
    assert.ok(one(G).lastUsedAt);
    await onMicrosoft();
    const found = await connectors.items(M, "budget");
    assert.deepEqual(found.filter((item) => item.kind === "event").map((item) => item.title), ["Budget annuel"]);
    assert.ok(!found.some((item) => item.title === "Dossier"));
  });
  it("reads a mail, an event and a document with its place", async () => {
    await onGoogle();
    const read = (itemId) => connectors.read({ kind: "connector", connectorId: G, name: "x", itemId }, signal());
    const mail = await read("email:m1");
    assert.match(mail.text, /1 200 \$/);
    assert.match(mail.text, /plan\.pdf/);
    assert.equal(mail.citations[0].fileName, "Budget");
    assert.match((await read("event:e1")).text, /Québec/);
    const doc = await read("file:d1");
    assert.ok(Buffer.byteLength(doc.text) < 201 * 1024);
    assert.match(doc.text, /200 KB/);
    await assert.rejects(read("file:d2"), (error) => error.code === "unsupported" && error.words.fr.includes("Plan.docx"));
    await assert.rejects(read("file:.."), { code: "bad_request" });
    await assert.rejects(read("other:1"), { code: "bad_request" });
  });
  it("reads a search, and follows a file only to a listed host", async () => {
    await onMicrosoft();
    const result = await connectors.read({ kind: "connector", connectorId: M, name: "x", query: "contrat" }, signal());
    assert.match(result.text, /Bonjour\sZoé/);
    assert.match(result.text, /Contenu de la note/);
    world.redirect = "https://example.org/steal";
    await assert.rejects(connectors.read({ kind: "connector", connectorId: M, name: "x", itemId: "file:f1" }, signal()), { code: "not_allowed" });
  });
  it("drops the token when a file is on another host", async () => {
    const seen = [];
    const http = createHttp({
      name: "X", endpoints: ["https://graph.example"], fileHosts: ["*.sharepoint.com"], closing: signal(),
      fetch: async (url, init) => {
        seen.push([String(url), init.headers.authorization]);
        return seen.length === 1 ? new Response(null, { status: 302, headers: { location: "https://a.sharepoint.com/f" } }) : new Response("ok");
      },
    });
    await http.send("https://graph.example/x", { headers: { authorization: "Bearer t" }, timeoutMs: 1000 });
    assert.deepEqual(seen, [["https://graph.example/x", "Bearer t"], ["https://a.sharepoint.com/f", undefined]]);
    await assert.rejects(http.send("https://a.sharepoint.com/f", { timeoutMs: 1000 }), { code: "not_allowed" });
  });
  it("respects what is turned off, on use", async () => {
    await onGoogle();
    connectors.patch(G, { capabilities: { read_mail: false } });
    assert.ok(!(await connectors.items(G, "")).some((item) => item.kind === "email"));
    await assert.rejects(connectors.items(G, "", "email"), { code: "not_allowed" });
    await assert.rejects(connectors.read({ kind: "connector", connectorId: G, name: "x", itemId: "email:m1" }, signal()), { code: "not_allowed" });
    assert.throws(() => connectors.patch(G, { capabilities: { other: true } }), { code: "bad_request" });
  });
  it("says offline when nothing answers, and off when not connected", async () => {
    await assert.rejects(connectors.items(M, ""), { code: "connector_off" });
    await connectors.dispose();
    connectors = make({ requestMs: 200 });
    await onMicrosoft();
    world.hang = true;
    await assert.rejects(connectors.items(M, ""), { code: "offline" });
  });
});

describe("send", () => {
  it("needs a new sign-in when read only is turned off", async () => {
    await onGoogle();
    const changed = connectors.patch(G, { readOnly: false });
    assert.equal(changed.state, "expired");
    assert.match(changed.error.en, /Sign in again/);
    assert.equal(connectors.patch(G, { readOnly: true }).state, "on");
    connectors.patch(G, { readOnly: false });
    const { signIn } = await connectors.connect(G);
    assert.match(new URL(signIn.url).searchParams.get("scope"), /gmail\.send/);
    await answerGoogle(signIn.url);
    await until(() => one(G).state === "on");
  });
  it("sends once with Google", async () => {
    await onGoogle({ write: true });
    locale = "fr";
    const payload = { ...MAIL, attachments: [{ name: "Été.txt", mimeType: "text/plain", contentBase64: Buffer.from("allo").toString("base64") }] };
    const request = approve(G, "send_email", payload);
    assert.equal((await connectors.act(request)).resultText, "Courriel envoyé à zoe@exemple.ca.");
    const mime = Buffer.from(world.sent[0].raw, "base64url").toString();
    assert.match(mime, /^To: zoe@exemple\.ca\r\nSubject: =\?UTF-8\?B\?/);
    assert.ok(mime.includes(Buffer.from("Bonjour Zoé").toString("base64")));
    assert.ok(mime.includes("filename*=UTF-8''%C3%89t%C3%A9.txt"));
    await assert.rejects(connectors.act(request), { code: "not_allowed" });
    assert.equal(world.sent.length, 1);
  });
  it("sends once with Microsoft, and adds a file without replacing one", async () => {
    await onMicrosoft({ write: true });
    await connectors.act(approve(M));
    assert.equal(world.sent[0].message.toRecipients[0].emailAddress.address, "zoe@exemple.ca");
    const file = { name: "Rapport été.txt", mimeType: "text/plain", contentBase64: Buffer.from("allo").toString("base64") };
    await connectors.act(approve(M, "upload_file", file));
    assert.equal(world.uploads[0].path, "/graph/me/drive/root:/Rapport été.txt:/content");
    assert.equal(world.requests.at(-1).query.get("@microsoft.graph.conflictBehavior"), "rename");
    const other = { ...file, contentBase64: Buffer.from("autre").toString("base64") };
    await assert.rejects(connectors.act({ ...approve(M, "upload_file", file), payload: other }), { code: "not_allowed" });
  });
  it("refuses without a yes, or when it is not what was approved", async () => {
    await onMicrosoft({ write: true });
    const refused = [
      { ...approve(M), approvalId: "none" },
      approve(M, "send_email", MAIL, { status: "pending" }),
      approve(M, "send_email", MAIL, { status: "denied" }),
      approve(M, "send_email", MAIL, { connectorId: G }),
      approve(M, "send_email", MAIL, { actionType: "upload_file" }),
      { ...approve(M), payload: { ...MAIL, to: ["autre@exemple.ca"] } },
      { ...approve(M), payload: { ...MAIL, bcc: ["autre@exemple.ca"] } },
      { ...approve(M), payload: { ...MAIL, body: "Autre" } },
      { ...approve(M), payload: { ...MAIL, subject: "Autre" } },
    ];
    for (const request of refused) await assert.rejects(connectors.act(request), { code: "not_allowed" });
    for (const bad of [{ ...MAIL, extra: 1 }, { ...MAIL, subject: "a\r\nBcc: x@y.ca" }, { ...MAIL, to: "x" }, { ...MAIL, to: [] }]) {
      await assert.rejects(connectors.act({ ...approve(M), payload: bad }), { code: "bad_request" });
    }
    assert.equal(world.sent.length, 0);
  });
  it("refuses when read only or turned off", async () => {
    await onMicrosoft({ write: true });
    connectors.patch(M, { capabilities: { send_mail: false } });
    await assert.rejects(connectors.act(approve(M)), { code: "not_allowed" });
    connectors.patch(M, { capabilities: { send_mail: true }, readOnly: true });
    await assert.rejects(connectors.act(approve(M)), { code: "not_allowed" });
    assert.equal(world.sent.length, 0);
  });
  it("never sends again when the answer was lost, and says that it is not known", async () => {
    await onMicrosoft({ write: true });
    for (const mode of ["cut", "500"]) {
      world.sent = [];
      world.sendMode = mode;
      const request = approve(M);
      await assert.rejects(connectors.act(request), (error) => /not known/.test(error.words?.en));
      await assert.rejects(connectors.act(request), { code: "not_allowed" });
      assert.equal(world.sent.length, 1);
    }
    world.sendMode = "400";
    await assert.rejects(connectors.act(approve(M)), (error) => error.code === "internal" && !JSON.stringify(error).includes("SECRET"));
  });
});

describe("disconnect", () => {
  it("tells Google and forgets", async () => {
    await onGoogle();
    assert.equal((await connectors.disconnect(G)).state, "off");
    assert.deepEqual(world.revoked, ["refresh-1"]);
    assert.ok(!JSON.stringify([...records]).match(/access-|refresh-|marie/));
    await assert.rejects(connectors.items(G, ""), { code: "connector_off" });
  });
  it("forgets even when Google does not confirm, and says so", async () => {
    await onGoogle();
    world.revokeStatus = 500;
    const connector = await connectors.disconnect(G);
    assert.equal(records.get(`connectors/${G}`).tokens, null);
    assert.equal(connector.state, "off", "the account is gone from this computer, so nothing failed");
    assert.match(connector.error.en, /did not confirm/);
  });
});

describe("web pages", () => {
  it("is on or off, and only reads", async () => {
    await assert.rejects(connectors.items("browser", "exemple.ca"), { code: "connector_off" });
    assert.equal((await connectors.connect("browser")).state, "on");
    assert.equal((await connectors.items("browser", "exemple.ca"))[0].kind, "page");
    const page = await connectors.read({ kind: "connector", connectorId: "browser", name: "x", itemId: "https://exemple.ca" }, signal());
    assert.equal(page.citations[0].sourcePath, "https://exemple.ca");
    assert.throws(() => connectors.patch("browser", { readOnly: false }), { code: "unsupported" });
    connectors.patch("browser", { capabilities: { read_pages: false } });
    await assert.rejects(connectors.items("browser", "exemple.ca"), { code: "not_allowed" });
    assert.equal((await connectors.disconnect("browser")).state, "off");
  });
});

describe("words", () => {
  it("cuts on a whole character and splits a long subject", () => {
    assert.ok(!capText("é".repeat(200_000)).includes("\ufffd"));
    const mime = buildMime({ to: ["a@b.ca"], cc: [], bcc: [], subject: "Réunion ".repeat(30), body: "", attachments: [] });
    assert.ok(mime.split("\r\n").every((line) => line.length <= 90));
    const words = [...mime.matchAll(/=\?UTF-8\?B\?(.*?)\?=/g)].map((match) => Buffer.from(match[1], "base64").toString());
    assert.equal(words.join(""), "Réunion ".repeat(30));
  });
});
