import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { load, repoRoot } from "./_dist.mjs";

const { createSystem } = await load("services/system.js");
const { createNodeHost, safeExternal } = await load("services/hostNode.js");
const { CocoonUpdater } = await load("updater.js");
const { resolveRuntimePaths } = await load("runtimePaths.js");

const code = (wanted) => (error) => error.code === wanted && Boolean(error.words.en) && Boolean(error.words.fr);
const progress = (phase, messageEn = phase) => ({ operation: "install", phase, bytesDownloaded: 0, totalBytes: 0, percent: 0, messageEn, messageFr: messageEn, filename: "x.gguf" });

let dir;
before(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-system-"))));
after(() => fs.rmSync(dir, { recursive: true, force: true }));

function make(over = {}) {
  const settings = { locale: "en", updatesOptIn: false };
  const uploads = new Map();
  const calls = { read: 0, disposed: 0, cancelled: 0 };
  let finish;
  const lifecycle = {
    getStatus: () => ({ ready: calls.disposed > 0, canRollback: false, reading: ++calls.read }),
    prepareLocalModel: ({ onProgress }) =>
      new Promise((resolve, reject) => {
        onProgress(progress("downloading"));
        finish = { ok: resolve, fail: () => { onProgress(progress("error", "HTTP 404 x.gguf")); reject(new Error("404")); } };
      }),
    cancelPrepare: () => void calls.cancelled++,
    rollbackLocalModel: async () => ({}),
    ...over.lifecycle,
  };
  const dataDir = fs.mkdtempSync(path.join(dir, "data-"));
  const updater = new CocoonUpdater(dataDir, "1.2.0");
  const system = createSystem({
    lifecycle,
    updater,
    bridge: {
      dispose: async () => void calls.disposed++,
      getDiagnostics: (appVersion, approvedFolderCount, offlineMode) => ({ appVersion, approvedFolderCount, offlineMode }),
      readLicenseNotices: () => "notices",
    },
    permissions: { listGrants: () => [{ kind: "directory" }, { kind: "file" }] },
    examplesDir: path.join(repoRoot, "examples"),
    dataDir,
    version: "1.2.0",
    getUpload: (id) => ({ name: "update.json", bytes: uploads.get(id) }),
    settings: { get: () => settings },
    online: () => over.online ?? false,
  });
  return { system, settings, uploads, calls, updater, dataDir, finish: () => finish };
}
const settled = () => new Promise((resolve) => setTimeout(resolve, 10));

describe("system: the assistant on this computer", () => {
  let kit;
  let heard;
  beforeEach(() => {
    kit = make();
    heard = [];
    kit.system.onModel((status, step) => heard.push({ status, step }));
  });

  it("reads the computer once for close calls", () => {
    kit.system.model();
    kit.system.model();
    assert.equal(kit.calls.read, 1);
  });

  it("tells the progress, lets go of the old engine, then tells the new state", async () => {
    kit.system.prepareModel(false);
    assert.equal(heard[0].step.phase, "downloading");
    kit.finish().ok({});
    await settled();
    assert.equal(kit.calls.disposed, 1);
    assert.equal(heard.at(-1).step, null);
    assert.equal(heard.at(-1).status.ready, true);
  });

  it("refuses a second set-up at once, and allows it after", async () => {
    kit.system.prepareModel(false);
    assert.throws(() => kit.system.prepareModel(false), code("busy"));
    kit.finish().ok({});
    await settled();
    kit.system.prepareModel(false);
  });

  it("says a failure in plain words, without the technical reason", async () => {
    kit.system.prepareModel(false);
    kit.finish().fail();
    await settled();
    const failed = heard.find((entry) => entry.step?.phase === "error");
    assert.doesNotMatch(failed.step.messageEn + failed.step.messageFr, /404|gguf/);
    assert.equal(failed.step.filename, undefined);
  });

  it("cancels, and stops telling who left", () => {
    const off = kit.system.onModel(() => assert.fail("left"));
    off();
    kit.system.prepareModel(false);
    kit.system.cancelModel();
    assert.equal(kit.calls.cancelled, 1);
  });

  it("has nothing to go back to", async () => {
    await assert.rejects(kit.system.rollbackModel(), code("not_found"));
  });
});

describe("system: updates", () => {
  const manifest = (values) => Buffer.from(JSON.stringify(values));

  it("compares versions by number", async () => {
    const { system, settings, uploads } = make();
    settings.updatesOptIn = true;
    const offered = { "1.10.0": true, "1.2.1": true, "2.0": true, "1.2": false, "1.2.0": false, "1.2.0-beta.1": false, "1.1.9": false };
    for (const [version, newer] of Object.entries(offered)) {
      uploads.set("v", manifest({ version }));
      assert.equal((await system.checkUpdate("v")).available !== null, newer, version);
    }
  });

  it("does nothing until the person turned updates on", async () => {
    const { system } = make();
    await assert.rejects(system.checkUpdate("u1"), code("not_allowed"));
  });

  it("finds a newer version in a file and leaves no file behind", async () => {
    const { system, settings, uploads, dataDir } = make();
    settings.updatesOptIn = true;
    uploads.set("u1", manifest({ version: "1.3.0", notes: { en: "Faster", fr: "Plus rapide" }, sizeBytes: 12 }));
    const status = await system.checkUpdate("u1");
    assert.deepEqual(status.available, { version: "1.3.0", notes: { en: "Faster", fr: "Plus rapide" }, sizeBytes: 12 });
    assert.ok(status.lastCheckedAt);
    assert.deepEqual(fs.readdirSync(dataDir).filter((name) => name.startsWith("manifest")), []);
    settings.updatesOptIn = false;
    assert.equal(system.updates().available, null);
  });

  it("does not offer an older version, and refuses what is not a manifest", async () => {
    const { system, settings, uploads } = make();
    settings.updatesOptIn = true;
    uploads.set("old", manifest({ version: "1.0.0" }));
    assert.equal((await system.checkUpdate("old")).available, null);
    for (const bytes of [Buffer.from("{"), manifest(null), manifest([]), manifest({ version: "../../x" }), manifest({ version: 3 })]) {
      uploads.set("bad", bytes);
      await assert.rejects(system.checkUpdate("bad"), code("bad_request"));
    }
  });

  it("goes back to the version kept before the last update", async () => {
    const { system, updater } = make();
    const install = fs.mkdtempSync(path.join(dir, "install-"));
    fs.writeFileSync(path.join(install, "app.txt"), "old");
    const artifact = path.join(dir, "artifact.bin");
    fs.writeFileSync(artifact, "new");
    const sha256 = (await import("node:crypto")).createHash("sha256").update("new").digest("hex");
    const file = path.join(dir, "manifest.json");
    fs.writeFileSync(file, JSON.stringify({ schemaVersion: 1, version: "1.3.0", platform: "p", tier: "small", sha256 }));
    updater.setOptIn(true);
    assert.equal(updater.stageVerifiedUpdate({ manifestPath: file, artifactPath: artifact, targetInstallDir: install, platform: "p", tier: "small" }).ok, true);
    assert.equal(system.updates().previousVersion, "1.2.0");
    const status = await system.rollbackUpdate();
    assert.equal(status.canRollback, false);
    assert.equal(fs.readFileSync(path.join(install, "app.txt"), "utf-8"), "old");
    await assert.rejects(system.rollbackUpdate(), code("not_found"));
  });
});

describe("system: about, examples, host", () => {
  it("says offline only when nothing can reach the network", () => {
    assert.equal(make().system.diagnostics().offlineMode, true);
    assert.equal(make({ online: true }).system.diagnostics().offlineMode, false);
    assert.equal(make().system.diagnostics().approvedFolderCount, 1);
  });

  it("gives the examples in both languages, and the file of the language in use", () => {
    const { system, settings } = make();
    const examples = system.examples();
    assert.ok(examples.length >= 5);
    for (const example of examples) {
      assert.ok(example.title.en && example.title.fr && example.prompt.en && example.prompt.fr);
      assert.equal("filePath" in example, false);
      assert.ok(fs.existsSync(system.examplePath(example.id)));
    }
    settings.locale = "fr";
    assert.match(system.examplePath("excel-quarterly-budget"), /budget-trimestriel/);
    assert.throws(() => system.examplePath("../../etc/passwd"), code("not_found"));
  });

  it("opens https addresses only, outside of the window", async () => {
    const opened = [];
    const host = createNodeHost(async (url) => void opened.push(url));
    await host.openExternal("https://example.org/a?b=1");
    for (const url of ["http://example.org", "file:///etc/passwd", "javascript:alert(1)", "https://a:b@example.org", "-h", ""]) {
      await assert.rejects(host.openExternal(url), code("not_allowed"));
      assert.throws(() => safeExternal(url));
    }
    assert.deepEqual(opened, ["https://example.org/a?b=1"]);
    await assert.rejects(host.pick("file"), code("unsupported"));
    await assert.rejects(host.printPdf(""), code("unsupported"));
    assert.deepEqual(host.abilities(), { nativePicker: false, pdf: false, reveal: false });
  });
});

describe("the Python that runs the office adapters", () => {
  const venv = path.join(repoRoot, ".venv", ...(process.platform === "win32" ? ["Scripts", "python.exe"] : ["bin", "python3"]));
  const only = (t, there) => t.mock.method(fs, "existsSync", (file) => there.some((one) => String(file).startsWith(one)));
  it("is that of the checkout when it has one, else that of the computer", (t) => {
    only(t, [venv]);
    assert.equal(resolveRuntimePaths(dir).pythonBin, venv);
    only(t, []);
    assert.match(resolveRuntimePaths(dir).pythonBin, /^python3?$/);
  });
  it("is never that of a checkout once packaged", (t) => {
    const resources = path.join(dir, "Resources");
    only(t, [venv, path.join(resources, "examples")]);
    assert.match(resolveRuntimePaths(dir, resources).pythonBin, /^python3?$/);
  });
});
