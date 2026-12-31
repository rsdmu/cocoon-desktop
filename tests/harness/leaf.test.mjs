/** Cocoon Leaf, Gemma 4 E4B: it thinks only where it is let, and no thought reaches an answer. No model is started: a script answers. */
import assert from "node:assert/strict";
import test from "node:test";

const { createLlamaModel } = await import("../../packages/harness/dist/model/client.js");
const { profileFor } = await import("../../packages/harness/dist/model/profiles.js");
const { withoutMarks } = await import("../../packages/harness/dist/model/marks.js");
const { defaultModelAdapterRegistry: registry } = await import("../../packages/model-adapters/dist/index.js");
const { loadModelManifest } = await import("../../packages/model-manager/dist/index.js");
const { MODEL_TIERS } = await import("../../packages/shared/dist/index.js");

const FILE = MODEL_TIERS.small.modelFilename;

test("the size, the catalogue, the adapter and the profile name one model", () => {
  const { small } = loadModelManifest().tiers;
  const [file] = small.variants[0].files;
  assert.deepEqual([small.adapterId, file.filename, file.sha256, file.sizeBytes], [MODEL_TIERS.small.adapterId, FILE, MODEL_TIERS.small.modelSha256, MODEL_TIERS.small.modelSizeBytes]);
  assert.deepEqual([profileFor(FILE).id, registry.get("gemma-4-e4b").id, registry.resolveForFamily("gemma-4-e4b-it").id], ["gemma-4-e4b", "gemma-4-e4b", "gemma-4-e4b"]);
});

test("in the steps, thinking is always said, and stays out of the answer", async () => {
  const profile = profileFor(FILE);
  assert.deepEqual([profile.contextTokens, profile.maxInputTokens, profile.maxOutputTokens], [8192, 6000, 1600]);
  const bodies = [];
  /** As llama-server streams with `--reasoning-format deepseek`: the thoughts apart from the words. */
  const transport = {
    async post(path, body, { onFrame }) {
      bodies.push(body);
      onFrame({ choices: [{ delta: { reasoning_content: "<think>The person greets me.</think>" } }] });
      onFrame({ choices: [{ delta: { content: "Hello." } }] });
      onFrame({ choices: [{ delta: {}, finish_reason: "stop" }] });
    },
  };
  const model = createLlamaModel({ transport, profile });
  const shown = [];
  for (const think of [false, true]) {
    const request = { messages: [{ role: "user", content: "Hello" }], kind: "write", maxTokens: 50, think, signal: new AbortController().signal, onDelta: (words) => shown.push(words) };
    assert.equal((await model.generate(request)).text, "Hello.");
  }
  assert.deepEqual(shown, ["Hello.", "Hello."]);
  assert.deepEqual(bodies.map((body) => body.chat_template_kwargs.enable_thinking), [false, true]);
  assert.deepEqual([bodies[0].temperature, bodies[0].top_p, bodies[0].min_p], [0.5, 0.9, 0.05]);
});

test("the simple way has Google's sampling", () => {
  const adapter = registry.get("gemma-4-e4b");
  const body = adapter.buildChatPayload({ messages: [] });
  assert.deepEqual([body.temperature, body.top_p, body.top_k, body.min_p, body.repeat_penalty, body.chat_template_kwargs.enable_thinking], [1, 0.95, 64, 0, 1, true]);
  assert.equal(adapter.buildChatPayload({ messages: [], reasoningEffort: "off" }).chat_template_kwargs.enable_thinking, false);
  const args = adapter.buildServerArgs({ modelPath: FILE, host: "127.0.0.1", port: 8080, contextTokens: 8192, maxOutputTokens: 2048, threads: 4, executionMode: "gpu", gpuLayers: 99 });
  assert.equal(args[args.indexOf("--reasoning-format") + 1], "deepseek");
});

test("a mark of its template in a file is read as words", () => {
  for (const mark of ["<|turn>", "<turn|>", "<|channel>", "<channel|>", "<bos>", "<eos>", "<pad>", "<mask>"]) assert.equal(withoutMarks(`a ${mark} b`), `a ‹${mark.slice(1)} b`, mark);
  for (const text of ["a < b", "<b>bold</b>", "<https://school.example>"]) assert.equal(withoutMarks(text), text);
});
