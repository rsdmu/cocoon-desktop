import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createHarness } from "../../packages/harness/dist/harness.js";

const profile = { id: "small", family: "test" };
const reply = { text: "The secret word is walnut.", finish: "stop", usage: { prompt: 12, output: 6 } };
const input = (more = {}) => ({ request: "Write an email to Paul about the walnut table", ui: "en", sources: [], today: "2026-12-24", hint: "email", ...more });

function setup(run, model = {}) {
  const events = [];
  const harness = createHarness({
    model: { profile, generate: async () => reply, countTokens: async () => 1, estimateMs: () => 1, ...model },
    evidence: {}, checks: {},
    recipes: [{ kinds: ["ask"], run: async () => ({ kind: "answer", text: "ask", citations: [], findings: [], notes: [] }) }, { kinds: ["email"], run }],
    now: () => 5,
  });
  return { events, harness, io: (signal = new AbortController().signal) => ({ signal, emit: (e) => events.push(e) }) };
}
const call = (kit) => kit.model.generate({ messages: [], kind: "write", maxTokens: 9, signal: kit.io.signal });

describe("the run of the harness", () => {
  it("finds the recipe of the kind, and falls back on a plain answer", async () => {
    const { harness, io } = setup(async () => ({ kind: "email", subject: "s", pieces: [], findings: [], notes: [] }));
    assert.equal((await harness.run(input(), io())).outcome.kind, "email");
    assert.equal((await harness.run(input({ hint: "slides" }), io())).outcome.text, "ask");
  });

  it("counts every call and keeps the words out of the trace", async () => {
    const { harness, io, events } = setup(async (_task, kit) => (await call(kit), { kind: "answer", text: "", citations: [], findings: [], notes: [] }));
    await harness.run(input(), io());
    assert.deepEqual(events, [{ type: "trace", step: "write-1", ms: 0, promptTokens: 12, cachedTokens: 0, outputTokens: 6, finish: "stop" }]);
    assert.doesNotMatch(JSON.stringify(events), /walnut|Paul/);
  });

  it("says nothing more once the person stopped", async () => {
    const stop = new AbortController();
    const { harness, io, events } = setup(async (_task, kit) => {
      stop.abort();
      kit.io.emit({ type: "delta", text: "late" });
      return call(kit);
    });
    await assert.rejects(harness.run(input(), io(stop.signal)), { name: "AbortError" });
    assert.deepEqual(events, []);
  });
});
