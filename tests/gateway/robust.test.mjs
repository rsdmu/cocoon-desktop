// A bad day: a full disk, a file that does not open, a helper that does not end, a server that says nothing.
// Nothing is lost, nothing hangs, and what happened is said in plain words.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, afterEach, beforeEach, describe, it, mock } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { LlamaServerRuntime, SingleModelGuard } from "../../packages/inference/dist/index.js";
import { p, saying, setup } from "./_box.mjs";
import { load, repoRoot } from "./_dist.mjs";

const { createVault, diskFull, isDiskFull } = await import("@cocoon/gateway");
const { describeError } = await load("gateway/http/errors.js");
const { AdapterBridge } = await load("adapterBridge.js");
const { createOpener } = await load("services/files/open.js");
const { createOffice } = await load("services/files/office.js");
const { fail } = await load("services/files/refusals.js");
const { compose } = await load("services/compose.js");
const { createNodeHost } = await load("services/hostNode.js");
const { createFileKeeper } = await load("gateway/keeper.js");

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-robust-")));
let count = 0;
const folder = () => { const dir = path.join(root, `f${(count += 1)}`); fs.mkdirSync(dir); return dir; };
const errno = (code) => Object.assign(new Error(`${code}: no`), { code });
const FULL = "The disk of this computer is full. Free some space, then try again.";

let quiet;
beforeEach(() => (quiet = mock.method(console, "error", () => {})));
afterEach(() => { mock.timers.reset(); mock.restoreAll(); });
const running = [];
/** The whole of Cocoon, closed after the tests also when one fails. */
function cocoonAt(dataDir) {
  const ports = { port: 0, wordPort: 0, phonePort: 0 };
  running.push(compose({ dataDir, ownDataDir: true, host: createNodeHost(async () => {}), keeper: createFileKeeper(dataDir), version: "9.9.9", model: "scripted", ports }));
  return running.at(-1);
}
after(async () => {
  await Promise.all(running.map((cocoon) => cocoon.dispose()));
  fs.rmSync(root, { recursive: true, force: true });
});
/** The disk takes nothing more, until the function it gives is called. */
function fillDisk(only = () => true) {
  const { openSync } = fs;
  const full = mock.method(fs, "openSync", (file, flags, ...rest) => { if (/^w/.test(flags) && only(String(file))) throw errno("ENOSPC"); return openSync(file, flags, ...rest); });
  return () => full.mock.restore();
}

describe("a full disk", { timeout: 60_000 }, () => {
  const make = (dir) => createVault({ dir, keeper: { masterKey: () => Buffer.alloc(32, 7) } });

  it("work stays in memory, is read from there, and is written once there is room", () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    const dir = folder();
    const vault = make(dir);
    const kept = [];
    vault.whenKept((name) => kept.push(name));
    vault.keep("docs/one", { n: 1 });
    const empty = fillDisk();
    vault.keep("docs/one", { n: 2 });
    vault.keep("docs/two", { n: 3 });
    assert.deepEqual([vault.read("docs/one"), vault.read("docs/two"), vault.list("docs"), vault.size("docs/two")], [{ n: 2 }, { n: 3 }, ["docs/one", "docs/two"], 7]);
    assert.deepEqual([vault.late(), vault.late("docs/one"), vault.late("docs/other")], [true, true, false]);
    mock.timers.tick(5_000);
    assert.deepEqual([vault.late(), kept, make(dir).read("docs/one")], [true, [], { n: 1 }], "tried again, and still refused");
    empty();
    mock.timers.tick(5_000);
    assert.deepEqual([vault.late(), kept], [false, ["docs/one", "docs/two"]]);
    assert.deepEqual([make(dir).read("docs/one"), make(dir).read("docs/two")], [{ n: 2 }, { n: 3 }]);
    assert.ok(!fs.readdirSync(path.join(dir, "docs")).some((name) => name.endsWith(".tmp")));
    assert.ok(!quiet.mock.calls.some(({ arguments: [said] }) => /"n"/.test(said)), "the log names the record, never its words");
  });

  it("work is held also when the log is on the same disk", () => {
    const vault = make(folder());
    const empty = fillDisk();
    quiet.mock.mockImplementation(() => { throw errno("ENOSPC"); });
    vault.keep("docs/one", { n: 1 });
    assert.deepEqual([vault.late("docs/one"), vault.read("docs/one")], [true, { n: 1 }]);
    empty();
    vault.flush();
    assert.equal(vault.late(), false);
  });

  it("a log that cannot be written does not end Cocoon", () => {
    // Node says so a moment later, and ends a program that does not listen.
    const compose = pathToFileURL(path.join(repoRoot, "packages/desktop/dist/main/services/compose.js")).href;
    const program = (more) => `${more}for (const out of [process.stdout, process.stderr]) out.emit("error", new Error("ENOSPC"));`;
    const ends = (more) => spawnSync(process.execPath, ["--input-type=module", "-e", program(more)]).status;
    assert.deepEqual([ends(""), ends(`await import(${JSON.stringify(compose)});`)], [1, 0]);
  });

  it("what is taken away meanwhile does not come back, and a later write is the one that counts", () => {
    const dir = folder();
    const vault = make(dir);
    const empty = fillDisk();
    vault.keep("docs/one", { n: 1 });
    vault.keep("docs/two", { n: 2 });
    vault.remove("docs/one");
    empty();
    vault.keep("docs/two", { n: 3 });
    assert.equal(vault.late(), false);
    vault.flush();
    assert.deepEqual([make(dir).list("docs"), make(dir).read("docs/two")], [["docs/two"], { n: 3 }]);
  });

  it("a setting or a file that is not written says so, and is not kept in silence", () => {
    const work = setup();
    fillDisk();
    for (const write of [() => work.vault.write("app/x", {}), () => work.vault.writeBytes("originals/x", Buffer.from("a")), () => work.settings.patch({ theme: "dark" })]) assert.throws(write, isDiskFull);
    assert.equal(work.settings.get().theme, "system");
    assert.equal(work.vault.late(), false);
    for (const error of [errno("ENOSPC"), errno("EDQUOT"), new Error("[Errno 28] No space left on device: '/x/y'"), new Error("database or disk is full")]) {
      const { status, body } = describeError(error);
      assert.deepEqual([status, body.error.message.en], [500, FULL]);
    }
    assert.match(describeError(errno("EIO")).body.error.message.en, /^Cocoon stopped on an error/);
  });

  it("a document says that it is not written, everywhere, and says it no more at the same revision", () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    const work = setup();
    const doc = work.start({ kind: "text", blocks: [p("a", "One.")] });
    assert.equal("unwritten" in doc, false);
    const empty = fillDisk();
    const next = work.docs.apply(doc.id, doc.revision, [{ op: "replace_block", blockId: "a", block: p("a", "Two.") }], { deviceId: "d", author: "user" });
    assert.deepEqual([next.unwritten, work.docs.get(doc.id).unwritten, work.docs.get(doc.id).content.blocks[0].runs[0].text], [true, true, "Two."]);
    empty();
    work.events.length = 0;
    mock.timers.tick(5_000);
    const told = work.events.filter(({ type }) => type === "doc").map((event) => event.doc);
    assert.deepEqual(told.map(({ id, revision, unwritten }) => [id, revision, unwritten]), [[doc.id, next.revision, undefined]]);
    assert.equal(work.vault.read(`docs/${doc.id}`).unwritten, undefined);
    assert.equal("unwritten" in work.docs.get(doc.id), false);
  });

  it("half a document leaves nothing behind", async () => {
    const work = setup();
    const asset = (id) => ({ id, bytes: Buffer.from(id), mime: "image/png" });
    work.files.open = async (target) => ({ title: "x", warnings: [], sourcePath: target, sourceSha256: null, content: { kind: "text", blocks: [p("a", "One.")] }, assets: [asset("one"), asset("two")] });
    fillDisk((file) => /docassets.*-1\.sealed/.test(file));
    await assert.rejects(work.docs.open(work.session.id, { path: "/ok/a.docx" }), isDiskFull);
    assert.deepEqual([work.vault.list("docassets"), work.vault.list("docs")], [[], []]);
    mock.restoreAll();
    const uploads = ["one", "two"].map((name) => work.docs.putUpload(`${name}.pdf`, Buffer.from(name)).uploadId);
    fillDisk((file) => /docuploads.*-1\.sealed/.test(file));
    assert.throws(() => work.docs.start(work.session.id, { kind: "text", uploads }), isDiskFull);
    assert.deepEqual([work.vault.list("docuploads"), work.vault.list("docs")], [[], []]);
  });

  it("an answer that needs the disk says why it stopped", async () => {
    const work = setup({ model: { ...saying("x"), generate: async () => { throw errno("ENOSPC"); } } });
    const m = await work.ask("Write two sentences about the garden");
    assert.deepEqual([m.status, m.error.message], ["failed", diskFull().words]);
  });

  it("quitting tries once more, and says when work is on no disk", async () => {
    const dataDir = folder();
    const cocoon = cocoonAt(dataDir);
    await cocoon.start();
    assert.equal(cocoon.unkept(), false);
    const made = [];
    const whileFull = () => {
      const empty = fillDisk((file) => file.includes("sessions"));
      made.push(cocoon.services.sessions.create({ origin: "desktop" }).id);
      assert.equal(cocoon.unkept(), true);
      empty();
    };
    whileFull();
    assert.equal(cocoon.unkept(), false, "asked again, it tries at once");
    whileFull();
    await cocoon.dispose();
    const again = cocoonAt(dataDir);
    for (const id of made) assert.doesNotThrow(() => again.services.sessions.get(id));
  });
});

describe("a file that does not open", () => {
  const dir = path.join(root, "files");
  fs.mkdirSync(dir);
  const file = (name, bytes = "words") => { const target = path.join(dir, name); fs.writeFileSync(target, bytes); return target; };
  const opener = (office = {}) => createOpener({ grants: { assert: (target) => target }, stash: { keep: () => {} }, office });
  const said = async (work) => { const error = await work.then(() => assert.fail("it opened"), (e) => e); assert.ok(error.words.fr); return error.words.en; };
  const refusing = (code) => mock.method(fsp, "readFile", async () => { throw errno(code); });

  it("closed, in use, out of reach or gone: each has its words", async () => {
    const target = file("plan.txt");
    const words = {
      EACCES: /^This computer does not let Cocoon open “plan\.txt”\. Another program may be using it/, EPERM: /^This computer does not let/, EBUSY: /^This computer does not let/,
      EIO: /^“plan\.txt” cannot be reached\. Check the disk or the network/, ETIMEDOUT: /cannot be reached/, ENOENT: /^“plan\.txt” is no longer there\.$/,
    };
    for (const [code, wanted] of Object.entries(words)) {
      const closed = refusing(code);
      assert.match(await said(opener().open(target, true)), wanted, code);
      closed.mock.restore();
    }
    assert.match(await said(opener().open(path.join(dir, "never.txt"), true)), /is no longer there/);
    assert.equal((await opener().open(target, true)).content.blocks[0].runs[0].text, "words");
  });

  it("empty, locked and damaged are told apart", async () => {
    for (const name of ["a.docx", "a.xlsx", "a.pdf", "a.txt"]) assert.match(await said(opener().open(file(name, ""), true)), /is empty\. If it is still being downloaded/, name);
    const container = Buffer.concat([Buffer.from("d0cf11e0a1b11ae1", "hex"), Buffer.alloc(600), Buffer.from("EncryptedPackage", "utf16le")]);
    for (const name of ["b.docx", "b.xlsx", "b.pptx"]) assert.match(await said(opener().open(file(name, container), true)), /is locked with a password\. Save a copy without the password/, name);
    assert.match(await said(opener().open(file("old.docx", container.subarray(0, 600)), true)), /could not be read\. It may be damaged\.$/);
    const saying = (message) => opener({ openSource: async () => { throw new Error(message); } });
    assert.match(await said(saying("c.pdf is protected by a password. Remove it.").open(file("c.pdf"), true)), /is locked with a password/);
    assert.match(await said(saying("c.pdf is damaged or is not a PDF.").open(file("c.pdf"), true)), /It may be damaged\.$/);
    assert.equal(await said(saying("[Errno 28] No space left on device").open(file("c.pdf"), true)), FULL);
  });

  it("a file that could not be written says when the disk is the reason", () => {
    assert.equal(fail.notWritten(errno("ENOSPC")).words.en, FULL);
    assert.match(fail.notWritten(errno("EIO")).words.en, /^The file could not be written\. Your work is still here\.$/);
    assert.equal(fail.searchFailed(errno("ENOSPC")).words.en, FULL);
  });
});

describe("a helper beside Cocoon", { timeout: 60_000 }, () => {
  /** A bridge whose Word helper is this script. */
  const bridgeTo = (script) => {
    const dir = folder();
    fs.writeFileSync(path.join(dir, "helper.cjs"), script);
    return new AdapterBridge({ docxCliPath: path.join(dir, "helper.cjs"), dataDir: dir });
  };

  it("ends with Cocoon", async () => {
    const note = path.join(folder(), "pid");
    const bridge = bridgeTo(`require("node:fs").writeFileSync(${JSON.stringify(note)}, String(process.pid)); setTimeout(() => {}, 30_000);`);
    const work = bridge.runDocxCli("one", "read", [], {});
    while (!fs.existsSync(note) || !fs.readFileSync(note, "utf8")) await wait(20);
    const start = performance.now();
    await bridge.close();
    assert.equal((await work).ok, false);
    assert.ok(performance.now() - start < 5_000);
    assert.throws(() => process.kill(Number(fs.readFileSync(note, "utf8")), 0));
  });

  it("ends with the whole of Cocoon", { skip: process.platform === "win32" }, async () => {
    const note = path.join(folder(), "pid");
    const python = path.join(folder(), "python");
    fs.writeFileSync(python, `#!/usr/bin/env node\nrequire("node:fs").writeFileSync(${JSON.stringify(note)}, String(process.pid)); setTimeout(() => {}, 30_000);`, { mode: 0o755 });
    const before = process.env.COCOON_PYTHON_BIN;
    process.env.COCOON_PYTHON_BIN = python;
    try {
      const cocoon = cocoonAt(folder());
      const work = assert.rejects(cocoon.services.files.openUpload("a.pdf", Buffer.from("%PDF-1.7")));
      while (!fs.existsSync(note) || !fs.readFileSync(note, "utf8")) await wait(20);
      const start = performance.now();
      await cocoon.dispose();
      await work;
      assert.ok(performance.now() - start < 10_000);
      assert.throws(() => process.kill(Number(fs.readFileSync(note, "utf8")), 0));
    } finally {
      if (before === undefined) delete process.env.COCOON_PYTHON_BIN;
      else process.env.COCOON_PYTHON_BIN = before;
    }
  });

  it("that takes too long is stopped, and the file is called too large", async () => {
    const stash = { root, withFolder: (work) => work(root) };
    const office = createOffice({ runPythonAdapter: async (_id, command) => (command === "policy_grant" ? { ok: true, json: { ok: true, result: {} } } : { ok: false, cancelled: true, stdout: "", stderr: "" }) }, stash);
    const { parse } = createOpener({ grants: {}, stash: { keep: () => {} }, office });
    await assert.rejects(parse("long.pdf", Buffer.from("%PDF-1.7"), false), (error) => /is too large to open here/.test(error.words.en));
  });
});

/** Stands in for llama-server: says a piece each 300 ms, and what `mode` asks. */
const FAKE_SERVER = `#!/usr/bin/env node
if (process.argv.includes("--list-devices")) process.exit(); // No card here.
const value = (name) => process.argv[process.argv.indexOf(name) + 1];
setTimeout(() => process.exit(), 30_000);
require("node:http").createServer(async (req, res) => {
  if (!req.url.endsWith("/chat/completions")) return res.writeHead(200).end(JSON.stringify({ model_path: value("-m") }));
  let body = ""; for await (const part of req) body += part;
  const [mode] = JSON.parse(body).messages.at(-1).content.split(" ");
  const say = (frame) => res.write("data: " + JSON.stringify(frame) + "\\n\\n");
  const word = (content) => say({ choices: [{ index: 0, delta: { content } }] });
  const wait = () => new Promise((go) => setTimeout(go, 300));
  if (mode === "mute") return;
  res.writeHead(200, { "content-type": "text/event-stream" });
  res.flushHeaders();
  if (mode === "reads") await new Promise((go) => setTimeout(go, 3000));
  for (let i = 1; i <= 10; i += 1) { await wait(); word(i + " "); if (mode === "hangs" && i === 2) return void setInterval(() => res.write(":\\n\\n"), 100); }
  res.end("data: [DONE]\\n\\n");
}).listen(Number(value("--port")), value("--host"));
`;

// Windows cannot start a script as if it were a program.
describe("a slow model server", { skip: process.platform === "win32", timeout: 60_000 }, () => {
  const dir = path.join(root, "server");
  let runtime;
  beforeEach(async () => {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "llama-server"), FAKE_SERVER, { mode: 0o755 });
    fs.writeFileSync(path.join(dir, "a.gguf"), "model");
    runtime = new LlamaServerRuntime({ modelGuard: new SingleModelGuard() });
    await runtime.start({
      binaryPath: path.join(dir, "llama-server"), modelPath: path.join(dir, "a.gguf"), stateDir: dir, skipHardwareHostProbes: true, startupTimeoutMs: 20_000, env: { PATH: process.env.PATH },
      hardwareOverrides: { totalRamGb: 16, gpu: { available: true, backend: "metal", name: "Test GPU", unifiedMemory: true, vramGb: 12 }, storage: { freeDiskGb: 100 } },
    });
  });
  afterEach(() => runtime.stop());
  const ask = (content) => runtime.streamChatCompletion({ messages: [{ role: "user", content }], timeoutMs: 600, onToken: () => {} });

  it("that still writes, or still reads, is waited for, however long the whole takes", async () => {
    assert.equal((await ask("writes")).content.trim(), "1 2 3 4 5 6 7 8 9 10");
    // Three seconds in silence: too long for a few words, not for a hundred letters.
    assert.equal((await ask(`reads ${"a".repeat(100)}`)).content.trim(), "1 2 3 4 5 6 7 8 9 10");
    await assert.rejects(ask("reads"), /timed out/);
  });

  it("the time to read counts once: after the first word, a long request is not waited for any longer", async () => {
    const start = performance.now();
    await assert.rejects(ask(`hangs ${"a".repeat(1000)}`), /timed out/);
    assert.ok(performance.now() - start < 5_000);
  });

  for (const mode of ["hangs", "mute"]) it(`that says nothing ${mode === "mute" ? "at all" : "any more"} is left`, async () => {
    const start = performance.now();
    await assert.rejects(ask(mode), /timed out/);
    assert.ok(performance.now() - start < 5_000);
  });
});
