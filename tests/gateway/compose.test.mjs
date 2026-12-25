// The whole gateway together, as the window and the command line start it, with the scripted assistant.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { strFromU8, unzipSync } from "fflate";
import { load, repoRoot } from "./_dist.mjs";

const { compose } = await load("services/compose.js");
const { resolveGatewayPaths } = await load("services/paths.js");
const { createGrants } = await load("services/grants.js");
const { PermissionStore } = await load("permissions.js");
const { createNodeHost } = await load("services/hostNode.js");
const { createFileKeeper } = await load("gateway/keeper.js");

let root;
let rendererDir;
const running = new Set();
before(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-compose-"));
  rendererDir = path.join(root, "renderer");
  fs.mkdirSync(rendererDir);
  fs.writeFileSync(path.join(rendererDir, "index.html"), "<!doctype html><title>Cocoon</title>");
  fs.writeFileSync(path.join(rendererDir, "word.html"), "<!doctype html><title>Word</title>");
});
after(async () => {
  for (const cocoon of running) await cocoon.dispose();
  fs.rmSync(root, { recursive: true, force: true });
});

async function start(name) {
  const dataDir = path.join(root, name);
  const cocoon = compose({
    dataDir,
    ownDataDir: true,
    host: createNodeHost(async () => assert.fail("nothing opens by itself")),
    keeper: createFileKeeper(dataDir),
    version: "9.9.9",
    model: "scripted",
    ports: { port: 0, wordPort: 0, phonePort: 0 },
    paths: { rendererDir },
  });
  running.add(cocoon);
  const { url } = await cocoon.start();
  return { cocoon, url: new URL(url), dataDir };
}

const keyOf = (url) => new URL(url).hash.replace(/^#k=/, "");

/** A small client: the same requests as the page. */
async function client(url) {
  const origin = new URL(url).origin;
  const call = async (method, route, body, token) => {
    const answer = await fetch(origin + route, {
      method,
      headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await answer.text();
    return { status: answer.status, body: text && answer.headers.get("content-type")?.includes("json") ? JSON.parse(text) : text };
  };
  const hello = await call("POST", "/api/hello", { key: keyOf(url), kind: "browser", name: "Test" });
  assert.equal(hello.status, 200, JSON.stringify(hello.body));
  const { token } = hello.body;
  const signed = async (method, route, body, wanted) => {
    const answer = await call(method, route, body, token);
    if (wanted) assert.equal(answer.status, wanted, `${method} ${route}: ${JSON.stringify(answer.body)}`);
    else assert.ok(answer.status < 300, `${method} ${route} ${answer.status}: ${JSON.stringify(answer.body)}`);
    return answer.body;
  };
  return { origin, call, signed, token };
}

async function until(read, done, ms = 20_000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (done(value)) return value;
    assert.ok(Date.now() < end, `still waiting: ${JSON.stringify(value).slice(0, 1500)}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

describe("compose: the whole gateway", () => {
  it("finds the parts of a checkout", () => {
    const paths = resolveGatewayPaths(path.join(root, "paths"));
    assert.equal(paths.pluginsDir, path.join(repoRoot, "plugins"));
    assert.equal(paths.rendererDir, path.join(repoRoot, "packages/desktop/dist/renderer"));
    assert.ok(fs.existsSync(paths.runtime.examplesDir));
  });

  it("gives an address with a key that serves once", async () => {
    const { cocoon, url } = await start("once");
    assert.equal(url.hostname, "127.0.0.1");
    assert.match(url.hash, /^#k=.{20,}/);
    const page = await fetch(url.origin + "/");
    assert.equal(page.status, 200);
    assert.match(page.headers.get("content-security-policy") ?? "", /default-src/);
    const one = await client(url);
    const again = await one.call("POST", "/api/hello", { key: keyOf(url), kind: "browser", name: "Thief" });
    assert.ok(again.status >= 400);
    assert.equal((await one.call("GET", "/api/state")).status, 401);
    await client(cocoon.address());
    await cocoon.dispose();
  });

  it("answers with the whole state", async () => {
    const { cocoon, url } = await start("state");
    const { signed } = await client(url);
    const state = await signed("GET", "/api/state");
    assert.equal(state.version, "9.9.9");
    assert.ok(state.examples.length >= 5);
    assert.ok(state.connectors.length >= 1);
    assert.ok(state.plugins.length >= 1, "the bundled plugins are listed");
    assert.equal(state.model.ready, true, "the scripted assistant is ready");
    assert.deepEqual(state.host, { nativePicker: false, pdf: false, reveal: false });
    for (const route of ["/api/diagnostics", "/api/licences", "/api/updates", "/api/word", "/api/devices", "/api/grants", "/api/model"]) await signed("GET", route);
    await cocoon.dispose();
  });

  it("opens an example, talks, proposes, accepts, and finds it all again after a restart", async () => {
    const first = await start("work");
    const { signed } = await client(first.url);
    const session = await signed("POST", "/api/sessions", {});
    const doc = await signed("POST", `/api/sessions/${session.id}/docs`, { exampleId: "word-library-letter" });
    assert.equal(doc.content.kind, "text");
    assert.ok(doc.content.blocks.length > 0);

    const sent = await signed("POST", `/api/sessions/${session.id}/messages`, {
      text: "Rewrite the first paragraph so that it is shorter.",
      attachments: [],
      docId: doc.id,
    });
    const detail = await until(
      () => signed("GET", `/api/sessions/${session.id}`),
      (now) => !["waiting", "running", "streaming"].includes(now.messages.find((message) => message.id === sent.assistant.id)?.status),
    );
    const answer = detail.messages.find((message) => message.id === sent.assistant.id);
    assert.equal(answer.status, "done", JSON.stringify(answer));
    assert.ok(detail.changeSets.length > 0, `no proposal: ${JSON.stringify(answer)}`);
    assert.deepEqual((await signed("GET", `/api/docs/${doc.id}`)).content, doc.content, "nothing changes before the person says yes");

    const settled = await signed("POST", `/api/docs/${doc.id}/changes/${detail.changeSets[0].id}`, { accept: "all" });
    assert.ok(settled.doc.revision > doc.revision);
    assert.notDeepEqual(settled.doc.content, doc.content);
    await first.cocoon.dispose();
    await assert.rejects(fetch(first.url.origin + "/"), "the port is closed");

    const second = await start("work");
    const later = await client(second.url);
    const kept = await later.signed("GET", `/api/sessions/${session.id}`);
    assert.equal(kept.messages.length, detail.messages.length);
    assert.equal(kept.docs[0].kind, "text");
    assert.deepEqual((await later.signed("GET", `/api/docs/${doc.id}`)).content, settled.doc.content);

    await later.signed("DELETE", `/api/sessions/${session.id}`);
    await later.signed("GET", `/api/docs/${doc.id}`, undefined, 404);
    await second.cocoon.dispose();
  });

  it("saves and opens again each kind of file, in a folder made at the first save", async () => {
    const { cocoon, url, dataDir } = await start("save");
    const { signed } = await client(url);
    const folder = path.join(dataDir, "outputs");
    assert.equal((await signed("GET", "/api/settings")).saveFolder, folder);
    assert.deepEqual(await signed("GET", "/api/grants"), []);
    assert.equal(fs.existsSync(folder), false);

    const session = await signed("POST", "/api/sessions", {});
    for (const [exampleId, format] of [["word-library-letter", "docx"], ["excel-quarterly-budget", "xlsx"], ["pptx-projects-briefing", "pptx"], ["email-citizen-inquiry", "eml"]]) {
      const doc = await signed("POST", `/api/sessions/${session.id}/docs`, { exampleId });
      const saved = await signed("POST", `/api/docs/${doc.id}/save`, { format, mode: "copy" });
      const file = saved.receipt.targetPath;
      assert.equal(path.dirname(file), fs.realpathSync(folder), exampleId);
      assert.ok(fs.statSync(file).size > 0);
      const again = await signed("POST", `/api/sessions/${session.id}/docs`, { path: file });
      assert.equal(again.content.kind, doc.content.kind);
    }
    await signed("POST", `/api/sessions/${session.id}/docs`, { path: "/etc/hosts" }, 403);
    await cocoon.dispose();
  });

  it("a picture added to a text or an email is in every file made of it", async () => {
    const { cocoon, url } = await start("picture");
    const { signed, origin, token } = await client(url);
    const headers = { Authorization: `Bearer ${token}` };
    const png = fs.readFileSync(path.join(repoRoot, "examples/en/scanned-invoice.png"));
    const gif = Buffer.from("R0lGODdhDAAGAIEAAMgeKAAAAAAAAAAAACwAAAAADAAGAAAIEAABCBxIsKDBgwgTKlxoMCAAOw==", "base64");
    const session = await signed("POST", "/api/sessions", {});
    const place = `/api/sessions/${session.id}/docs`;
    const add = async (doc, bytes, id) => {
      const { uploadId } = await (await fetch(`${origin}/api/uploads?name=facture`, { method: "POST", headers, body: bytes })).json();
      const block = { id, type: "image", assetId: uploadId, alt: `Une facture ${id}`, caption: "La facture de mars", author: "user" };
      return signed("POST", `/api/docs/${doc.id}/ops`, { baseRevision: doc.revision, ops: [{ op: "insert_block", afterId: null, block }] });
    };
    const save = async (doc, format, mode) => {
      const { receipt } = await signed("POST", `/api/docs/${doc.id}/save`, { format, mode });
      assert.deepEqual(receipt.unsupportedWarnings, []);
      return receipt.targetPath;
    };
    const download = async (doc, format) => Buffer.from(await (await fetch(`${origin}/api/docs/${doc.id}/download?format=${format}`, { headers })).arrayBuffer());
    const pictures = (bytes) => {
      const zip = unzipSync(bytes);
      const xml = strFromU8(zip["word/document.xml"]);
      const target = new Map([...strFromU8(zip["word/_rels/document.xml.rels"]).matchAll(/Id="([^"]+)"[^>]*Target="(media[^"]+)"/g)].map((m) => [m[1], m[2]]));
      return [...xml.matchAll(/r:embed="([^"]+)"/g)].map((m) => Buffer.from(zip[`word/${target.get(m[1])}`]));
    };

    // A new letter, saved twice; then that file opened, which has a picture and gets another one, saved twice.
    const letter = await add(await signed("POST", place, { kind: "text" }), png, "b_i");
    const file = await save(letter, "docx", "copy");
    assert.equal(await save(letter, "docx", "overwrite"), file);
    assert.deepEqual(pictures(fs.readFileSync(file)), [png]);
    assert.match(strFromU8(unzipSync(fs.readFileSync(file))["word/document.xml"]), /descr="Une facture b_i"[\s\S]*La facture de mars/);
    const opened = await add(await signed("POST", place, { path: file }), gif, "b_j");
    assert.deepEqual(pictures(await download(opened, "docx")), [gif, png]);
    for (let time = 0; time < 2; time += 1) assert.deepEqual(pictures(fs.readFileSync(await save(opened, "docx", "overwrite"))), [gif, png]);
    // A file with words, a list and a table.
    const example = await add(await signed("POST", place, { exampleId: "word-library-letter" }), png, "b_k");
    assert.deepEqual(pictures(fs.readFileSync(await save(example, "docx", "copy"))), [png]);

    const mail = await add(await signed("POST", place, { kind: "email" }), png, "b_m");
    for (const bytes of [fs.readFileSync(await save(mail, "eml", "copy")), await download(mail, "eml")]) {
      const raw = bytes.toString("latin1");
      const [, id, picture] = /Content-Type: image\/png\r\n[\s\S]*?Content-ID: <([^>]+)>\r\n[\s\S]*?\r\n\r\n([\w+/=\r\n]+)/.exec(raw);
      assert.deepEqual(Buffer.from(picture, "base64"), png);
      const page = /Content-Type: text\/html[\s\S]*?\r\n\r\n([\w+/=\r\n]+)/.exec(raw)[1];
      assert.ok(Buffer.from(page, "base64").toString().includes(`src="cid:${id}"`));
    }
    await cocoon.dispose();
  });

  it("allows its folder among the person's documents at the first save only", () => {
    const dir = fs.mkdtempSync(path.join(root, "grants-"));
    const folder = path.join(dir, "Documents", "Cocoon");
    const store = new PermissionStore(path.join(dir, "data"));
    let saveFolder = folder;
    const grants = createGrants({ store, bus: { emit() {}, on: () => () => {} }, settings: { get: () => ({ saveFolder }) }, defaultSaveFolder: folder });
    assert.equal(fs.existsSync(folder), false);
    assert.throws(() => grants.assert(path.join(folder, "a.docx"), "write"));
    assert.equal(grants.saveFolder(), fs.realpathSync(folder));
    assert.equal(grants.list().length, 1);
    grants.assert(path.join(folder, "a.docx"), "write");
    // A folder that was never allowed is not used, and not made.
    saveFolder = path.join(dir, "elsewhere");
    assert.equal(grants.saveFolder(), fs.realpathSync(folder));
    assert.equal(fs.existsSync(saveFolder), false);
  });

  it("stops twice without harm", async () => {
    const { cocoon } = await start("twice");
    await Promise.all([cocoon.dispose(), cocoon.dispose()]);
  });
});

describe("serve: the command line", () => {
  const script = path.resolve(repoRoot, process.env.COCOON_MAIN_DIST ?? "packages/desktop/dist/main", "serve.js");
  const run = (args) => {
    const child = spawn(process.execPath, [script, ...args], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk) => (out += chunk));
    child.stderr.on("data", (chunk) => (err += chunk));
    const ended = new Promise((resolve) => child.once("exit", (code, signal) => resolve({ code, signal, out, err })));
    return { child, ended, out: () => out };
  };

  it("prints one line with the address, and stops on a signal", async () => {
    const { child, ended, out } = run(["--port", "0", "--data", path.join(root, "serve"), "--model", "scripted", "--no-open"]);
    await Promise.race([until(async () => out(), (text) => text.includes("\n")), ended]);
    const { url } = JSON.parse(out());
    await client(url);
    child.kill("SIGTERM");
    const end = await ended;
    // Windows has no signals: there it is simply ended.
    if (process.platform !== "win32") assert.equal(end.code, 0, end.err);
    assert.equal(end.out.trim().split("\n").length, 1);
  });

  it("refuses what it does not know", async () => {
    for (const args of [["--port", "x"], ["--model", "gpt"], ["--what"]]) {
      const end = await run([...args, "--no-open"]).ended;
      assert.equal(end.code, 1);
      assert.match(end.err, /^Cocoon: /);
    }
  });
});
