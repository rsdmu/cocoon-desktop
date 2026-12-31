// A trained file through the real engine: put in, taken out and put back, by the settings of Cocoon, and what the model says each time.
// The model and the training are made of chance (tiny.mjs). COCOON_REAL_ENGINE is the llama-server that Cocoon ships; without it nothing runs.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { engineOf } from "../../scripts/measure/cocoon.mjs";
import { cocoonAt, open } from "../gateway/_installed.mjs";
import { writeModel, writeTraining } from "./tiny.mjs";

const engine = process.env.COCOON_REAL_ENGINE;
// The comma and the accent are in the names of real folders, and the engine takes a comma for the end of a file.
const root = fs.mkdtempSync(path.join(os.tmpdir(), "cocoon, entraîné-"));
const at = (name) => path.join(root, name);
/** Room for whole requests, where a byte is a word. Nothing of this size is ever asked of the computer. */
os.totalmem = () => 64 * 2 ** 30;

const sent = [];
const site = http.createServer((req, res) => {
  sent.push(req.url.slice(1));
  fs.createReadStream(at(req.url.slice(1))).pipe(res);
});

function manifest() {
  const file = (filename, role = "model") => {
    const bytes = fs.readFileSync(at(filename));
    return { role, filename, url: `http://127.0.0.1:${site.address().port}/${filename}`, sizeBytes: bytes.length, sha256: crypto.createHash("sha256").update(bytes).digest("hex") };
  };
  const tier = (id, minSystemRamGb, files) => ({
    id, labelEn: id, labelFr: id, minSystemRamGb, recommendedRamGb: minSystemRamGb, modelFamily: "inkling-2-mini", adapterId: "inkling-2-mini", license: "Apache-2.0", baseModel: "b",
    defaultVariantId: "one", defaultContextTokens: 32_768, maxOutputTokens: 512, cpuCapable: true,
    variants: [{ id: "one", quantization: "one", precisionRank: 1, minSystemRamGb, estimatedRuntimeRamGb: 0.1, repo: "r", revision: "1", files }],
  });
  const forNone = [{ ...file("Inkling-chance.gguf"), filename: "for no computer.gguf" }];
  return JSON.stringify({
    schemaVersion: "1.0.0", manifestVersion: "1", releasedAt: "2026-12-29T00:00:00Z",
    compatibility: { minAppVersion: "0.1.0", minLlamaCppBuild: "b1", supportedPlatforms: ["macos-arm64"] },
    tiers: { small: tier("small", 100_000, forNone), medium: tier("medium", 1, [file("Inkling-chance.gguf"), file("training.gguf", "tuning")]), large: tier("large", 100_000, forNone) },
  });
}

/** What the engine that Cocoon started for this question says next, word by word: always the most likely one. */
async function says(cocoon) {
  const { error } = await cocoon.ask("Hello");
  const running = await engineOf(process.pid);
  assert.ok(running, `no engine: ${JSON.stringify(error)}`);
  const res = await fetch(`http://127.0.0.1:${running.port}/completion`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt: "The committee met in the small hall.", n_predict: 24, temperature: 0, ignore_eos: true, cache_prompt: false, return_tokens: true }),
  });
  const { tokens } = await res.json();
  assert.equal(tokens?.length, 24, `the engine answers ${res.status}`);
  return { words: tokens.join(" "), training: running.training ? path.basename(running.training) : null };
}

describe("a trained file, through the real engine", { skip: !engine && "COCOON_REAL_ENGINE is not given", timeout: 240_000 }, () => {
  before(async () => {
    writeModel(at("Inkling-chance.gguf"));
    writeTraining(at("training.gguf"));
    await new Promise((go) => site.listen(0, "127.0.0.1", go));
    process.env.COCOON_LLAMA_SERVER_BIN = path.resolve(engine);
    process.env.COCOON_MODELS_MANIFEST = at("models.json");
    fs.writeFileSync(at("models.json"), manifest());
  });
  after(async () => {
    for (const cocoon of open) await cocoon.dispose();
    site.close();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  it("changes what the model says, gives way to the published model, and comes back the same, without a download", async () => {
    let cocoon = await cocoonAt(at("data"));
    assert.equal((await cocoon.prepare()).training, "on");
    const trained = await says(cocoon);
    assert.equal(trained.training, "training.gguf");

    assert.equal((await cocoon.back()).training, "off");
    const published = await says(cocoon);
    assert.equal(published.training, null);
    assert.notEqual(published.words, trained.words, "the training says nothing of its own");

    assert.equal((await cocoon.prepare({ upgrade: true })).training, "on");
    assert.deepEqual(await says(cocoon), trained);
    await cocoon.close();

    cocoon = await cocoonAt(at("data"));
    assert.deepEqual(await says(cocoon), trained, "after a new start");
    assert.deepEqual([sent, cocoon.failures], [["Inkling-chance.gguf", "training.gguf"], []]);
    await cocoon.close();
  });

  it("that is damaged is not used, and the published model answers", async () => {
    fs.writeFileSync(at("training.gguf"), fs.readFileSync(at("training.gguf")).reverse());
    const cocoon = await cocoonAt(at("other data"));
    const { ready, training } = await cocoon.prepare();
    assert.equal(ready, true);
    assert.notEqual(training, "on");
    assert.equal((await says(cocoon)).training, null);
    await cocoon.close();
  });
});
