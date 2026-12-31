// What a model learned for Cocoon: installed, checked, on, off, back. Stand-ins for the files and for the engine, the whole of Cocoon around them.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { resolveRuntimeModel } from "../../packages/inference/dist/index.js";
import { MODEL_TIERS } from "../../packages/shared/dist/index.js";
import { load } from "./_dist.mjs";
import { cocoonAt, open } from "./_installed.mjs";

const { ModelLifecycleService } = await load("modelLifecycle.js");

// The comma: the engine takes it for the end of a file name.
const root = fs.mkdtempSync(path.join(os.tmpdir(), "cocoon, tuned-"));
/** Stands in for llama-server: writes down what it was started with, and answers « Hello. » */
const FAKE_SERVER = `#!/usr/bin/env node
const value = (name) => process.argv[process.argv.indexOf(name) + 1];
require("node:fs").appendFileSync(require("node:path").join(__dirname, "launches.log"), JSON.stringify(process.argv.slice(2)) + "\\n");
setTimeout(() => process.exit(), 60_000);
require("node:http").createServer(async (req, res) => {
  if (!req.url.endsWith("/chat/completions")) return res.writeHead(200).end(JSON.stringify({ model_path: value("-m") }));
  for await (const part of req);
  res.writeHead(200, { "content-type": "text/event-stream" });
  res.end("data: " + JSON.stringify({ choices: [{ index: 0, delta: { content: "Hello." }, finish_reason: "stop" }] }) + "\\n\\ndata: [DONE]\\n\\n");
}).listen(Number(value("--port")), value("--host"));
`;

/** The files on the site, by name. `sent` says which were asked for. */
const FILES = { "Inkling-plain.gguf": "GGUF as published", "learned-1.gguf": "GGUF first training", "learned-2.gguf": "GGUF second training", "Inkling-finer.gguf": "GGUF as published, finer", "gemma-4-E4B-plain.gguf": "GGUF of the small size", "max.gguf": "GGUF for no computer here" };
let served, sent;
const site = http.createServer((req, res) => {
  const name = req.url.slice(1);
  sent.push(name);
  // A file that is not served keeps the one who asks waiting.
  if (served[name]) res.end(served[name]);
});

/** `size`: the one that has these files. `base`: the model itself. `finer`: the files of a second version, finer. `heavy`: the training takes more room than any disk has. */
function manifestWith(learned, { base = "Inkling-plain.gguf", finer = null, heavy = false, size = "medium" } = {}) {
  const file = (filename, role = "model") => ({
    role, filename, url: `http://127.0.0.1:${site.address().port}/${filename}`, sizeBytes: heavy && role === "tuning" ? 1e15 : FILES[filename].length,
    sha256: crypto.createHash("sha256").update(FILES[filename]).digest("hex"),
  });
  const variant = (id, precisionRank, minSystemRamGb, files) => ({ id, quantization: id, precisionRank, minSystemRamGb, estimatedRuntimeRamGb: 0.1, repo: "r", revision: "1", files });
  const tier = (id, minSystemRamGb, variants) => ({
    id, labelEn: id, labelFr: id, minSystemRamGb, recommendedRamGb: minSystemRamGb, modelFamily: MODEL_TIERS[id].modelFamily, adapterId: MODEL_TIERS[id].adapterId, license: "Apache-2.0", baseModel: "b",
    defaultVariantId: "one", defaultContextTokens: 8192, maxOutputTokens: 2048, cpuCapable: true,
    variants,
  });
  const here = [
    variant("one", 1, 1, [file(base), ...(learned ? [file(learned, "tuning")] : [])]),
    ...(finer ? [variant("finer", 2, 1, finer.map((name) => file(name, name.startsWith("learned") ? "tuning" : "model")))] : []),
  ];
  return JSON.stringify({
    schemaVersion: "1.0.0", manifestVersion: "1", releasedAt: "2026-12-28T00:00:00Z",
    compatibility: { minAppVersion: "0.1.0", minLlamaCppBuild: "b1", supportedPlatforms: ["macos-arm64"] },
    // No computer that runs the tests takes another size.
    tiers: Object.fromEntries(["small", "medium", "large"].map((id) => [id, id === size ? tier(id, 1, here) : tier(id, 100_000, [variant("one", 1, 100_000, [file("max.gguf")])])])),
  });
}

/** The installation refuses a computer with less than Cocoon asks for, as some that run the tests are. */
os.totalmem = () => 16 * 2 ** 30;

/** The training that the engine was started with for a question; null for none. */
async function asked(cocoon, model = "Inkling-plain.gguf") {
  const { status, error } = await cocoon.ask("Hello");
  assert.equal(status, "done", JSON.stringify(error));
  const args = JSON.parse(fs.readFileSync(path.join(root, "launches.log"), "utf8").trim().split("\n").at(-1));
  assert.equal(path.basename(args[args.indexOf("-m") + 1]), model);
  const at = args.indexOf("--lora");
  return at < 0 ? null : args[at + 1];
}

describe("what a model learned for Cocoon", { skip: process.platform === "win32", timeout: 120_000 }, () => {
  let dataDir;
  const plan = (...args) => {
    fs.mkdirSync(dataDir, { recursive: true });
    process.env.COCOON_MODELS_MANIFEST = path.join(dataDir, "models.json");
    fs.writeFileSync(process.env.COCOON_MODELS_MANIFEST, manifestWith(...args));
  };
  const on = (status) => [status.ready, status.training, status.canUpgradePrecision, status.canRollback];
  const quoted = (name) => `"${path.join(dataDir, "models", name)}"`;

  before(async () => {
    fs.writeFileSync(path.join(root, "llama-server"), FAKE_SERVER, { mode: 0o755 });
    process.env.COCOON_LLAMA_SERVER_BIN = path.join(root, "llama-server"); // Never a real engine, whatever is on this computer.
    await new Promise((go) => site.listen(0, "127.0.0.1", go));
  });
  beforeEach(() => {
    dataDir = fs.mkdtempSync(path.join(root, "data-"));
    fs.writeFileSync(path.join(root, "launches.log"), "");
    [served, sent] = [{ ...FILES }, []];
  });
  after(async () => {
    for (const cocoon of open) await cocoon.dispose();
    site.close();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("is installed with the model, used, put off, put on again without a download, and kept over a restart", async () => {
    plan("learned-1.gguf");
    let cocoon = await cocoonAt(dataDir);
    assert.deepEqual(on(await cocoon.status()), [false, undefined, false, false]);
    assert.deepEqual(on(await cocoon.prepare()), [true, "on", false, true]);
    assert.equal(await asked(cocoon), quoted("learned-1.gguf"));

    assert.deepEqual(on(await cocoon.back()), [true, "off", true, false]);
    assert.equal(await asked(cocoon), null);

    assert.deepEqual(on(await cocoon.prepare({ upgrade: true })), [true, "on", false, true]);
    assert.deepEqual(sent, ["Inkling-plain.gguf", "learned-1.gguf"]);
    await cocoon.close();
    cocoon = await cocoonAt(dataDir);
    assert.deepEqual(on(await cocoon.status()), [true, "on", false, true]);
    assert.equal(await asked(cocoon), quoted("learned-1.gguf"));
    assert.deepEqual(on(await cocoon.back()), [true, "off", true, false], "one way back, however often it was put on");
  });

  it("on Cocoon Leaf too, on a computer with 12 GB: in, off, on again, and kept over a restart", async (t) => {
    const { totalmem } = os;
    os.totalmem = () => 11.6 * 2 ** 30;
    t.after(() => { os.totalmem = totalmem; });
    plan("learned-1.gguf", { base: "gemma-4-E4B-plain.gguf", size: "small" });
    const leaf = "gemma-4-E4B-plain.gguf";
    let cocoon = await cocoonAt(dataDir);
    assert.deepEqual(on(await cocoon.prepare()), [true, "on", false, true]);
    assert.equal((await cocoon.status()).activeTier, "small");
    assert.equal(await asked(cocoon, leaf), quoted("learned-1.gguf"));
    assert.deepEqual(on(await cocoon.back()), [true, "off", true, false]);
    assert.equal(await asked(cocoon, leaf), null);
    assert.deepEqual(on(await cocoon.prepare({ upgrade: true })), [true, "on", false, true]);
    await cocoon.close();
    cocoon = await cocoonAt(dataDir);
    assert.equal(await asked(cocoon, leaf), quoted("learned-1.gguf"));
    assert.deepEqual(sent, [leaf, "learned-1.gguf"]);
  });

  it("that was put beside the model by hand is used", async () => {
    plan("learned-1.gguf");
    fs.mkdirSync(path.join(dataDir, "models"));
    const put = (name) => fs.writeFileSync(path.join(dataDir, "models", name), FILES[name]);
    put("Inkling-plain.gguf");
    let cocoon = await cocoonAt(dataDir);
    // The engine finds its files by the manifest that ships, so it is asked apart.
    const found = () => resolveRuntimeModel({ tier: "medium", modelsDir: path.join(dataDir, "models"), manifestPath: path.join(dataDir, "models.json"), stateDir: dataDir }).tuningPath;
    assert.deepEqual(on(await cocoon.status()), [true, "off", true, false]);
    assert.equal(found(), undefined);
    await cocoon.close();
    put("learned-1.gguf");
    cocoon = await cocoonAt(dataDir);
    assert.deepEqual(on(await cocoon.status()), [true, "on", false, false]);
    assert.equal(found(), path.join(dataDir, "models/learned-1.gguf"));
    assert.deepEqual(sent, []);
  });

  it("gives way to the one of COCOON_TUNING_PATH, and to none when that is empty", async () => {
    plan("learned-1.gguf");
    const mine = path.join(dataDir, "mine.gguf");
    fs.writeFileSync(mine, "GGUF of my own");
    try {
      for (const [given, wanted] of [[mine, `"${mine}"`], ["", null]]) {
        process.env.COCOON_TUNING_PATH = given;
        const cocoon = await cocoonAt(dataDir);
        await cocoon.prepare();
        assert.equal(await asked(cocoon), wanted);
        await cocoon.close();
      }
    } finally {
      delete process.env.COCOON_TUNING_PATH;
    }
  });

  it("is neither proposed nor begun without the room for it", async () => {
    plan("learned-1.gguf", { heavy: true });
    let cocoon = await cocoonAt(dataDir);
    await cocoon.prepare();
    assert.deepEqual([cocoon.failures.map(({ why }) => why), sent], [["space"], []]);
    await cocoon.close();
    plan(null);
    cocoon = await cocoonAt(dataDir);
    await cocoon.prepare();
    await cocoon.close();
    plan("learned-1.gguf", { heavy: true });
    cocoon = await cocoonAt(dataDir);
    assert.deepEqual(on(await cocoon.status()), [true, "off", false, false]);
  });

  it("of a finer version comes with that version, never on the one that is there", async () => {
    plan(null);
    let cocoon = await cocoonAt(dataDir);
    await cocoon.prepare();
    await cocoon.close();
    plan(null, { finer: ["Inkling-finer.gguf", "learned-2.gguf"] });
    cocoon = await cocoonAt(dataDir);
    assert.deepEqual(on(await cocoon.prepare({ upgrade: true })), [true, "on", false, true]);
    assert.deepEqual(sent, ["Inkling-plain.gguf", "Inkling-finer.gguf", "learned-2.gguf"]);
    assert.equal(await asked(cocoon, "Inkling-finer.gguf"), quoted("learned-2.gguf"));
  });

  it("is refused when it is not the file that was announced, and the model works without it", async () => {
    plan("learned-1.gguf");
    served["learned-1.gguf"] = "GGUF first trainimg";
    const cocoon = await cocoonAt(dataDir);
    assert.deepEqual(on(await cocoon.prepare()), [true, "off", true, false]);
    assert.deepEqual(cocoon.failures.map(({ operation, why }) => [operation, why]), [["upgrade", "damaged"]]);
    assert.equal(await asked(cocoon), null);
    served = FILES;
    assert.deepEqual(on(await cocoon.prepare({ upgrade: true })), [true, "on", false, true]);
    assert.equal(sent.filter((name) => name === "Inkling-plain.gguf").length, 1);
  });

  it("comes to someone who has the model already; a newer one takes its place, and the way back leads to the model as published", async () => {
    plan(null);
    let cocoon = await cocoonAt(dataDir);
    assert.deepEqual(on(await cocoon.prepare()), [true, undefined, false, false]);
    for (const learned of ["learned-1.gguf", "learned-2.gguf"]) {
      await cocoon.close();
      plan(learned);
      cocoon = await cocoonAt(dataDir);
      assert.equal((await cocoon.status()).canUpgradePrecision, true);
      assert.deepEqual(on(await cocoon.prepare({ upgrade: true })), [true, "on", false, true]);
      assert.equal(await asked(cocoon), quoted(learned));
    }
    assert.deepEqual(sent, ["Inkling-plain.gguf", "learned-1.gguf", "learned-2.gguf"]);
    assert.deepEqual((await cocoon.back()).training, "off");
    assert.equal(await asked(cocoon), null);
  });

  const FINER = { finer: ["Inkling-finer.gguf", "learned-2.gguf"] };
  for (const [what, next, model, stop] of [
    ["a newer one arrives damaged", ["learned-2.gguf"], "Inkling-plain.gguf", "damaged"],
    ["the person cancels while a newer one comes", ["learned-2.gguf"], "Inkling-plain.gguf", "cancel"],
    ["a finer version arrives and its training is damaged", ["learned-1.gguf", FINER], "Inkling-finer.gguf", "damaged"],
  ]) {
    it(`goes on when ${what}, and gives way once all has arrived`, async () => {
      plan("learned-1.gguf");
      let cocoon = await cocoonAt(dataDir);
      await cocoon.prepare();
      await cocoon.close();
      plan(...next);
      cocoon = await cocoonAt(dataDir);
      served["learned-2.gguf"] = stop === "cancel" ? null : "GGUF second trainimg";
      const stopped = await cocoon.prepare({ upgrade: true }, stop === "cancel" ? { until: () => sent.includes("learned-2.gguf") } : {});
      assert.deepEqual(on(stopped), [true, "on", true, true]);
      assert.deepEqual(cocoon.failures.map(({ operation, why }) => [operation, why]), stop === "cancel" ? [] : [["upgrade", "damaged"]]);
      assert.equal(await asked(cocoon), quoted("learned-1.gguf"));

      served = FILES;
      assert.deepEqual(on(await cocoon.prepare({ upgrade: true })), [true, "on", false, true]);
      assert.equal(await asked(cocoon, model), quoted("learned-2.gguf"));
      assert.equal((await cocoon.back()).training, "off");
      assert.equal(await asked(cocoon, model), null);
    });
  }

  /** Installation alone, without the rest of Cocoon, on a computer that has this much free. */
  const alone = (modelsDir, freeDiskGb = 50) =>
    new ModelLifecycleService({ dataDir, modelsDir, manifestPath: path.join(dataDir, "models.json"), binDir: root, cocoonRoot: root, hardwareOverrides: { storage: { freeDiskGb } } });

  it("changes nothing when the person cancels while the last file is checked", async () => {
    plan("learned-1.gguf");
    await alone(dataDir).prepareLocalModel();
    plan("learned-2.gguf");
    const lifecycle = alone(dataDir);
    const phases = [];
    const after = await lifecycle.prepareLocalModel({ upgrade: true, onProgress: ({ phase }) => { phases.push(phase); if (phase === "verifying") lifecycle.cancelPrepare(); } });
    assert.deepEqual([phases.at(-1), on(after)], ["cancelled", [true, "on", true, true]]);
    const { tuningPath } = resolveRuntimeModel({ tier: "medium", manifestPath: lifecycle.manifestPath, stateDir: dataDir });
    assert.equal(path.basename(tuningPath), "learned-1.gguf");
  });

  it("is added to a model that came with the installer, which is not downloaded again", async () => {
    plan("learned-1.gguf");
    const modelsDir = path.join(dataDir, "installer");
    fs.mkdirSync(modelsDir);
    const model = path.join(modelsDir, "Inkling-plain.gguf");
    fs.writeFileSync(model, FILES["Inkling-plain.gguf"]);
    // Room for the training, and not for the model once more.
    const lifecycle = alone(modelsDir, 0.5 + (FILES["learned-1.gguf"].length + 2) / 2 ** 30);
    assert.deepEqual([...on(lifecycle.getStatus()), lifecycle.getStatus().keptBytes], [true, "off", true, false, FILES["Inkling-plain.gguf"].length]);
    assert.deepEqual(on(await lifecycle.prepareLocalModel({ upgrade: true })), [true, "on", false, true]);
    assert.deepEqual(sent, ["learned-1.gguf"]);
    assert.deepEqual([fs.existsSync(model), fs.existsSync(path.join(dataDir, "models/Inkling-plain.gguf"))], [true, false]);
    const { modelPath, tuningPath } = resolveRuntimeModel({ tier: "medium", modelsDir, manifestPath: lifecycle.manifestPath, stateDir: dataDir });
    assert.deepEqual([modelPath, tuningPath], [model, path.join(dataDir, "models/learned-1.gguf")]);
    // One that is not the announced file is never used in its place.
    fs.writeFileSync(model, FILES["Inkling-plain.gguf"].toLowerCase());
    await lifecycle.prepareLocalModel();
    assert.deepEqual(sent, ["learned-1.gguf", "Inkling-plain.gguf"]);
  });

  it("counts for more than a finer model without it", async () => {
    const recommended = async (...args) => {
      plan(...args);
      const cocoon = await cocoonAt(dataDir);
      const { recommendedVariantId } = await cocoon.status();
      await cocoon.close();
      return recommendedVariantId;
    };
    assert.equal(await recommended(null, { finer: ["Inkling-finer.gguf"] }), "one", "the measured one, and the finer one is offered later");
    assert.equal(await recommended(null, { finer: ["Inkling-finer.gguf", "learned-2.gguf"] }), "finer");
    plan("learned-1.gguf", { finer: ["Inkling-finer.gguf"] });
    const cocoon = await cocoonAt(dataDir);
    assert.deepEqual(on(await cocoon.prepare()), [true, "on", false, true]);
    assert.deepEqual(sent, ["Inkling-plain.gguf", "learned-1.gguf"]);
    // Put off, it is the one that is proposed, not the finer one.
    assert.equal((await cocoon.back()).upgradeTargetQuantization, "one");
  });

  it("cut short or taken away, is as if it had never come", async () => {
    plan("learned-1.gguf");
    let cocoon = await cocoonAt(dataDir);
    await cocoon.prepare();
    for (const harm of [(file) => fs.truncateSync(file, 6), (file) => fs.rmSync(file)]) {
      await cocoon.close();
      harm(path.join(dataDir, "models/learned-1.gguf"));
      cocoon = await cocoonAt(dataDir);
      const status = await cocoon.status();
      assert.deepEqual([status.ready, status.training, status.canUpgradePrecision], [true, "off", true]);
      assert.equal(await asked(cocoon), null);
      assert.equal((await cocoon.prepare({ upgrade: true })).training, "on");
      assert.equal(await asked(cocoon), quoted("learned-1.gguf"));
    }
    // The same once a newer Cocoon knows another model only: the one that is here goes on.
    await cocoon.close();
    fs.rmSync(path.join(dataDir, "models/learned-1.gguf"));
    plan(null, { base: "Inkling-finer.gguf" });
    cocoon = await cocoonAt(dataDir);
    assert.equal((await cocoon.status()).ready, true);
    assert.equal(await asked(cocoon), null);
  });

  it("does not keep a new installation from mending the model", async () => {
    plan("learned-1.gguf");
    const cocoon = await cocoonAt(dataDir);
    await cocoon.prepare();
    await cocoon.back();
    const file = path.join(dataDir, "models/Inkling-plain.gguf");
    fs.writeFileSync(file, FILES["Inkling-plain.gguf"].toLowerCase());
    assert.deepEqual(on(await cocoon.prepare()), [true, "on", false, true]);
    assert.equal(fs.readFileSync(file, "utf8"), FILES["Inkling-plain.gguf"]);
  });
});
