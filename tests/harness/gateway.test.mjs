import assert from "node:assert/strict";
import { it } from "node:test";
import { profileFor } from "../../packages/harness/dist/index.js";
import { giveAnswer, viaHarness } from "../../packages/gateway/dist/engine/harness.js";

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
it("a second question keeps the sources of the first, and its citations", async () => {
  const text = "The rink fee is 28 dollars. Skates are a separate 6 dollar charge.";
  const sources = [{ name: "rink.txt", passages: [{ text, citation: { fileName: "rink.txt", location: "paragraph 1", excerpt: text } }] }];
  const asks = async (request, given) => {
    const one = run(async () => ({ ...model, generate: async () => ({ text: "Skates are a separate 6 dollar charge [1].", finish: "stop", usage: { prompt: 9, output: 9 } }) }));
    const message = { text: "", citations: [] };
    Object.assign(one, { request, session: { id: "two-questions" } });
    Object.assign(one.live, { message, say: (words) => void (message.text += words), note: () => {}, flush: () => {}, save: () => {} });
    giveAnswer(one, await viaHarness(one, { sources: given }), given);
    return message;
  };
  assert.equal((await asks("What does the fee cover?", sources)).citations.length, 1);
  const second = await asks("Are skates in it? Cite the notes.", []);
  assert.match(second.text, /\[1\]/);
  assert.equal(second.citations[0]?.fileName, "rink.txt");
});
