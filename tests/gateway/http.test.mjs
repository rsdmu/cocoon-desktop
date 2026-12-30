// The gateway over real sockets, with small fake services behind it.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { load, repoRoot } from "./_dist.mjs";
import { followed, changeSet, DESK, ONE_DOC, PHONE, SETTINGS, TALK, WAITING, WEB, ask, device, doc, everything, fakes, freePort, listen, pause, summary } from "./_http.mjs";

const { createGateway } = await load("gateway/server.js");
const { createEventHub } = await load("gateway/http/sse.js");
const { createRateLimit } = await load("gateway/http/security.js");

const temp = mkdtempSync(path.join(os.tmpdir(), "cocoon-http-"));
const rendererDir = path.join(temp, "renderer");
mkdirSync(path.join(rendererDir, "assets"), { recursive: true });
mkdirSync(path.join(rendererDir, "word-icons"));
writeFileSync(path.join(temp, "secret.html"), "SECRET");
writeFileSync(path.join(rendererDir, ".env.txt"), "SECRET");
for (const name of [
  "index.html", "word.html", "app.webmanifest", "word-icons/icon-16.png",
  "assets/index-Ab12_d-9.js", "assets/pdf.worker-abcd1234.mjs", "assets/x-abcd1234.wasm", "assets/f-abcd1234.woff2",
]) writeFileSync(path.join(rendererDir, name), "x");
if (process.platform !== "win32") symlinkSync(path.join(temp, "secret.html"), path.join(rendererDir, "link.html"));

/** A certificate for the TLS doors, made here so that no key is kept in the repository. */
function certificate() {
  try {
    const [key, cert] = [path.join(temp, "k.pem"), path.join(temp, "c.pem")];
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost", "-keyout", key, "-out", cert], { stdio: "ignore" });
    return { key: readFileSync(key, "utf8"), cert: readFileSync(cert, "utf8") };
  } catch {
    return null;
  }
}
const cert = certificate();

const errors = [];
const { services, calls, people, listeners } = fakes();
const gateway = createGateway(services, { rendererDir, port: 0, onError: (e) => errors.push(e), pingTime: 40 });
let port;
before(async () => {
  ({ port } = await gateway.start());
});
after(async () => {
  await gateway.stop();
  assert.equal(listeners.size, 0);
  rmSync(temp, { recursive: true, force: true });
});

describe("who may speak to the gateway", () => {
  it("answers only to its own Host", async () => {
    for (const host of [`127.0.0.1:${port}`, `localhost:${port}`]) assert.equal((await ask(port, "GET", "/", { headers: { Host: host } })).status, 200);
    for (const host of [`evil.test:${port}`, "localhost", "127.0.0.1", `127.0.0.1:${port + 1}`, `localhost.:${port}`, `[::1]:${port}`]) {
      const res = await ask(port, "GET", "/api/state", { headers: { Host: host } });
      assert.equal(res.status, 421, host);
      assert.equal(res.body.error.code, "not_allowed");
    }
  });

  it("refuses another Origin, and never gives CORS headers", async () => {
    const hasCors = (res) => Object.keys(res.headers).some((name) => name.startsWith("access-control"));
    assert.equal((await ask(port, "GET", "/api/state", { headers: { Origin: `http://127.0.0.1:${port}` } })).status, 200);
    for (const origin of ["https://evil.test", "null", `http://localhost:${port}`, `https://127.0.0.1:${port}`, `http://127.0.0.1:${port + 1}`]) {
      for (const target of ["/", "/api/state"]) {
        const res = await ask(port, "GET", target, { headers: { Origin: origin } });
        assert.equal(res.status, 403, origin);
        assert.equal(hasCors(res), false);
      }
    }
    const preflight = await ask(port, "OPTIONS", "/api/state", { headers: { "Access-Control-Request-Method": "GET" } });
    assert.equal(preflight.status, 405);
    assert.equal(hasCors(preflight), false);
    assert.equal((await ask(port, "GET", "/api/state", { headers: { "Sec-Fetch-Site": "cross-site" } })).status, 403);
  });

  it("wants a known bearer token, never one in the address", async () => {
    for (const headers of [{}, { Authorization: "Bearer unknown-token-0123456789" }, { Authorization: `Basic ${DESK}` }, { Authorization: "Bearer " }]) {
      assert.equal((await ask(port, "GET", "/api/state", { token: null, headers })).status, 401);
    }
    assert.equal((await ask(port, "GET", `/api/state?token=${DESK}&access_token=${DESK}`, { token: null })).status, 401);
    assert.equal((await ask(port, "GET", "/api/events", { token: null })).status, 401);
  });

  it("limits the tries of hello and ask to ten a minute", async () => {
    const alone = fakes();
    const other = createGateway(alone.services, { rendererDir, port: 0 });
    const at = (await other.start()).port;
    const hello = () => ask(at, "POST", "/api/hello", { token: null, json: { key: "wrong", kind: "browser", name: "Web" } });
    const word = () => ask(at, "POST", "/api/devices/ask", { token: null, json: { kind: "word", name: "Word" } });
    for (let i = 0; i < 10; i += 1) assert.equal((await hello()).status, 401);
    const refused = await hello();
    assert.equal(refused.status, 429);
    assert.equal(refused.body.error.code, "busy");
    assert.ok(Number(refused.headers["retry-after"]) > 0);
    assert.equal(alone.calls.filter(([name]) => name === "devices.hello").length, 10);
    for (let i = 0; i < 10; i += 1) assert.equal((await word()).status, 200);
    assert.equal((await word()).status, 429);
    assert.equal((await ask(at, "POST", "/api/devices/ask/a_1", { token: null, json: { secret: "s" } })).body.status, "waiting");
    await other.stop();

    let now = 0;
    const limit = createRateLimit(() => now);
    limit.take("a", 1);
    assert.throws(() => limit.take("a", 1));
    now = 60_001;
    limit.take("a", 1);
  });
});

describe("what a request may hold", () => {
  const post = (options) => ask(port, "POST", "/api/sessions", options);
  const raw = (bytes, type = "application/json") => post({ bytes: Buffer.from(bytes), headers: { "Content-Type": type } });

  it("reads only JSON objects, with no way to a prototype", async () => {
    assert.equal((await post({ json: { title: "A" } })).body.title, "A");
    assert.equal((await post({})).status, 200);
    for (const type of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x"]) assert.equal((await raw("{}", type)).status, 415);
    const deep = `{"a":${"[".repeat(50_000)}${"]".repeat(50_000)}}`;
    for (const text of ["[]", "null", "1", "{", '{"__proto__":{"a":1}}', '{"a":[{"constructor":{}}]}', deep, '{"title":5}']) {
      assert.equal((await raw(text)).status, 400, text.slice(0, 30));
    }
    assert.equal((await raw([0x7b, 0x22, 0xff, 0x22, 0x3a, 0x31, 0x7d])).status, 400);
  });

  it("stops JSON at 2 MB, said or not", async () => {
    const big = JSON.stringify({ title: "x".repeat(2 * 1024 * 1024) });
    assert.equal((await raw(big)).status, 413);
    const headers = { Authorization: `Bearer ${DESK}`, "Content-Type": "application/json" };
    const status = await new Promise((resolve, reject) => {
      const req = http.request({ host: "127.0.0.1", port, method: "POST", path: "/api/sessions", agent: false, headers }, (res) => resolve(res.resume().statusCode));
      req.on("error", reject);
      req.write(big);
      req.end();
    });
    assert.equal(status, 413);
  });

  it("takes uploads to a cap, with a clean name", async () => {
    const name = encodeURIComponent("../../a\u202eb\n.docx");
    const res = await ask(port, "POST", `/api/uploads?name=${name}`, { bytes: Buffer.alloc(3_000_000) });
    assert.deepEqual(res.body, { uploadId: "u_1", name: "ab.docx", size: 3_000_000 });
    const socket = net.connect(port, "127.0.0.1");
    socket.write(`POST /api/uploads?name=a HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nAuthorization: Bearer ${DESK}\r\nContent-Length: ${200 * 1024 * 1024 + 1}\r\n\r\n`);
    assert.match(await new Promise((resolve) => socket.once("data", (part) => resolve(String(part)))), /^HTTP\/1\.1 413 /);
    socket.destroy();
  });

  it("checks ids and refuses unknown addresses and methods", async () => {
    for (const bad of ["..%2f..%2fetc", "a%00", "constructor", "__proto__", "%zz", "a%20b", "x".repeat(200)]) {
      const reached = calls.length;
      assert.equal((await ask(port, "GET", `/api/docs/${bad}`)).status, 400, bad);
      assert.equal(calls.length, reached);
    }
    assert.equal((await ask(port, "GET", "/api/nothing")).status, 404);
    const wrong = await ask(port, "PUT", "/api/sessions");
    assert.equal(wrong.status, 405);
    assert.match(wrong.headers.allow, /GET/);
  });

  it("says nothing of an unknown error", async () => {
    const res = await ask(port, "GET", "/api/diagnostics");
    assert.equal(res.status, 500);
    assert.equal(res.body.error.code, "internal");
    assert.ok(res.body.error.message.en && res.body.error.message.fr);
    assert.doesNotMatch(res.text, /Users|Object|secret/);
    assert.match(String(errors.at(-1)), /secret/);
  });

  it("hangs up on a client that never ends its headers", { timeout: 30_000 }, async () => {
    const socket = net.connect(port, "127.0.0.1");
    socket.on("error", () => {});
    socket.write("GET / HTTP/1.1\r\nHost: ");
    await new Promise((resolve) => socket.on("close", resolve).resume());
  });
});

describe("pages", () => {
  it("gives strict headers, and Office only to the Word page", async () => {
    const { headers } = await ask(port, "GET", "/", { token: null });
    const csp = headers["content-security-policy"];
    for (const part of ["default-src 'none'", "script-src 'self' 'wasm-unsafe-eval';", "connect-src 'self' blob:;", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"]) assert.ok(csp.includes(part), part);
    assert.doesNotMatch(csp, /https:/);
    assert.equal(headers["x-content-type-options"], "nosniff");
    assert.equal(headers["referrer-policy"], "no-referrer");
    assert.equal(headers["cross-origin-opener-policy"], "same-origin");
    assert.match(headers["permissions-policy"], /camera=\(\)/);
    assert.match(headers["permissions-policy"], /microphone=\(\)/);
    assert.equal(headers["cache-control"], "no-store");
    const word = (await ask(port, "GET", "/word.html", { token: null })).headers["content-security-policy"];
    assert.match(word, /script-src [^;]*https:\/\/appsforoffice\.microsoft\.com/);
    assert.match(word, /frame-ancestors 'self' [^;]*https:\/\/\*\.officeapps\.live\.com/);
  });

  it("knows its types and keeps hashed files for good", async () => {
    for (const [name, type] of [["index-Ab12_d-9.js", "text/javascript"], ["pdf.worker-abcd1234.mjs", "text/javascript"], ["x-abcd1234.wasm", "application/wasm"], ["f-abcd1234.woff2", "font/woff2"]]) {
      const { headers } = await ask(port, "GET", `/assets/${name}`, { token: null });
      assert.ok(headers["content-type"].startsWith(type), name);
      assert.match(headers["cache-control"], /immutable/);
    }
    const manifest = await ask(port, "GET", "/app.webmanifest");
    assert.match(manifest.headers["content-type"], /manifest\+json/);
    assert.equal(manifest.headers["cache-control"], "no-cache");
    assert.equal((await ask(port, "HEAD", "/")).text, "");
    assert.equal((await ask(port, "POST", "/")).status, 405);
  });

  it("never leaves its folder", async () => {
    for (const target of [
      "/../secret.html", "/%2e%2e/secret.html", "/..%2fsecret.html", "/assets/..%2f..%2fsecret.html", "/..%5csecret.html", "/.env.txt",
      "/link.html", "/assets", "/a%00.html", "/none.html", "//secret.html", "/%2fetc/hosts",
    ]) {
      const res = await ask(port, "GET", target);
      assert.ok([400, 404].includes(res.status), `${target} ${res.status}`);
      assert.doesNotMatch(res.text, /SECRET|cocoon-http/);
    }
  });
});

describe("routes", () => {
  it("serves every route of the contract to the person at the computer", async () => {
    const contract = readFileSync(path.join(repoRoot, "packages/shared/src/gateway.ts"), "utf8");
    const listed = [...contract.matchAll(/^ \* +(?:open +)?(GET|POST|PUT|PATCH|DELETE) +(\S+)(?: \| (\/\w+))?/gm)].flatMap(([, method, target, twin]) => {
      const first = target.split("?")[0];
      return twin ? [[method, first], [method, first.replace(/\/\w+$/, twin)]] : [[method, first]];
    });
    assert.ok(listed.length > 60, `${listed.length} routes`);
    const real = { "connectors/:id": "connectors/browser", "sessions/:id": "sessions/s_1", "messages/:id": "messages/m_1", "docs/:id": "docs/doc_1" };
    for (const [method, target] of listed) {
      if (target === "/api/events") continue;
      const at = Object.entries(real).reduce((url, [from, to]) => url.replace(from, to), target).replace(/:\w+/g, "x_1");
      const res = await ask(port, method, at, method === "GET" || method === "DELETE" ? {} : { json: {} });
      assert.ok(![401, 403, 404, 405].includes(res.status), `${method} ${target} ${res.status}`);
    }
  });

  it("passes on what was asked, and only that", async () => {
    const passes = async (method, target, json, call, status = 200) => {
      const res = await ask(port, method, target, json === undefined ? {} : { json });
      assert.equal(res.status, status, `${target} ${res.text}`);
      assert.deepEqual(calls.at(-1).slice(0, call.length), call);
    };
    const file = { kind: "file", path: "/a", name: "a" };
    await passes("POST", "/api/sessions/s_1/messages", { text: "Hi", evil: 1, attachments: [{ ...file, more: 1 }] }, ["engine.send", "s_1", { text: "Hi", attachments: [file] }], 202);
    await passes("POST", "/api/sessions/s_1/messages", { text: "Write the notes", recordingId: "r_1" }, ["engine.send", "s_1", { text: "Write the notes", recordingId: "r_1" }], 202);
    const save = { format: "docx", mode: "copy", marked: true };
    await passes("POST", "/api/docs/doc_1/save", save, ["docs.save", "doc_1", save]);
    await passes("POST", "/api/docs/doc_1/changes/set_1", { accept: "all" }, ["docs.settle", "doc_1", "set_1", { accept: "all" }, "d_desk"]);
    const typed = [{ op: "set_title", title: "Offer" }];
    const mine = { deviceId: "d_desk", author: "user" };
    await passes("POST", "/api/docs/doc_1/ops", { baseRevision: 3, ops: typed }, ["docs.apply", "doc_1", 3, typed, mine, { step: false }]);
    const inTable = [{ op: "set_table_cells", blockId: "b", cells: [{ row: 1, col: 1, text: "514 555-0199" }], beside: "Phone" }];
    await passes("POST", "/api/docs/doc_1/ops", { baseRevision: 3, ops: inTable }, ["docs.apply", "doc_1", 3, inTable, mine, { step: false }]);
    const inForm = [{ op: "set_fields", fields: [{ id: "Page1[0].Phone", value: "514 555-0199" }], beside: "Phone" }];
    await passes("POST", "/api/docs/doc_1/ops", { baseRevision: 3, ops: inForm }, ["docs.apply", "doc_1", 3, inForm, mine, { step: false }]);
    await passes("POST", "/api/docs/doc_1/ops", { baseRevision: 3, ops: typed, step: true }, ["docs.apply", "doc_1", 3, typed, mine, { step: true }]);
    await passes("POST", "/api/docs/doc_1/ops", { baseRevision: 3, ops: typed, join: "v_1" }, ["docs.apply", "doc_1", 3, typed, mine, { step: false, join: "v_1" }]);
    await passes("DELETE", "/api/docs/doc_1?session=s_1", undefined, ["docs.close", "doc_1", "s_1"], 204);
    await passes("POST", "/api/sessions", { title: "Trip", memory: false }, ["sessions.create", { title: "Trip", memory: false, origin: "desktop" }]);
    await passes("POST", "/api/sessions", {}, ["sessions.create", { origin: "desktop" }]);
    await passes("PATCH", "/api/memory/mem_1", { text: "The door is blue" }, ["memory.change", "mem_1", "The door is blue"]);
    await passes("DELETE", "/api/memory/mem_1", undefined, ["memory.remove", "mem_1"], 204);
    await passes("DELETE", "/api/memory", undefined, ["memory.clear"], 204);
    await passes("POST", "/api/memory/seen", { ids: ["mem_1", "mem_2"] }, ["memory.seen", ["mem_1", "mem_2"]], 204);
    await passes("POST", "/api/sessions/s_1/messages", { text: "Hi", typed: true }, ["engine.send", "s_1", { text: "Hi", typed: true }], 202);
    await passes("POST", "/api/messages/m_1/remembered/undo", {}, ["memory.undo", "m_1"]);
    await passes("POST", "/api/messages/m_1/offer", { answer: "yes" }, ["memory.answer", "m_1", "yes"]);
    await passes("PATCH", "/api/connectors/browser", { readOnly: true }, ["connectors.patch", "browser", { readOnly: true }]);
    await passes("POST", "/api/model/prepare", {}, ["system.prepareModel", false], 202);
    await passes("POST", "/api/model/warm", undefined, ["engine.warm"], 204);
    await passes("POST", "/api/settings/reset", { keys: ["theme"] }, ["settings.reset", ["theme"]]);
    for (const [method, target, json, status] of [
      ["PATCH", "/api/settings", { other: 1 }, 400], ["POST", "/api/messages/m_1/offer", { answer: "maybe" }, 400], ["PATCH", "/api/memory/mem_1", {}, 400], ["POST", "/api/sessions/s_1/messages", { text: "Hi", typed: "yes" }, 400],
      ["POST", "/api/docs/doc_1/ops", { baseRevision: 3, ops: [{ op: "format_disk" }] }, 400],
      ["POST", "/api/docs/doc_1/ops", { baseRevision: 3, ops: [], step: "yes" }, 400],
      ["POST", "/api/docs/doc_1/ops", { baseRevision: 3, ops: [], join: "../x" }, 400],
      ["POST", "/api/grants/path", { path: "relative", kind: "file" }, 400],
      ["POST", "/api/connectors/other/connect", {}, 404],
    ]) assert.equal((await ask(port, method, target, { json })).status, status, target);
  });

  it("answers a write on an old revision with the current document", async () => {
    const res = await ask(port, "POST", "/api/docs/doc_1/ops", { json: { baseRevision: 1, ops: [] } });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, "stale");
    assert.equal(res.body.error.doc.revision, 3);
  });

  it("names downloads for every reader, and lets no document run", async () => {
    const res = await ask(port, "GET", "/api/docs/doc_1/download?format=docx&marked=1");
    assert.deepEqual(calls.at(-1), ["docs.download", "doc_1", "docx", true]);
    assert.equal(res.headers["content-disposition"], `attachment; filename="Ete _1___(a_b).docx"; filename*=UTF-8''%C3%89t%C3%A9%20%221%22__%28a_b%29.docx`);
    assert.equal(res.headers["x-cocoon-warnings"], undefined);
    const short = await ask(port, "GET", "/api/docs/doc_1/download?format=txt");
    assert.deepEqual(JSON.parse(decodeURIComponent(short.headers["x-cocoon-warnings"])), ["L’image\r\nmanque."]);
    const asset = await ask(port, "GET", "/api/docs/doc_1/assets/img_1");
    assert.equal(asset.headers["content-type"], "application/octet-stream");
    assert.equal(asset.headers["x-bad"], undefined);
    assert.match(asset.headers["content-security-policy"], /sandbox/);
  });

  it("opens the file picker only from the window", async () => {
    const res = await ask(port, "POST", "/api/grants", { json: { kind: "folder" } });
    assert.deepEqual(res.body.picked, ["/a/b"]);
    assert.ok(calls.some(([name, , kind]) => name === "grants.grant" && kind === "directory"));
    assert.equal((await ask(port, "POST", "/api/grants", { token: WEB, json: { kind: "folder" } })).status, 501);
    assert.equal((await ask(port, "GET", "/api/state", { token: WEB })).body.host.nativePicker, false);
  });

  it("removes Cocoon only from the window, with a choice it was given, and never in the middle of an answer", async (t) => {
    const seen = async (token) => (await ask(port, "GET", "/api/state", { token })).body.host.removal;
    assert.deepEqual([await seen(DESK), await seen(WEB), await seen(PHONE)], [["keep", "delete"], undefined, undefined]);
    const remove = (json, token) => ask(port, "POST", "/api/app/remove", { json, ...(token ? { token } : {}) });
    const reached = calls.length;
    assert.equal((await remove({ content: "keep" }, WEB)).status, 501);
    for (const content of ["days90", "all", undefined]) assert.equal((await remove({ content })).status, 400, String(content));
    const [session] = services.sessions.list();
    session.running = true;
    t.after(() => delete session.running);
    assert.deepEqual((await remove({ content: "delete" })).body, { ok: false, why: "busy" });
    assert.ok(!calls.slice(reached).some(([name]) => name === "host.remove"));
    session.running = false;
    t.mock.method(services.host, "remove", async (content) => { if (content === "delete") throw new Error("/Users/me: refused"); });
    assert.deepEqual((await remove({ content: "keep" })).body, { ok: true });
    assert.deepEqual((await remove({ content: "delete" })).body, { ok: false, why: "failed" });
  });

  it("says what room the copies of replaced files take, and deletes them", async () => {
    for (const token of [DESK, WEB]) assert.deepEqual((await ask(port, "GET", "/api/replaced", { token })).body, { files: 2, bytes: 5000 });
    const res = await ask(port, "DELETE", "/api/replaced");
    assert.deepEqual([res.status, res.body], [200, { files: 0, bytes: 0 }]);
  });
});

describe("a phone", () => {
  const phone = (method, target, json, token = PHONE) => ask(port, method, target, { token, ...(json === undefined ? {} : { json }) });
  const says = (more) => ["POST", "/api/sessions/s_1/messages", { text: "x", ...more }];

  it("cannot touch what belongs to the computer", async () => {
    const reached = calls.length;
    const copy = { format: "docx", mode: "copy" };
    for (const [method, target, json] of [
      ["POST", "/api/sessions", {}], ["DELETE", "/api/sessions"], ["GET", "/api/sessions/s_2"], ["DELETE", "/api/sessions/s_1"], ["PATCH", "/api/sessions/s_1", { title: "x" }],
      ["POST", "/api/sessions/s_2/messages", { text: "x" }], ["POST", "/api/messages/m_2/stop"], ["POST", "/api/messages/m_2/retry"],
      ["POST", "/api/sessions/s_1/docs", { path: "/etc/hosts" }], ["POST", "/api/sessions/s_1/docs", { exampleId: "e" }], ["POST", "/api/sessions/s_2/docs", { kind: "text" }],
      ["GET", "/api/docs/doc_9"], ["GET", "/api/docs/unknown"], ["GET", "/api/docs/doc_9/download?format=docx"], ["GET", "/api/docs/doc_9/source"],
      ["GET", "/api/docs/doc_9/assets/a"], ["GET", "/api/docs/doc_9/history"], ["POST", "/api/docs/doc_9/ops", { baseRevision: 3, ops: [] }], ["POST", "/api/docs/doc_9/undo"],
      ["DELETE", "/api/docs/doc_1?session=s_1"], ["POST", "/api/docs/word", {}],
      ["POST", "/api/docs/doc_1/save", { ...copy, mode: "overwrite" }], ["POST", "/api/docs/doc_1/save", { ...copy, path: "/tmp/x" }],
      ["POST", "/api/approvals/a_1", { approved: true }],
      ["GET", "/api/grants"], ["POST", "/api/grants", { kind: "file" }], ["POST", "/api/grants/path", { path: "/", kind: "folder" }], ["DELETE", "/api/grants/g_1"], ["POST", "/api/reveal", { path: "/a" }], ["POST", "/api/app/remove", { content: "keep" }], ["GET", "/api/replaced"], ["DELETE", "/api/replaced"],
      ["GET", "/api/memory"], ["GET", "/api/memory/review"], ["POST", "/api/memory/seen", { ids: ["mem_1"] }], ["POST", "/api/memory/review/rv_1/undo"], ["PATCH", "/api/memory/mem_1", { text: "x" }], ["DELETE", "/api/memory/mem_1"], ["DELETE", "/api/memory"], ["POST", "/api/messages/m_one/remembered/undo"], ["POST", "/api/messages/m_one/offer", { answer: "yes" }],
      ["GET", "/api/connectors"], ["PUT", "/api/connectors/browser/setup", { values: {} }], ["POST", "/api/connectors/browser/connect"], ["POST", "/api/connectors/browser/cancel"],
      ["POST", "/api/connectors/browser/disconnect"], ["PATCH", "/api/connectors/browser", {}], ["GET", "/api/connectors/browser/items"],
      ["GET", "/api/plugins"], ["POST", "/api/plugins", { path: "/a" }], ["POST", "/api/plugins/p/accept"], ["PATCH", "/api/plugins/p", {}], ["DELETE", "/api/plugins/p"],
      ["GET", "/api/devices"], ["POST", "/api/devices/pair", { sessionId: "s_1" }], ["POST", "/api/devices/d_web/decide", { approved: true }], ["DELETE", "/api/devices/d_web"], ["DELETE", "/api/devices/pair"],
      ["GET", "/api/word"], ["POST", "/api/word/install", { trustCertificate: true }], ["POST", "/api/word/remove"],
      ["PATCH", "/api/settings", { theme: "dark" }], ["POST", "/api/settings/reset", {}], ["POST", "/api/model/prepare", {}], ["POST", "/api/model/cancel"], ["POST", "/api/model/rollback"], ["POST", "/api/model/warm"],
      ["GET", "/api/diagnostics"], ["GET", "/api/licences"],
      says({ attachments: [{ kind: "file", path: "/Users/me/tax.pdf", name: "t" }] }),
      says({ attachments: [{ kind: "connector", connectorId: "browser", name: "t" }] }),
      says({ attachments: [{ kind: "doc", docId: "doc_9", name: "t" }] }),
      says({ docId: "doc_9" }), says({ selection: { docId: "doc_9", text: "" } }), says({ command: { pluginId: "p", commandId: "c" } }),
    ]) {
      const res = await phone(method, target, json);
      assert.equal(res.status, 403, `${method} ${target} ${res.text}`);
    }
    assert.deepEqual(calls.slice(reached), []);
    assert.equal((await phone("POST", "/api/docs/doc_1/restore", { entryId: "h_file" })).status, 403);
  });

  it("does its own work", async () => {
    for (const [method, target, json] of [
      ["GET", "/api/model"], ["GET", "/api/docs/doc_1"], ["POST", "/api/docs/doc_1/ops", { baseRevision: 3, ops: [] }], ["POST", "/api/docs/doc_1/undo"],
      ["POST", "/api/docs/doc_1/restore", { entryId: "h_rev" }], ["POST", "/api/docs/doc_1/save", { format: "docx", mode: "copy" }], says({ docId: "doc_1" }),
      ["POST", "/api/messages/m_1/stop"], ["PATCH", "/api/sessions/s_1", { activeDocId: "doc_2" }], ["POST", "/api/sessions/s_1/docs", { uploadId: "u_1" }],
    ]) {
      const res = await phone(method, target, json);
      assert.ok(res.status < 300, `${method} ${target} ${res.text}`);
      assert.doesNotMatch(res.text, /Users\/me/);
    }
    assert.deepEqual((await phone("GET", "/api/docs/doc_1/history")).body.map((e) => e.id), ["h_rev"]);
    assert.doesNotMatch((await phone("POST", "/api/docs/doc_1/ops", { baseRevision: 1, ops: [] })).text, /Users\/me/);
  });

  it("opens again only what was just given to it, and names no source of its own", async () => {
    await phone("POST", "/api/sessions/s_1/docs", { uploadId: "u_1" });
    assert.deepEqual(calls.at(-1), ["docs.open", "s_1", { uploadId: "u_1", kept: false }]);
    const from = { sourcePath: "/etc/hosts", fileName: "hosts", location: "page 1", excerpt: "x" };
    const ops = [{ op: "set_cells", sheetId: "s", cells: [{ row: 0, col: 0, cell: { value: 1, from } }] }];
    const { get } = services.docs;
    services.docs.get = (id) => ({ ...get(id), content: { kind: "sheet", sheets: [] } });
    try {
      await phone("POST", "/api/docs/doc_1/ops", { baseRevision: 3, ops });
      assert.deepEqual(calls.at(-1).slice(0, 4), ["docs.apply", "doc_1", 3, [{ ...ops[0], cells: [{ row: 0, col: 0, cell: { value: 1 } }] }]]);
    } finally {
      services.docs.get = get;
    }
  });

  it("gets its conversation and the look, and nothing private, even while it waits", async () => {
    for (const [token, id, sessions] of [[PHONE, "d_phone", ["s_1"]], [WAITING, "d_wait", []]]) {
      const { body, text } = await phone("GET", "/api/state", undefined, token);
      assert.deepEqual(body.sessions.map((s) => s.id), sessions);
      assert.deepEqual(body.devices.map((d) => d.id), [id]);
      assert.deepEqual([body.connectors, body.plugins, body.grants, body.examples], [[], [], [], []]);
      assert.deepEqual(body.host, { nativePicker: false, pdf: false, reveal: false });
      const own = (await phone("GET", "/api/settings", undefined, token)).body;
      assert.deepEqual(own, body.settings);
      assert.deepEqual([own.locale, own.theme, own.textSize, own.tone, own.shortcuts], ["fr", "dark", "large", "formal", { send: "Mod+Enter" }]);
      assert.deepEqual([own.letterhead, own.terminology, own.saveFolder, own.exportStyle], [{ name: "", signature: "" }, [], "", "clean"]);
      assert.doesNotMatch(text, /PRIVATE|Users\/me/);
    }
    assert.match((await ask(port, "GET", "/api/state")).text, /PRIVATE/);
    assert.equal((await phone("GET", "/api/sessions/s_1", undefined, WAITING)).status, 403);
    assert.equal((await phone("GET", "/api/docs/doc_1", undefined, WAITING)).status, 403);
  });

  it("tied to one document, sees that one alone", async () => {
    const { body } = await phone("GET", "/api/sessions/s_1", undefined, ONE_DOC);
    assert.deepEqual([body.docs.map((d) => d.id), body.activeDocId, body.changeSets.map((c) => c.id)], [["doc_1"], null, ["c1"]]);
    assert.equal((await phone("GET", "/api/docs/doc_2", undefined, ONE_DOC)).status, 403);
    assert.equal((await phone("POST", "/api/sessions/s_1/docs", { kind: "text" }, ONE_DOC)).status, 403);
  });

  it("tied to one document, has what was said of it, and nothing of the rest", async () => {
    const { body, text } = await phone("GET", "/api/sessions/s_1", undefined, ONE_DOC);
    assert.deepEqual(body.messages.map((m) => m.id), ["m_1", "m_one", "m_mine", "m_last", "m_doubt", "m_change"], "a request goes with any of its answers");
    assert.deepEqual(body.approvals.map((a) => a.id), ["a_one"]);
    assert.equal(body.title, "doc_1", "the title is the first request, which may be about anything");
    assert.doesNotMatch(text, /TWO|NOTHING|s_1"?,"active/);
    assert.equal((await phone("GET", "/api/state", undefined, ONE_DOC)).body.sessions[0].title, "doc_1");
    for (const id of ["m_two", "m_none", "m_plain"]) for (const act of ["stop", "retry"]) assert.equal((await phone("POST", `/api/messages/${id}/${act}`, undefined, ONE_DOC)).status, 403, `${act} ${id}`);
    assert.equal((await phone("POST", "/api/messages/m_one/stop", undefined, ONE_DOC)).status, 200);
    const change = (id) => phone("POST", "/api/sessions/s_1/messages", { text: "", changes: id }, ONE_DOC);
    assert.deepEqual([(await change("m_reply")).status, (await change("m_one")).status], [403, 202], "an answer it does not see is not turned into a change");
    assert.deepEqual(calls.findLast(([name]) => name === "engine.send")[2], { text: "", changes: "m_one" });
    const asked = calls.length;
    for (const token of [ONE_DOC, PHONE]) await phone("GET", "/api/sessions?q=TWO", undefined, token);
    assert.deepEqual(calls.slice(asked).filter(([name]) => name === "sessions.list").map(([, q]) => q), [undefined, "TWO"], "a search does not tell which words stand in the rest");
  });

  it("with the memory on for phones, sees what it did for the answers of its conversation, and acts under them", async (t) => {
    t.mock.method(services.memory, "open", ({ sessionId }) => (sessionId === "s_1" ? "open" : "without"));
    for (const token of [PHONE, ONE_DOC]) {
      const { body: { messages }, text } = await phone("GET", "/api/sessions/s_1", undefined, token);
      const own = TALK.find(({ id }) => id === "m_one");
      const { used, offer, forgotten, steps, citations } = messages.find(({ id }) => id === "m_one");
      assert.deepEqual([used, offer, forgotten, steps], [own.used, own.offer, own.forgotten, own.steps]);
      assert.equal(citations[0].sourcePath, "lease.docx");
      assert.doesNotMatch(text, /Users\/me/);
      for (const [act, json, call] of [["remembered/undo", undefined, ["memory.undo", "m_one"]], ["offer", { answer: "yes" }, ["memory.answer", "m_one", "yes"]]]) {
        const reached = calls.length;
        const res = await phone("POST", `/api/messages/m_one/${act}`, json, token);
        assert.deepEqual([res.status, calls.slice(reached)], [200, [call]], act);
        assert.doesNotMatch(res.text, /Users\/me/);
        // Not in another conversation, nor under what a phone of one document does not see.
        for (const id of ["m_2", ...(token === ONE_DOC ? ["m_two", "m_none"] : [])]) assert.equal((await phone("POST", `/api/messages/${id}/${act}`, json, token)).status, 403, `${act} ${id}`);
        assert.equal(calls.length, reached + 1);
      }
      for (const [method, target, json] of [["GET", "/api/memory"], ["PATCH", "/api/memory/mem_1", { text: "x" }], ["DELETE", "/api/memory/mem_1"], ["DELETE", "/api/memory"], ["GET", "/api/memory/review"], ["POST", "/api/memory/review/rv_1/undo"]]) assert.equal((await phone(method, target, json, token)).status, 403, `${method} ${target}`);
    }
    // One that may only read: it sees the same conversation, and changes nothing.
    const reader = people.get(PHONE);
    people.set(PHONE, { ...reader, scope: { ...reader.scope, canEdit: false } });
    t.after(() => people.set(PHONE, reader));
    for (const act of ["remembered/undo", "offer"]) assert.equal((await phone("POST", `/api/messages/m_one/${act}`, { answer: "yes" })).status, 403);
    for (const act of ["remembered/undo", "offer"]) assert.equal((await phone("POST", `/api/messages/m_one/${act}`, { answer: "yes" }, WAITING)).status, 403);
  });

  it("the computer sees what the memory did, and takes it back, when the memory is off since", async (t) => {
    t.mock.method(services.memory, "open", ({ device: { kind } }) => (kind === "phone" ? "phone" : "off"));
    assert.match((await ask(port, "GET", "/api/sessions/s_1")).text, /"REMEMBERED once"/);
    assert.equal((await ask(port, "POST", "/api/messages/m_one/remembered/undo")).status, 200);
    assert.equal((await phone("POST", "/api/messages/m_one/remembered/undo")).status, 403);
  });

  it("reads the names of files, never their place on the computer, and nothing of the memory when that is off for phones", async () => {
    assert.match((await ask(port, "GET", "/api/sessions/s_1")).text, /"REMEMBERED"[^]*"REMEMBERED\?"/);
    assert.match((await ask(port, "GET", "/api/sessions/s_1")).text, /Followed your memory/);
    for (const token of [PHONE, ONE_DOC]) {
      const { body, text } = await phone("GET", "/api/sessions/s_1", undefined, token);
      assert.doesNotMatch(text, /REMEMBERED/);
      assert.doesNotMatch(text, /Users\/me/);
      const [ask, answer] = body.messages;
      assert.deepEqual(answer.forgotten, { id: "mem_2", text: "…", createdAt: "" });
      assert.deepEqual(ask.attachments.map((a) => a.name), ["tax.pdf", "b"]);
      assert.deepEqual(answer.citations.map((c) => c.sourcePath), ["lease.docx", "doc:doc_1"]);
      const { before, after, differences } = answer.compared;
      assert.deepEqual([before.sourcePath, after.sourcePath], ["lease.docx", "doc:doc_1"]);
      assert.deepEqual(differences.map((d) => [d.before, d.after, d.from?.sourcePath, d.to?.sourcePath]), [["Rent: 900", "Rent: 950", "lease.docx", "doc:doc_1"], ["No pets.", "", "lease.docx", undefined]]);
      const turned = body.messages.find((m) => m.id === "m_last").compared;
      assert.deepEqual([turned.before, turned.after, ...turned.differences.flatMap((d) => [d.from, d.to])].map((one) => one.sourcePath), ["doc:doc_1", "lease.docx", "doc:doc_1", "lease.docx"]);
    }
    const places = (set) => set.changes.map((change) => change.sources?.map((one) => [one.sourcePath, one.fileName]));
    const hidden = [[["lease.docx", "lease.docx"], ["doc:doc_1", "doc_1"]], undefined];
    assert.deepEqual((await phone("GET", "/api/sessions/s_1")).body.changeSets.map(places), [hidden, hidden]);
    const settled = await phone("POST", "/api/docs/doc_1/changes/c1", { accept: "all" });
    assert.deepEqual([places(settled.body.changeSet), /Users\/me/.test(settled.text)], [hidden, false]);
    assert.match((await ask(port, "POST", "/api/docs/doc_1/changes/c1", { json: { accept: "all" } })).text, /Users\/me\/lease\.docx/);
    assert.equal((await phone("GET", "/api/sessions/s_1")).body.messages.length, TALK.length, "a phone of the whole conversation has all of it");
    assert.match((await ask(port, "GET", "/api/sessions/s_1")).text, /Users\/me\/tax\.pdf.*Users\/me\/lease\.docx/);
  });
});

describe("events", () => {
  const wasSeen = (id, online) => calls.some(([name, who, on]) => name === "devices.seen" && who === id && on === online);

  it("streams, pings, and says who is there", async () => {
    const stream = await listen(port, DESK);
    assert.match(stream.res.headers["content-type"], /^text\/event-stream/);
    await stream.until((e) => e.type === "hello");
    assert.ok(wasSeen("d_desk", true));
    services.bus.emit({ type: "plugin_deleted", pluginId: "p\n\nq" });
    assert.equal((await stream.until((e) => e.type === "plugin_deleted")).pluginId, "p\n\nq");
    await stream.until((e) => e.type === "ping");
    stream.end();
    for (let i = 0; i < 100 && !wasSeen("d_desk", false); i += 1) await pause(10);
    assert.ok(wasSeen("d_desk", false));
  });

  it("gives a phone only its own", async () => {
    const [all, one] = await Promise.all([listen(port, PHONE), listen(port, ONE_DOC)]);
    for (const event of [
      { type: "delta", sessionId: "s_2", text: "x" }, { type: "message", message: { sessionId: "s_2" } }, { type: "session", session: summary("s_2", []) },
      { type: "doc", sessionId: "s_2", doc: doc("doc_9") }, { type: "plugin", plugin: {} }, { type: "connector", connector: {} }, { type: "grants", grants: [] },
      { type: "device", device: device("d_web", "browser", everything) }, { type: "approval", approval: { sessionId: "s_2" } }, { type: "made_later" },
    ]) services.bus.emit(event);
    services.bus.emit({ type: "settings", settings: SETTINGS });
    services.bus.emit({ type: "doc", sessionId: "s_1", doc: doc("doc_2") });
    for (const id of ["doc_9", "doc_2", "doc_1"]) services.bus.emit({ type: "changes", sessionId: id === "doc_9" ? "s_2" : "s_1", changeSet: changeSet(`of ${id}`, id) });
    services.bus.emit({ type: "session", session: summary("s_1", ["doc_2", "doc_1"]) });
    for (const messageId of ["m_two", "m_none", "m_gone", "m_one"]) {
      const message = TALK.find((m) => m.id === messageId);
      if (message) services.bus.emit({ type: "message", message });
      services.bus.emit({ type: "step", sessionId: "s_1", messageId, step: { label: { en: "Reading", fr: "Lecture" } } });
      services.bus.emit({ type: "step", sessionId: "s_1", messageId, step: followed });
      services.bus.emit({ type: "approval", approval: { sessionId: "s_1", messageId } });
      services.bus.emit({ type: "delta", sessionId: "s_1", messageId, text: messageId });
    }
    for (const stream of [all, one]) await stream.until((e) => e.type === "delta" && e.text === "m_one");
    const seen = (stream) => stream.events.map((e) => e.type).filter((type) => type !== "ping" && type !== "hello");
    const part = ["message", "step", "approval", "delta"];
    assert.deepEqual(seen(all), ["settings", "doc", "changes", "changes", "session", ...part, ...part, ...part.slice(1), ...part]);
    // What was asked comes first: only its answer says which document it is about.
    assert.deepEqual(seen(one), ["settings", "changes", "session", "message", ...part]);
    assert.deepEqual(one.events.filter((e) => e.type === "message").map((e) => e.message.id), ["m_1", "m_one"]);
    assert.deepEqual(one.events.filter((e) => e.messageId).map((e) => e.messageId), ["m_one", "m_one"]);
    assert.deepEqual(one.events.filter((e) => e.type === "changes").map(({ changeSet: set }) => [set.id, set.changes[0].sources[0].sourcePath]), [["of doc_1", "lease.docx"]]);
    assert.equal(all.events.find((e) => e.type === "settings").settings.theme, "dark");
    assert.deepEqual(one.events.find((e) => e.type === "session").session.docs.map((d) => d.id), ["doc_1"]);
    assert.doesNotMatch(JSON.stringify([all.events, one.events]), /PRIVATE|REMEMBERED|Users\/me/);
    all.end();
    one.end();
  });

  it("tells a phone what is read in the memory while that is on for phones, and no longer once it is off", async (t) => {
    let now = "open";
    t.mock.method(services.memory, "open", () => now);
    const [all, one] = await Promise.all([listen(port, PHONE), listen(port, ONE_DOC)]);
    const tell = async (text) => {
      services.bus.emit({ type: "message", message: TALK.find((m) => m.id === "m_one") });
      for (const messageId of ["m_two", "m_one"]) services.bus.emit({ type: "step", sessionId: "s_1", messageId, step: followed });
      services.bus.emit({ type: "delta", sessionId: "s_1", messageId: "m_one", text });
      for (const stream of [all, one]) await stream.until((e) => e.type === "delta" && e.text === text);
    };
    await tell("on");
    const steps = (stream) => stream.events.filter((e) => e.type === "step").map((e) => e.messageId);
    assert.deepEqual([steps(all), steps(one)], [["m_two", "m_one"], ["m_one"]]);
    for (const { events } of [all, one]) assert.equal(events.find((e) => e.message?.id === "m_one").message.used[0].text, "REMEMBERED");
    now = "phone";
    await tell("off");
    assert.deepEqual([steps(all).length, steps(one).length], [2, 1]);
    for (const { events } of [all, one]) assert.doesNotMatch(JSON.stringify(events.findLast((e) => e.message?.id === "m_one")), /REMEMBERED/);
    all.end();
    one.end();
  });

  it("ends the code of a phone, and takes « pair » for no device", async () => {
    const before = calls.length;
    assert.equal((await ask(port, "DELETE", "/api/devices/pair")).status, 204);
    assert.deepEqual(calls.slice(before).filter(([name]) => name !== "devices.seen"), [["devices.endPairing"]]);
  });

  it("ends at once when the device is revoked, and when its token expires", async () => {
    const revoked = await listen(port, PHONE);
    services.bus.emit({ type: "device", device: { ...people.get(PHONE), status: "revoked" } });
    await revoked.closed;
    const removed = await listen(port, ONE_DOC);
    assert.equal((await ask(port, "DELETE", "/api/devices/d_one")).status, 204);
    await removed.closed;
    const expired = await listen(port, WEB);
    people.delete(WEB);
    await expired.closed;
  });

  it("drops a client that does not read", () => {
    const alone = fakes();
    const hub = createEventHub(alone.services);
    const response = () => ({ writableLength: 0, lines: 0, destroyed: false, writeHead() {}, on() {}, end() {}, write() { this.lines += 1; }, destroy() { this.destroyed = true; } });
    const [slow, quick] = [response(), response()];
    hub.add(slow, alone.people.get(DESK), DESK);
    hub.add(quick, alone.people.get(WEB), WEB);
    slow.writableLength = 4 * 1024 * 1024 + 1;
    alone.services.bus.emit({ type: "plugin_deleted", pluginId: "p" });
    assert.deepEqual([slow.destroyed, slow.lines, quick.destroyed, quick.lines], [true, 1, false, 2]);
    hub.close();
  });
});

describe("doors", () => {
  it("takes the next port when the first is busy", async () => {
    const blocker = net.createServer();
    const busy = await new Promise((resolve) => blocker.listen(0, "127.0.0.1", () => resolve(blocker.address().port)));
    const other = createGateway(fakes().services, { rendererDir, port: busy });
    const got = (await other.start()).port;
    assert.ok(got > busy && got <= busy + 20);
    assert.equal((await other.start()).port, got);
    await other.stop();
    await assert.rejects(ask(got, "GET", "/"));
    blocker.close();
  });

  it("opens to phones on one address only", async () => {
    for (const host of ["0.0.0.0", "::", "example.com", ""]) await assert.rejects(gateway.startPhone(host), { code: "offline" });
  });

  it("serves Word and phones over TLS, each with its own rules", { skip: cert ? false : "no openssl here" }, async () => {
    const [wordPort, phonePort] = [await freePort(), await freePort()];
    const tls = { forLocalhost: () => cert, forNetwork: () => cert };
    const other = createGateway({ ...fakes().services, tls }, { rendererDir, wordPort, phonePort });
    const word = (target, headers = {}) => ask(wordPort, "GET", target, { tls: true, headers });
    await other.startWord();
    assert.equal((await word("/word.html")).status, 200);
    assert.equal((await word("/word-icons/icon-16.png")).headers["cross-origin-resource-policy"], "cross-origin");
    assert.equal((await word("/", { Host: `127.0.0.1:${wordPort}` })).status, 421);
    assert.equal((await word("/api/state", { Origin: `https://localhost:${wordPort}` })).status, 200);
    assert.equal((await word("/api/state", { Origin: `http://localhost:${wordPort}` })).status, 403);

    assert.equal((await other.startPhone("127.0.0.1")).port, phonePort);
    const phone = (method, target, more = {}) => ask(phonePort, method, target, { tls: true, token: null, headers: { Host: `127.0.0.1:${phonePort}` }, ...more });
    const hello = (kind) => phone("POST", "/api/hello", { json: { key: "right", kind, name: "x" } });
    assert.equal((await phone("GET", "/")).status, 200);
    assert.equal((await phone("GET", "/word.html")).status, 404);
    assert.equal((await phone("GET", "/", { headers: { Host: `localhost:${phonePort}` } })).status, 421);
    assert.equal((await phone("GET", "/api/state", { token: PHONE })).status, 200);
    assert.equal((await phone("GET", "/api/state", { token: DESK })).status, 401);
    assert.equal((await hello("desktop")).status, 403);
    assert.equal((await hello("phone")).status, 200);
    assert.equal((await phone("POST", "/api/devices/ask", { json: { kind: "word", name: "x" } })).status, 404);

    await other.stopPhone();
    await assert.rejects(phone("GET", "/"));
    await other.stopWord();
    await assert.rejects(word("/"));
    await other.stop();
  });
});
