// The model of this computer while it loads: one server, whoever asks, and none left behind.
import assert from "node:assert/strict";
import childProcess from "node:child_process";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { resolveLlamaServerBinary, resolveRuntimeModel } from "../../packages/inference/dist/index.js";
import { load } from "./_dist.mjs";

const { AdapterBridge } = await load("adapterBridge.js");
const { resolveRuntimePaths } = await load("runtimePaths.js");
const { compose } = await load("services/compose.js");
const { createLocalModel } = await load("services/localModel.js");
const { createNodeHost } = await load("services/hostNode.js");
const { createFileKeeper } = await load("gateway/keeper.js");

/** Stands in for llama-server: writes down each launch, and loads until a file named « ready » is there. */
const FAKE_SERVER = `#!/usr/bin/env node
if (process.argv.includes("--list-devices")) process.exit(); // No card here.
const fs = require("node:fs");
const value = (name) => process.argv[process.argv.indexOf(name) + 1];
fs.appendFileSync("launches.log", process.pid + "\\n");
if (fs.existsSync("dead")) process.exit(1);
setTimeout(() => process.exit(), 30_000); // A test that fails leaves nothing behind.
// « broken » holds how many servers can no longer work: they say they are well and refuse every request.
const broken = fs.existsSync("broken") ? Number(fs.readFileSync("broken", "utf8")) : 0;
const bad = fs.readFileSync("launches.log", "utf8").split("\\n").filter(Boolean).length <= broken;
const piece = (content) => "data: " + JSON.stringify({ choices: [{ index: 0, delta: { content } }] }) + "\\n\\n";
require("node:http")
  .createServer(async (req, res) => {
    if (!req.url.endsWith("/chat/completions")) return res.writeHead(fs.existsSync("ready") ? 200 : 503).end("{}");
    let asked = "";
    for await (const part of req) asked += part;
    if (asked.includes("not this one")) return res.writeHead(500).end(JSON.stringify({ error: { code: 500, message: "Conflicting settings" } }));
    const { stream } = JSON.parse(asked);
    if (bad && !(stream && fs.existsSync("late"))) return res.writeHead(500).end(JSON.stringify({ error: { code: 500, message: "Compute error." } }));
    if (!stream) return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ choices: [{ message: { content: "Hi" } }] }));
    res.writeHead(200, { "content-type": "text/event-stream" }).write(piece("Good "));
    if (bad) return res.end("data: " + JSON.stringify({ error: { code: 500, message: "Compute error." } }) + "\\n\\n");
    res.end(piece("morning.") + "data: [DONE]\\n\\n");
  })
  .listen(Number(value("--port")), value("--host"));
`;

const root = fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-warm-"));
fs.writeFileSync(path.join(root, "llama-server"), FAKE_SERVER, { mode: 0o755 });
for (const model of ["a.gguf", "b.gguf"]) fs.writeFileSync(path.join(root, model), "model");

/**
 * A real model must never be loaded from here. These two names come before any search, and stay
 * until the process ends: work that is late finds the fakes or nothing.
 */
process.env.COCOON_LLAMA_SERVER_BIN = path.join(root, "llama-server");
const use = (model) => {
  process.env.COCOON_MODEL_PATH = path.join(root, model);
  for (const found of [resolveLlamaServerBinary().path, resolveRuntimeModel().modelPath]) assert.equal(path.dirname(found), root);
};
use("a.gguf");
/** And no program outside the folder can be started, whatever the code finds. */
const { spawn } = childProcess;
childProcess.spawn = (program, ...rest) => {
  assert.equal(path.dirname(program), root, `${program} is not a fake`);
  return spawn(program, ...rest);
};
syncBuiltinESMExports();

const isAlive = (pid) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

// Windows cannot start a script as if it were a program.
describe("the model while it loads", { skip: process.platform === "win32" }, () => {
  let bridge;

  const launches = () => fs.readFileSync(path.join(root, "launches.log"), "utf8").split("\n").filter(Boolean).map(Number);
  const alive = () => launches().filter(isAlive);
  const launched = async (count) => {
    for (let i = 0; i < 500 && launches().length < count; i++) await wait(20);
    assert.equal(launches().length, count);
  };
  const finishLoading = () => fs.writeFileSync(path.join(root, "ready"), "");

  beforeEach(() => {
    fs.writeFileSync(path.join(root, "launches.log"), "");
    for (const name of ["ready", "broken", "late", "dead"]) fs.rmSync(path.join(root, name), { force: true });
    use("a.gguf");
    bridge = new AdapterBridge(resolveRuntimePaths(path.join(root, "data")));
  });
  afterEach(async () => {
    await bridge.dispose();
    for (const pid of alive()) process.kill(pid, "SIGKILL");
  });
  after(() => fs.rmSync(root, { recursive: true, force: true }));

  it("is started once for two requests", async () => {
    const both = Promise.all([bridge.acquireWarmLlamaSession("one"), bridge.acquireWarmLlamaSession("two")]);
    await launched(1);
    finishLoading();
    const [one, two] = await both;
    assert.equal(one.runtime, two.runtime);
    assert.equal(launches().length, 1);
  });

  it("ends before another model begins, and the first request takes the new one", async () => {
    const one = bridge.acquireWarmLlamaSession("one");
    await launched(1);
    use("b.gguf");
    const two = bridge.acquireWarmLlamaSession("two");
    await launched(2);
    assert.deepEqual(alive(), launches().slice(1));
    finishLoading();
    for (const session of await Promise.all([one, two])) assert.equal((await session.runtime.health()).modelFilename, "b.gguf");
    assert.equal(launches().length, 2);
  });

  it("that does not start leaves its reason, until it starts", async () => {
    finishLoading();
    fs.writeFileSync(path.join(root, "dead"), "");
    assert.equal(await bridge.acquireWarmLlamaSession("one"), null);
    assert.ok(bridge.startError instanceof Error);
    fs.rmSync(path.join(root, "dead"));
    assert.ok(await bridge.acquireWarmLlamaSession("two"));
    assert.equal(bridge.startError, null);
  });

  it("starts again for a request that waits when its files were replaced, not for one that was cancelled", async () => {
    const waiting = bridge.acquireWarmLlamaSession("waiting");
    const cancelled = bridge.acquireWarmLlamaSession("cancelled");
    await launched(1);
    bridge.cancel("cancelled");
    await bridge.dispose();
    assert.equal(await cancelled, null);
    await launched(2);
    finishLoading();
    assert.ok((await waiting).runtime.isRunning());

    bridge.cancel("late");
    await bridge.dispose();
    assert.equal(await bridge.acquireWarmLlamaSession("late"), null);
    assert.deepEqual(alive(), []);
  });

  it("is started again when it refuses every request, and the person sees one answer", async () => {
    finishLoading();
    const model = createLocalModel({ bridge });
    const ask = async (content = "Hello") => {
      const said = [];
      const input = { requestId: `r${Math.random()}`, system: "", messages: [{ role: "user", content }], signal: new AbortController().signal, onDelta: (words) => said.push(words) };
      const answer = await model.generate(input).catch((error) => error.code);
      return [answer, said.join("")];
    };
    fs.writeFileSync(path.join(root, "broken"), "1");
    assert.deepEqual(await ask(), ["Good morning.", "Good morning."]);
    assert.equal(launches().length, 2);
    assert.deepEqual(await ask(), ["Good morning.", "Good morning."]);
    assert.equal(launches().length, 2, "a server that works is kept");

    await bridge.dispose();
    fs.writeFileSync(path.join(root, "broken"), "4");
    assert.deepEqual(await ask(), ["model_failed", ""], "asked again once, not for ever");
    assert.equal(launches().length, 4);
    assert.deepEqual(await ask(), ["Good morning.", "Good morning."]);

    await bridge.dispose();
    fs.writeFileSync(path.join(root, "broken"), "6");
    fs.writeFileSync(path.join(root, "late"), "");
    assert.deepEqual(await ask(), ["model_failed", "Good "], "words already shown are not said twice");
    assert.deepEqual(await ask(), ["Good morning.", "Good morning."]);
    assert.equal(launches().length, 7);
    assert.equal(alive().length, 1);
  });

  it("is kept when it refuses one request and answers the others", async () => {
    finishLoading();
    const model = createLocalModel({ bridge });
    const ask = (content) => model.generate({ requestId: `r${Math.random()}`, system: "", messages: [{ role: "user", content }], signal: new AbortController().signal, onDelta: () => undefined }).catch((error) => error.code);
    const strong = await model.local(new AbortController().signal);
    const askStrong = (content) => strong.generate({ messages: [{ role: "user", content }], kind: "write", maxTokens: 20, signal: new AbortController().signal }).then((result) => result.text, (error) => error.code);
    for (const one of [ask, askStrong]) {
      assert.equal(await one("Hello"), "Good morning.");
      assert.equal(await one("not this one"), "model_failed");
      assert.equal(await one("Hello"), "Good morning.");
    }
    assert.equal(launches().length, 1);
  });

  it("is gone when the app quits, and no answer says it failed", async () => {
    const dataDir = path.join(root, "app");
    const cocoon = compose({
      dataDir,
      ownDataDir: true,
      host: createNodeHost(async () => assert.fail("nothing opens by itself")),
      keeper: createFileKeeper(dataDir),
      version: "9.9.9",
      ports: { port: 0, wordPort: 0, phonePort: 0 },
    });
    const { engine, sessions } = cocoon.services;
    const device = { id: "dev", kind: "desktop", scope: { sessionId: null, docId: null, canEdit: true, canApprove: true } };
    const ask = () => engine.send(sessions.create({}).id, { text: "What is a permit?" }, device).assistant.id;
    try {
      const asked = [ask(), ask(), ask()];
      await launched(1);
      engine.stop(asked[0]);
      await cocoon.dispose();
      await wait(500);
      assert.deepEqual(asked.map((id) => sessions.getMessage(id)).map(({ status, error }) => [status, error]), asked.map(() => ["stopped", undefined]));
      assert.equal(launches().length, 1);
      assert.deepEqual(alive(), []);
    } finally {
      await cocoon.dispose();
    }
  });
});
