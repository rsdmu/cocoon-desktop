import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { setTimeout as wait } from "node:timers/promises";

import {
  LlamaServerRuntime,
  MemoryPreflightError,
  SingleModelGuard,
  SingleModelInvariantError,
} from "../packages/inference/dist/index.js";
import { endLeftServer } from "../packages/inference/dist/leftServer.js";

/**
 * Stands in for llama-server: writes down each launch, cannot use a GPU, and answers /health.
 * A model named gpu-loads or cpu-loads never finishes loading there. A card called Card0 works, and Card1 does not.
 */
const FAKE_SERVER = `#!/usr/bin/env node
const args = process.argv.slice(2);
const value = (name) => args[args.indexOf(name) + 1];
require("node:fs").appendFileSync("launches.log", process.pid + " " + (value("-ngl") === "0" ? 0 : 99) + "\\n");
require("node:fs").writeFileSync("hints", process.env.LLAMA_ARG_PROMPT_HINTS ?? "");
const onGpu = args.includes("-ngl") ? value("-ngl") !== "0" : value("--device") !== "Card0";
const loading = value("-m").endsWith(onGpu ? "gpu-loads.gguf" : "cpu-loads.gguf");
if (onGpu && !loading) {
  console.error("no GPU here");
  process.exit(1);
}
require("node:http")
  .createServer((_, res) => res.writeHead(loading ? 503 : 200).end(JSON.stringify({ model_path: value("-m") })))
  .listen(Number(value("--port")), value("--host"));
`;

const HARDWARE = {
  totalRamGb: 16,
  gpu: { available: true, backend: "metal", name: "Test GPU", unifiedMemory: true, vramGb: 12 },
  storage: { freeDiskGb: 100 },
};

const isAlive = (pid) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

// Windows cannot start a script as if it were a program.
describe("One model at a time", { skip: process.platform === "win32" }, () => {
  let dir;
  let guard;
  let runtime;

  const launches = () =>
    fs.readFileSync(path.join(dir, "launches.log"), "utf8").trim().split("\n").filter(Boolean)
      .map((line) => ({ pid: Number(line.split(" ")[0]), gpuLayers: Number(line.split(" ")[1]) }));
  const options = (model, more = {}) => ({
    binaryPath: path.join(dir, "llama-server"),
    modelPath: path.join(dir, model),
    hardwareOverrides: HARDWARE,
    skipHardwareHostProbes: true,
    startupTimeoutMs: 20_000,
    env: { PATH: process.env.PATH },
    ...more,
  });
  const launched = async (count) => {
    for (let i = 0; i < 250 && launches().length < count; i++) await wait(20);
    assert.equal(launches().length, count);
  };

  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-one-model-"));
    fs.writeFileSync(path.join(dir, "llama-server"), FAKE_SERVER, { mode: 0o755 });
    for (const model of ["a.gguf", "b.gguf", "gpu-loads.gguf", "cpu-loads.gguf"]) fs.writeFileSync(path.join(dir, model), "model");
  });
  beforeEach(() => {
    fs.writeFileSync(path.join(dir, "launches.log"), "");
    guard = new SingleModelGuard();
    runtime = new LlamaServerRuntime({ modelGuard: guard });
  });
  afterEach(async () => {
    await runtime.stop();
    for (const { pid } of launches()) if (isAlive(pid)) process.kill(pid, "SIGKILL");
  });
  after(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("keeps the place of a model that fell back to the CPU, until it stops", async () => {
    const health = await runtime.start(options("a.gguf"));
    assert.equal(health.cpuFallbackTriggered, true);
    assert.deepEqual(launches().map((one) => one.gpuLayers > 0), [true, false]);

    const other = new LlamaServerRuntime({ modelGuard: guard });
    try {
      await assert.rejects(other.start(options("b.gguf")), SingleModelInvariantError);
      await assert.rejects(runtime.start(options("b.gguf")), SingleModelInvariantError);
      assert.equal(launches().length, 2);

      await runtime.stop();
      assert.equal((await other.start(options("b.gguf", { forceCpu: true }))).status, "ready");
    } finally {
      await other.stop();
    }
  });

  describe("on the graphics card of a PC", () => {
    const on = (device) => options("a.gguf", { hardwareOverrides: { ...HARDWARE, platformId: "linux-x64", gpu: { available: true, backend: "vulkan", name: "Card", device, unifiedMemory: false, vramGb: 12 } } });
    const usesCard = () => launches().map((one) => one.gpuLayers > 0);
    const falls = async () => {
      process.kill(launches().at(-1).pid, "SIGKILL");
      for (let i = 0; i < 250 && runtime.isRunning(); i++) await wait(20);
    };

    it("goes back to the card after a stop, and after the first fall", async () => {
      for (const end of [() => runtime.stop(), () => runtime.stop(), falls]) {
        await runtime.start(on("Card0"));
        await end();
      }
      assert.equal((await runtime.start(on("Card0"))).executionMode, "gpu");
      assert.deepEqual(usesCard(), [true, true, true, true]);
    });

    it("leaves the card alone after the second fall", async () => {
      await runtime.start(on("Card0"));
      await falls();
      await runtime.start(on("Card0"));
      runtime.fell(); // It lives, and answers nothing any more.
      await runtime.stop();
      assert.equal((await runtime.start(on("Card0"))).executionMode, "cpu");
      assert.deepEqual(usesCard(), [true, true, false]);
    });

    it("does not try again a card that did not start", async () => {
      assert.equal((await runtime.start(on("Card1"))).executionMode, "cpu");
      await runtime.stop();
      await runtime.start(on("Card1"));
      assert.deepEqual(usesCard(), [true, false, false]);
    });
  });

  it("tells the engine to add no words of its own to a request, whatever its surroundings say", async () => {
    await runtime.start(options("a.gguf", { forceCpu: true, env: { PATH: process.env.PATH, LLAMA_ARG_PROMPT_HINTS: "on" } }));
    assert.equal(fs.readFileSync(path.join(dir, "hints"), "utf8"), "off");
  });

  describe("a server whose Cocoon was killed", () => {
    /** What the next Cocoon finds: the server of this one, and its note with the changes given. */
    const leave = async (change) => {
      const stateDir = fs.mkdtempSync(path.join(dir, "state-"));
      const note = path.join(stateDir, "engine-running.json");
      const first = new LlamaServerRuntime();
      const { pid } = await first.start(options("a.gguf", { stateDir }));
      fs.writeFileSync(note, JSON.stringify({ ...JSON.parse(fs.readFileSync(note, "utf8")), ...change }));
      return { pid, note, stateDir, first };
    };
    const dead = () => spawnSync(process.execPath, ["-e", ""]).pid;

    it("is ended before the next one starts", async () => {
      const { pid, stateDir } = await leave({ owner: dead() });
      const next = await runtime.start(options("b.gguf", { stateDir }));
      assert.equal(isAlive(pid), false);
      assert.equal(isAlive(next.pid), true);
    });
    it("is ended even when the next one does not fit in memory", async () => {
      const { pid, stateDir } = await leave({ owner: dead() });
      const tiny = { ...HARDWARE, totalRamGb: 0.001, storage: { freeDiskGb: 0 }, gpu: { available: false } };
      await assert.rejects(runtime.start(options("b.gguf", { stateDir, hardwareOverrides: tiny })), MemoryPreflightError);
      assert.equal(isAlive(pid), false);
    });
    it("is left alone while its Cocoon lives, or when its place was taken by something else", async () => {
      for (const change of [{ owner: process.ppid }, { owner: dead(), model: "/elsewhere/a.gguf" }, { owner: dead(), port: 9 }]) {
        const { pid, stateDir, first } = await leave(change);
        await runtime.start(options("b.gguf", { stateDir }));
        assert.equal(isAlive(pid), true, JSON.stringify(change));
        await runtime.stop();
        await first.stop();
      }
    });
    it("leaves no note when it is stopped, and a note that cannot be read stops nothing", async () => {
      const { note, stateDir, first } = await leave({});
      await first.stop();
      assert.equal(fs.existsSync(note), false);
      for (const words of ["", "null", '{"pid":0,"port":1,"owner":0,"model":"x"}']) {
        fs.writeFileSync(note, words);
        await runtime.start(options("a.gguf", { stateDir }));
        await runtime.stop();
      }
    });
    it("a note that names a whole group of programs ends none", async (t) => {
      const props = http.createServer((_req, res) => res.end(JSON.stringify({ model_path: "a.gguf" }))).listen(0, "127.0.0.1");
      await once(props, "listening");
      const stateDir = fs.mkdtempSync(path.join(dir, "group-"));
      const owner = dead();
      const kill = process.kill.bind(process);
      const ended = [];
      // Nothing is really ended here, whatever the code does: such a number would stop this computer's session.
      t.mock.method(process, "kill", (pid, signal) => (pid > 1 ? kill(pid, signal) : signal ? ended.push([pid, signal]) : true));
      for (const pid of [-1, 0, 1]) {
        fs.writeFileSync(path.join(stateDir, "engine-running.json"), JSON.stringify({ pid, port: props.address().port, model: "a.gguf", owner }));
        await endLeftServer(stateDir);
      }
      props.close();
      assert.deepEqual(ended, []);
    });
    it("keeps the note of the server that came after", async () => {
      const { note, stateDir, first } = await leave({});
      const next = await runtime.start(options("b.gguf", { stateDir }));
      await first.stop();
      assert.equal(JSON.parse(fs.readFileSync(note, "utf8")).pid, next.pid);
    });
  });

  it("starts again after a stop that failed", async () => {
    const release = guard.releasePersistentModel.bind(guard);
    guard.releasePersistentModel = (model) => {
      guard.releasePersistentModel = release;
      release(model);
      throw new Error("no way to stop");
    };
    await runtime.start(options("a.gguf", { forceCpu: true }));
    await assert.rejects(runtime.stop(), /no way to stop/);
    assert.equal((await runtime.start(options("b.gguf", { forceCpu: true }))).status, "ready");
    await runtime.stop();
    assert.equal(launches().some(({ pid }) => isAlive(pid)), false);
  });

  it("gives the place back when the running server dies", async () => {
    const { pid } = await runtime.start(options("a.gguf", { forceCpu: true }));
    process.kill(pid, "SIGKILL");
    for (let i = 0; i < 100 && runtime.isRunning(); i++) await wait(20);
    assert.equal(guard.getActiveModelPath(), null);
    assert.equal((await runtime.start(options("b.gguf", { forceCpu: true }))).status, "ready");
  });

  it("leaves the running model as it is when another one does not fit in memory", async () => {
    const { pid } = await runtime.start(options("a.gguf", { forceCpu: true }));
    const tooSmall = { forceCpu: true, hardwareOverrides: { ...HARDWARE, totalRamGb: 2 } };
    await assert.rejects(runtime.start(options("b.gguf", tooSmall)), MemoryPreflightError);

    const health = await runtime.health();
    assert.equal(health.status, "ready");
    assert.equal(health.lastError, undefined);
    assert.equal((await runtime.start(options("a.gguf", { forceCpu: true }))).pid, pid);
    assert.equal(launches().length, 1);

    await runtime.stop();
    assert.equal(isAlive(pid), false);
  });

  it("says why when nothing runs and the model does not fit in memory", async () => {
    const tooSmall = { hardwareOverrides: { ...HARDWARE, totalRamGb: 2 } };
    await assert.rejects(runtime.start(options("a.gguf", tooSmall)), MemoryPreflightError);
    const health = await runtime.health();
    assert.equal(health.status, "error");
    assert.match(health.lastError, /RAM/);
  });

  for (const [when, model, count] of [["the GPU launch", "gpu-loads.gguf", 1], ["the CPU retry", "cpu-loads.gguf", 2]]) {
    it(`ends the start when it is stopped during ${when}`, async () => {
      const starting = assert.rejects(runtime.start(options(model)), /start cancelled/);
      await launched(count);
      await runtime.stop();
      await starting;

      assert.equal(launches().length, count);
      assert.equal(launches().some(({ pid }) => isAlive(pid)), false);
      assert.equal((await runtime.health()).status, "stopped");
      assert.equal(guard.getActiveModelPath(), null);
    });

    it(`starts again right after a stop during ${when}`, async () => {
      const starting = assert.rejects(runtime.start(options(model)), /start cancelled/);
      await launched(count);
      const stopping = runtime.stop();
      const { pid } = await runtime.start(options("a.gguf", { forceCpu: true }));
      await Promise.all([starting, stopping]);

      const health = await runtime.health();
      assert.deepEqual([health.status, health.pid], ["ready", pid]);
      assert.equal(path.basename(guard.getActiveModelPath()), "a.gguf");
      assert.deepEqual(launches().filter((one) => isAlive(one.pid)).map((one) => one.pid), [pid]);
    });
  }
});
