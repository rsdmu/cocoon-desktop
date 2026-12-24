import assert from "node:assert/strict";
import { it } from "node:test";
import { profileFor } from "../../packages/harness/dist/index.js";
import { viaHarness } from "../../packages/gateway/dist/engine/harness.js";

function run(local, signal = new AbortController().signal) {
  const steps = [];
  return {
    steps, signal, locale: "en", request: "Write an email to Paul: the meeting is on Friday",
    settings: { tone: "neutral", terminology: [] }, session: { id: "s" },
    live: { closed: false, step: (kind, label) => (steps.push(label), { kind, status: "running" }), mark: (step, status) => void (step.status = status) },
    deps: { model: { local }, plugins: { guidance: () => [] } },
  };
}
const model = {
  profile: profileFor("Nanbeige4.3-3B-Q4_K_M.gguf"),
  generate: async () => ({ text: "Subject: Meeting\n\nHello Paul,\n\nThe meeting is on Friday.\n\nThank you,", finish: "stop", usage: { prompt: 9, output: 9 } }),
  countTokens: async (text) => Math.ceil(text.length / 3), estimateMs: () => 1,
};

it("a model that only takes words is left to the caller", async () => {
  assert.equal(await viaHarness(run(async () => null), { sources: [] }), null);
  assert.equal(await viaHarness(run(undefined), { sources: [] }), null);
});
it("a full model works through the harness, with steps in words", async () => {
  const one = run(async () => model);
  const outcome = await viaHarness(one, { sources: [], hint: "email" });
  assert.equal(outcome.kind, "email");
  assert.ok(outcome.pieces.some((p) => p.text.includes("Friday")));
  assert.ok(one.steps.every((s) => s.en && s.fr));
});
it("a stop ends the wait at once", async () => {
  const stop = new AbortController();
  const waiting = viaHarness(run(async () => ({ ...model, generate: () => new Promise(() => {}) }), stop.signal), { sources: [], hint: "email" });
  setTimeout(() => stop.abort(), 20);
  await assert.rejects(waiting);
});
it("a harness that gives up leaves a trace, without a word of the person", async (t) => {
  const said = t.mock.method(console, "error", () => {});
  const refuse = async () => { throw Object.assign(new Error("refused: Write an email to Paul"), { name: "TransportError", status: 500 }); };
  assert.equal(await viaHarness(run(async () => ({ ...model, generate: refuse })), { sources: [], hint: "email" }), null);
  const line = said.mock.calls.map((c) => c.arguments.join(" ")).join("\n");
  assert.match(line, /gave up.*TransportError 500 gateway\.test\.mjs:\d+/);
  assert.doesNotMatch(line, /Paul|refused/);
});
