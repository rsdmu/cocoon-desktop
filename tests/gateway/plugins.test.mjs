import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { createRequire } from "node:module";
import { load, repoRoot } from "./_dist.mjs";

const { zipSync, strToU8 } = createRequire(path.join(repoRoot, "packages/desktop/package.json"))("fflate");
const { createPlugins } = await load("gateway/plugins/index.js");
const { parseManifest } = await load("gateway/plugins/manifest.js");
const validateManifest = (value) => parseManifest(Buffer.from(JSON.stringify(value)));

const fixture = path.join(repoRoot, "tests/fixtures/plugins/reference");
const base = JSON.parse(fs.readFileSync(path.join(fixture, "cocoon-plugin.json"), "utf8"));
const signal = new AbortController().signal;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(check, what, ms = 60_000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(15)) if (check()) return;
  assert.fail(`waited too long: ${what}`);
}
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

let root;
let n = 0;
let open = [];

function world(over = {}) {
  const dataDir = over.dataDir ?? path.join(root, `data${++n}`);
  const store = over.store ?? new Map();
  const events = [];
  const vault = {
    read: (k) => (store.has(k) ? JSON.parse(store.get(k)) : null),
    write: (k, v) => void store.set(k, JSON.stringify(v)),
    remove: (k) => void store.delete(k),
    list: (folder) => [...store.keys()].filter((k) => k.startsWith(`${folder}/`)).map((k) => k.slice(folder.length + 1)),
    size: () => 0,
    readBytes: () => null,
    writeBytes: () => undefined,
  };
  const uploads = over.uploads ?? new Map();
  const plugins = createPlugins({
    vault,
    bus: { emit: (e) => events.push(e), on: () => () => undefined },
    dataDir,
    bundledDir: over.bundledDir ?? path.join(root, "none"),
    getUpload: (id) => ({ name: "p.zip", bytes: Buffer.from(uploads.get(id)) }),
    timings: { startMs: 30_000, callMs: 30_000, killMs: 300, idleMs: 60_000, backoffMs: 10, ...over.timings },
  });
  open.push(plugins);
  return { plugins, events, store, dataDir, uploads, get: (id = "reference") => plugins.list().find((p) => p.id === id) };
}

function folder(manifest = {}, files = {}) {
  const dir = path.join(root, `src${++n}`);
  fs.cpSync(fixture, dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "cocoon-plugin.json"), JSON.stringify({ ...base, ...manifest }));
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), content);
  return dir;
}

async function on(w, mode = "normal", more = {}) {
  await w.plugins.install({ path: fixture });
  await w.plugins.accept("reference");
  const state = path.join(root, `state${++n}`);
  await w.plugins.patch("reference", { enabled: true, settings: { mode, state, ...more } });
  await until(() => w.get().state !== "starting", "start");
  const lines = () => (fs.existsSync(state) ? fs.readFileSync(state, "utf8").trim().split("\n") : []);
  return { lines, starts: () => lines().filter((l) => l.startsWith("start")), pid: () => Number(lines().filter((l) => l.startsWith("start")).at(-1).split(" ")[1]) };
}
const refused = (code, words) => (error) => {
  assert.equal(error.code, code, error.message);
  assert.ok(error.words.en && error.words.fr);
  if (words) assert.match(error.words.en, words);
  return true;
};
const zipOf = (files) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, typeof v === "string" ? strToU8(v) : v])));
const good = () => ({ "cocoon-plugin.json": JSON.stringify(base), "server.mjs": fs.readFileSync(path.join(fixture, "server.mjs"), "utf8") });

before(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-plugins-")));
});
beforeEach(async () => {
  await Promise.all(open.map((p) => p.dispose()));
  open = [];
});
after(async () => {
  await Promise.all(open.map((p) => p.dispose()));
  fs.rmSync(root, { recursive: true, force: true });
});

/** Without these a program does not start on Windows; none is a secret. */
const WINDOWS_NEEDS = ["HOMEDRIVE", "HOMEPATH", "LOGONSERVER", "PATHEXT", "SYSTEMDRIVE", "SYSTEMROOT", "TEMP", "TMP", "USERDOMAIN", "USERNAME", "USERPROFILE", "WINDIR"];

describe("manifest", () => {
  const bad = (change, words) => assert.throws(() => validateManifest({ ...structuredClone(base), ...change }), refused("bad_request", words));
  it("accepts a complete manifest", () => assert.equal(validateManifest(structuredClone(base)).id, "reference"));
  it("says what is wrong and where", () => {
    bad({ id: "../x" }, /id: must hold only small letters/);
    bad({ colour: 1 }, /colour: is not a known field/);
    bad({ name: { en: "A" } }, /name\.fr: is missing/);
    bad({ version: "one" }, /version: must look like 1\.0\.0/);
    bad({ homepage: "javascript:x" }, /homepage: must start with https/);
    bad({ permissions: { network: ["https://x/y"], files: "none", externalActions: [] } }, /permissions\.network/);
    bad({ commands: [{ ...base.commands[0], appliesTo: ["pdf"] }] }, /appliesTo/);
    bad({ mcpServers: { a: { command: "/bin/sh" } } }, /name of a program/);
    bad({ mcpServers: { a: { command: "${pluginDir}/../sh" } } }, /name of a program/);
    bad({ mcpServers: { a: { command: "node", args: ["${setting.token}"] } } }, /cannot be used here/);
    bad({ mcpServers: { a: { command: "node", env: { A: "${setting.nope}" } } } }, /cannot be used here/);
    bad({ settings: [{ key: "k", label: { en: "a", fr: "a" }, type: "secret", default: "x" }] }, /secret cannot have a default/);
    assert.throws(() => validateManifest([]), refused("bad_request", /the file: must be an object/));
  });
});

describe("installation", () => {
  it("copies a folder, runs nothing, waits for the person, then stays off", async () => {
    const w = world();
    const p = await w.plugins.install({ path: fixture });
    assert.deepEqual([p.state, p.enabled, p.source, p.tools], ["review", false, "installed", []]);
    assert.ok(!("previous" in p));
    assert.ok(fs.existsSync(path.join(w.dataDir, "plugins/reference/server.mjs")));
    await assert.rejects(w.plugins.patch("reference", { enabled: true }), refused("not_allowed", /accept/));
    assert.deepEqual(w.plugins.guidance("en"), []);
    assert.throws(() => w.plugins.command("reference", "shorten"), refused("not_allowed"));
    const accepted = await w.plugins.accept("reference");
    assert.deepEqual([accepted.state, accepted.enabled], ["off", false]);
    assert.equal(w.events.at(-1).type, "plugin");
  });

  it("installs a zip, also when it holds one folder", async () => {
    const w = world();
    w.uploads.set("a", zipOf(good()));
    w.uploads.set("b", zipOf(Object.fromEntries(Object.entries(good()).map(([k, v]) => [`reference-1/${k}`, v]))));
    for (const uploadId of ["a", "b"]) assert.equal((await w.plugins.install({ uploadId })).state, "review");
    assert.deepEqual(fs.readdirSync(path.join(w.dataDir, "plugins")), ["reference"]);
  });

  it("refuses hostile zips and leaves nothing behind", async () => {
    const w = world();
    const cases = {
      parent: zipOf({ ...good(), "../evil.txt": "x" }),
      deep: zipOf({ ...good(), "a/../../evil.txt": "x" }),
      absolute: zipOf({ ...good(), "/tmp/evil.txt": "x" }),
      windows: zipOf({ ...good(), "..\\evil.txt": "x" }),
      drive: zipOf({ ...good(), "C:evil.txt": "x" }),
      twice: zipOf({ ...good(), "Server.mjs": "x" }),
      both: zipOf({ ...good(), "server.mjs/x": "x" }),
      link: zipSync({ ...Object.fromEntries(Object.entries(good()).map(([k, v]) => [k, strToU8(v)])), "l": [strToU8("/etc/passwd"), { os: 3, attrs: 0o120777 << 16 }] }),
      garbage: Buffer.from("not a zip"),
      none: zipOf({ "readme.md": "x" }),
    };
    for (const [name, bytes] of Object.entries(cases)) {
      w.uploads.set(name, bytes);
      await assert.rejects(w.plugins.install({ uploadId: name }), refused("bad_request"), name);
    }
    // A declared size that lies: 5 MB of zeros said to be 10 bytes.
    const lie = Buffer.from(zipOf({ ...good(), "z.bin": new Uint8Array(5 * 1024 * 1024) }));
    const at = lie.lastIndexOf(Buffer.from("z.bin")) - 46;
    lie.writeUInt32LE(10, at + 24);
    w.uploads.set("lie", lie);
    await assert.rejects(w.plugins.install({ uploadId: "lie" }), refused("bad_request"));
    w.uploads.set("bomb", zipOf({ ...good(), "z.bin": new Uint8Array(21 * 1024 * 1024) }));
    await assert.rejects(w.plugins.install({ uploadId: "bomb" }), refused("too_large"));
    w.uploads.set("many", zipOf({ ...good(), ...Object.fromEntries(Array.from({ length: 3001 }, (_, i) => [`f${i}`, "x"])) }));
    await assert.rejects(w.plugins.install({ uploadId: "many" }), refused("too_large"));
    assert.deepEqual(w.plugins.list(), []);
    assert.deepEqual(fs.readdirSync(path.join(w.dataDir, "plugins")), []);
    assert.ok(!fs.existsSync(path.join(w.dataDir, "evil.txt")));
  });

  it("refuses links in a folder, a missing server file and bad paths", async () => {
    const w = world();
    const linked = folder();
    fs.symlinkSync("/etc/passwd", path.join(linked, "l"));
    await assert.rejects(w.plugins.install({ path: linked }), refused("bad_request", /link/));
    await assert.rejects(w.plugins.install({ path: folder({ mcpServers: { a: { command: "node", args: ["${pluginDir}/no.mjs"] } } }) }), refused("bad_request", /not in the plugin/));
    await assert.rejects(w.plugins.install({ path: "relative" }), refused("bad_request"));
    await assert.rejects(w.plugins.install({ path: path.join(root, "gone") }), refused("not_found"));
  });

  it("asks again when a new version changes what was accepted, and only then", async () => {
    const w = world();
    await on(w);
    const same = await w.plugins.install({ path: folder({ version: "1.0.1" }) });
    assert.equal(same.enabled, true);
    assert.equal(same.manifest.version, "1.0.1");
    const wider = await w.plugins.install({ path: folder({ version: "1.1.0", permissions: { ...base.permissions, network: ["api.example.org"] } }) });
    assert.deepEqual([wider.state, wider.enabled], ["review", false]);
    // The last accepted version, not the first one, and still there after a second update.
    assert.equal(wider.previous.version, "1.0.1");
    assert.deepEqual(wider.previous.permissions.network, []);
    const widerStill = await w.plugins.install({ path: folder({ version: "1.2.0", permissions: { ...base.permissions, files: "read" } }) });
    assert.equal(widerStill.previous.version, "1.0.1");
    assert.ok(!("previous" in (await w.plugins.accept("reference"))));
    const guided = await w.plugins.install({ path: folder({ guidance: { en: "Other", fr: "Autre" } }) });
    assert.equal(guided.state, "review");
  });

  it("keeps a plugin off when its files changed on disk", async () => {
    const w = world();
    await on(w);
    await w.plugins.dispose();
    fs.appendFileSync(path.join(w.dataDir, "plugins/reference/server.mjs"), "\n// changed");
    const again = world({ dataDir: w.dataDir, store: w.store });
    assert.deepEqual([again.get().state, again.get().enabled], ["failed", false]);
    assert.match(again.get().error.en, /changed after it was installed/);
    await assert.rejects(again.plugins.accept("reference"), refused("not_allowed"));
    assert.equal((await again.plugins.install({ path: fixture })).state !== "failed", true);
  });

  it("removes everything", async () => {
    const w = world();
    const s = await on(w, "normal", { token: "s3cret-value" });
    await w.plugins.remove("reference");
    assert.ok(!alive(s.pid()));
    assert.deepEqual([w.plugins.list().length, w.store.size, fs.readdirSync(path.join(w.dataDir, "plugins")).length], [0, 0, 0]);
    assert.deepEqual(w.events.at(-1), { type: "plugin_deleted", pluginId: "reference" });
  });

  it("offers bundled plugins ready but off, never removed or replaced", async () => {
    const bundledDir = path.join(root, `bundled${++n}`);
    fs.cpSync(fixture, path.join(bundledDir, "reference"), { recursive: true });
    const w = world({ bundledDir });
    assert.deepEqual([w.get().state, w.get().enabled, w.get().source], ["ready", false, "bundled"]);
    await assert.rejects(w.plugins.remove("reference"), refused("not_allowed"));
    await assert.rejects(w.plugins.install({ path: fixture }), refused("not_allowed"));
    await w.plugins.patch("reference", { enabled: true });
    assert.deepEqual(w.plugins.guidance("fr"), ["Écris des phrases courtes."]);
    assert.equal(w.plugins.command("reference", "shorten").prompt.en, "Shorten: {{input}}");
    assert.throws(() => w.plugins.command("reference", "no"), refused("not_found"));
  });
});

describe("with Cocoon", () => {
  it("opens every plugin of /plugins, and remembers through the sealed vault", async () => {
    const { createVault } = await load("gateway/vault.js");
    const { createFileKeeper } = await load("gateway/keeper.js");
    const dataDir = path.join(root, `data${++n}`);
    const make = () => {
      const plugins = createPlugins({
        vault: createVault({ dir: path.join(dataDir, "vault"), keeper: createFileKeeper(dataDir) }),
        bus: { emit: () => undefined, on: () => () => undefined },
        dataDir,
        bundledDir: path.join(repoRoot, "plugins"),
        getUpload: () => assert.fail(),
      });
      open.push(plugins);
      return plugins;
    };
    const first = make();
    const folders = fs.readdirSync(path.join(repoRoot, "plugins"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
    assert.deepEqual(first.list().map((p) => p.id), folders);
    await first.patch("calculator", { enabled: true });
    await until(() => first.tools().length > 0, "calculator");
    await first.install({ path: fixture });
    await first.accept("reference");
    await first.patch("reference", { settings: { token: "s3cret-value" } });
    await first.dispose();
    const again = make();
    assert.ok(again.tools().length > 0);
    const kept = again.list().find((p) => p.id === "reference");
    assert.deepEqual([kept.state, kept.settingsValues.token], ["off", "set"]);
  });
});

describe("settings", () => {
  it("never shows a secret, checks values, asks for what is required", async () => {
    const w = world();
    const settings = [...base.settings, { key: "city", label: { en: "City", fr: "Ville" }, type: "text", required: true }];
    await w.plugins.install({ path: folder({ settings }) });
    await w.plugins.accept("reference");
    await assert.rejects(w.plugins.patch("reference", { enabled: true }), refused("bad_request", /City/));
    await w.plugins.patch("reference", { settings: { token: "s3cret-value", city: "Laval" } });
    assert.equal(w.get().settingsValues.token, "set");
    await w.plugins.patch("reference", { settings: { token: "set" } });
    assert.match(w.store.get("plugin-secrets/reference"), /s3cret-value/);
    assert.ok(!JSON.stringify([w.plugins.list(), w.events]).includes("s3cret-value"));
    assert.ok(!w.store.get("plugins/reference").includes("s3cret-value"));
    await assert.rejects(w.plugins.patch("reference", { settings: { city: 4 } }), refused("bad_request"));
    await assert.rejects(w.plugins.patch("reference", { settings: { other: "x" } }), refused("bad_request"));
    await assert.rejects(w.plugins.patch("reference", { tools: { nope: true } }), refused("bad_request"));
    await w.plugins.patch("reference", { settings: { token: "" } });
    assert.ok(!("token" in w.get().settingsValues));
  });
});

describe("servers", () => {
  it("lists the tools, trusts only a clear read-only hint, calls and answers", async () => {
    const w = world();
    await on(w, "noisy", { token: "s3cret-value" });
    const p = w.get();
    assert.equal(p.state, "ready", p.error?.en);
    assert.equal(p.tools.length, 9);
    assert.deepEqual(p.tools.filter((t) => !t.readOnly).map((t) => t.name), ["send", "silent"]);
    assert.ok(p.tools.every((t) => t.allowed && !("inputSchema" in t)));
    const call = (name, args = {}) => w.plugins.call("reference", name, args, signal);
    assert.deepEqual(await call("echo", { say: "Où est « Noël » ? 🎄" }), { text: "Où est « Noël » ? 🎄\nfin", isError: false });
    assert.deepEqual(await call("fails"), { text: "no such city", isError: true });
    assert.deepEqual(await call("refuses"), { text: "city is missing", isError: true });
    const big = await call("big");
    assert.ok(Buffer.byteLength(big.text) <= 100 * 1024 && big.text.endsWith("[…]") && !big.text.includes("\ufffd"));

    process.env.COCOON_TEST_PRIVATE = "do-not-pass";
    const seen = JSON.parse((await call("env")).text);
    assert.equal(seen.env.TOKEN, "s3cret-value");
    assert.equal(seen.env.ELECTRON_RUN_AS_NODE, "1");
    assert.equal(seen.cwd, path.join(w.dataDir, "plugins/reference"));
    const known = ["PATH", "HOME", "LANG", "MODE", "TOKEN", "STATE_FILE", "ELECTRON_RUN_AS_NODE", "PYTHONDONTWRITEBYTECODE", "__CF_USER_TEXT_ENCODING"];
    assert.deepEqual(Object.keys(seen.env).filter((k) => ![...known, ...(process.platform === "win32" ? WINDOWS_NEEDS : [])].includes(k.toUpperCase())), []);
    assert.deepEqual(seen.answers, [{ id: "p", result: {} }, { id: "r", code: -32601 }]);
  });

  it("does not call a tool that is turned off, nor a plugin that is off", async () => {
    const w = world();
    const s = await on(w);
    await w.plugins.patch("reference", { tools: { send: false } });
    assert.ok(!w.plugins.tools().some((t) => t.name === "send"));
    await assert.rejects(w.plugins.call("reference", "send", {}, signal), refused("not_allowed"));
    await w.plugins.patch("reference", { enabled: false });
    assert.equal(w.get().state, "off");
    assert.ok(!alive(s.pid()));
    assert.deepEqual(w.plugins.tools(), []);
    await assert.rejects(w.plugins.call("reference", "echo", {}, signal), refused("not_allowed"));
  });

  it("a new tool that acts waits for the person", async () => {
    const w = world();
    await on(w);
    await w.plugins.patch("reference", { settings: { mode: "more" } });
    await until(() => w.get().state === "ready", "ready");
    const allowed = Object.fromEntries(w.get().tools.map((t) => [t.name, t.allowed]));
    assert.deepEqual([allowed.publish, allowed.peek, allowed.send], [false, true, true]);
  });

  it("cancels on a stop and on a timeout, and goes on working", async () => {
    // The same limit holds for the call that must succeed: a slow machine needs more than a moment for it.
    const w = world({ timings: { callMs: 3_000 } });
    const s = await on(w);
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 50);
    await assert.rejects(w.plugins.call("reference", "hang", {}, stop.signal), { name: "AbortError" });
    await assert.rejects(w.plugins.call("reference", "hang", {}, signal), refused("internal", /in time/));
    await until(() => s.lines().filter((l) => l === "cancelled").length === 2, "cancelled");
    assert.equal((await w.plugins.call("reference", "send", {}, signal)).text, "done");
    assert.equal(s.starts().length, 1);
  });

  it("starts again after a fall, three times, then says so; turning on retries", async () => {
    const w = world();
    const s = await on(w);
    for (let i = 0; i < 4; i++) await assert.rejects(w.plugins.call("reference", "crash", {}, signal), refused("internal", /stopped by itself/));
    await until(() => w.get().state === "failed", "failed");
    assert.equal(s.starts().length, 4);
    assert.deepEqual(w.plugins.tools(), []);
    await w.plugins.patch("reference", { enabled: true });
    await until(() => w.get().state === "ready", "ready again");
    assert.equal((await w.plugins.call("reference", "send", {}, signal)).text, "done");
  });

  it("says why it cannot start, without the secret", async () => {
    const cases = { dead: /cannot start with •••/, mute: /did not start in time/, future: /cannot read/, flood: /cannot read/ };
    for (const [mode, words] of Object.entries(cases)) {
      const w = world({ timings: { startMs: mode === "mute" ? 6000 : 30_000 } });
      const s = await on(w, mode, { token: "s3cret-value" });
      assert.equal(w.get().state, "failed", mode);
      assert.match(w.get().error.en, words);
      assert.ok(!JSON.stringify(w.events).includes("s3cret-value"));
      assert.equal(s.starts().length, mode === "dead" ? 4 : 1);
      await until(() => !alive(s.pid()), "gone");
    }
    const w = world();
    await w.plugins.install({ path: folder({ mcpServers: { a: { command: "cocoon-no-such-program" } } }) });
    await w.plugins.accept("reference");
    await w.plugins.patch("reference", { enabled: true });
    await until(() => w.get().state === "failed", "failed");
    assert.match(w.get().error.en, /not on this computer/);
  });

  it("stops when idle, starts when used, and only then after a restart of Cocoon", async () => {
    const w = world({ timings: { idleMs: 80 } });
    const s = await on(w);
    await until(() => !alive(s.pid()), "idle stop");
    assert.equal(w.get().state, "ready");
    assert.equal((await w.plugins.call("reference", "send", {}, signal)).text, "done");
    assert.equal(s.starts().length, 2);
    await w.plugins.dispose();
    const again = world({ dataDir: w.dataDir, store: w.store });
    assert.equal(again.plugins.tools().length, 9);
    await wait(100);
    assert.equal(s.starts().length, 2);
    await again.plugins.call("reference", "send", {}, signal);
    assert.equal(s.starts().length, 3);
  });

  it("forces a server that will not leave", async () => {
    const w = world();
    const s = await on(w, "stubborn");
    await w.plugins.dispose();
    assert.ok(!alive(s.pid()));
    assert.ok(process.platform === "win32" || s.lines().includes("sigterm"));
  });
});
