import assert from "node:assert/strict";
import { it } from "node:test";
import { profileFor } from "../../packages/harness/dist/index.js";
import { passagesOf } from "../../packages/gateway/dist/engine/context.js";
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
  profile: profileFor("Inkling-2-Mini-GSQ-RCO-Q2_K_XL.gguf"),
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
it("Max is left to the simple way, without a request to it or a step on the screen", async () => {
  let asked = 0;
  const one = run(async () => ({ ...model, profile: profileFor("Muse-Glimmer-1.5-30B.gguf"), generate: async () => ((asked += 1), model.generate()) }));
  assert.equal(await viaHarness(one, { sources: [], hint: "email" }), null);
  assert.deepEqual([asked, one.steps], [0, []]);
});
it("a third language is left to the simple way, and « shorter » then speaks of that text", async () => {
  const asks = (request, messages = [], id = "third") => {
    const one = run(async () => model);
    Object.assign(one, { request, session: { id, messages }, device: { scope: {} } });
    Object.assign(one.live, { message: { id: "now" } });
    return viaHarness(one, { sources: [] });
  };
  assert.equal((await asks("Write an email to Paul: the meeting is on Friday")).kind, "email");
  assert.equal(await asks("Now in Spanish"), null);
  const said = [{ id: "a", role: "user", text: "Now in Spanish", attachments: [] }, { id: "b", role: "assistant", text: "La reunión es el viernes.", status: "complete" }, { id: "c", role: "user", text: "Make it shorter", attachments: [] }, { id: "now", role: "assistant", text: "" }];
  for (const request of ["Make it shorter", "Translate it into French", "Summarize it"]) {
    assert.equal(await asks(request, said), null, request);
    // Nothing was said before: the person is told that a text is missing, and pastes it.
    assert.equal((await asks(request, [], request)).empty, true, request);
    assert.equal(await asks("The rink opens at nine.", said, request), null, request);
  }
});
it("a harness that gives up leaves a trace, without a word of the person", async (t) => {
  const said = t.mock.method(console, "error", () => {});
  const refuse = async () => { throw Object.assign(new Error("refused: Write an email to Paul"), { name: "TransportError", status: 500 }); };
  assert.equal(await viaHarness(run(async () => ({ ...model, generate: refuse })), { sources: [], hint: "email" }), null);
  const line = said.mock.calls.map((c) => c.arguments.join(" ")).join("\n");
  assert.match(line, /gave up.*TransportError 500 gateway\.test\.mjs:\d+/);
  assert.doesNotMatch(line, /Paul|refused/);
});
it("a stop ends the wait at once", async () => {
  const stop = new AbortController();
  const waiting = viaHarness(run(async () => ({ ...model, generate: () => new Promise(() => {}) }), stop.signal), { sources: [], hint: "email" });
  setTimeout(() => stop.abort(), 20);
  await assert.rejects(waiting);
});
it("the place shown is the paragraph quoted, though short ones are read together", async () => {
  const text = "The rink fee is 28 dollars.\n\nSkates are a separate 6 dollar charge.";
  const given = [{ name: "rink.txt", passages: passagesOf(text, { sourcePath: "x", fileName: "rink.txt" }, (n) => `paragraph ${n}`) }];
  assert.equal(given[0].passages.length, 1);
  const message = { text: "" };
  const live = { message, closed: false, say: (words) => void (message.text += words), note: () => {} };
  const passage = { doc: "d1", place: { kind: "paragraph", n: 1 }, text: "Skates are a separate 6 dollar charge." };
  giveAnswer({ ...run(), live }, { kind: "answer", text: "They cost 6 dollars [1].", citations: [{ n: 1, passage, quote: passage.text }], findings: [], notes: [] }, given);
  assert.equal(message.citations[0].location, "paragraph 2");
});
it("a second question keeps the sources of the first, and its citations; the first answer, said again, goes with its own source", async () => {
  const [fee, skates] = ["The rink fee is 28 dollars.", "Skates are a separate 6 dollar charge."];
  const sources = [{ name: "rink.txt", passages: [fee, skates].map((text, i) => ({ text, citation: { fileName: "rink.txt", location: `paragraph ${i + 1}`, excerpt: text } })) }];
  const messages = [];
  const asks = async (request, given, text) => {
    const one = run(async () => ({ ...model, generate: async () => ({ text, finish: "stop", usage: { prompt: 9, output: 9 } }) }));
    const message = { id: `answer ${messages.length}`, role: "assistant", text: "", citations: [], status: "complete" };
    messages.push({ id: `question ${messages.length}`, role: "user", text: request, attachments: [] }, message);
    Object.assign(one, { request, session: { id: "two-questions", messages }, device: { scope: {} } });
    Object.assign(one.live, { message, say: (words) => void (message.text += words), note: () => {}, flush: () => {}, save: () => {} });
    giveAnswer(one, await viaHarness(one, { sources: given }), given);
    return message;
  };
  const first = await asks("What does the fee cover?", sources, "The rink fee is 28 dollars [1].");
  assert.deepEqual(first.citations.map(({ location }) => location), ["paragraph 1"]);
  const second = await asks("Are skates in it? Cite the notes.", [], "The rink fee is 28 dollars [1]. Skates are a separate 6 dollar charge [2].");
  assert.match(second.text, /^Skates are a separate 6 dollar charge \[\d\]/);
  assert.deepEqual(second.citations.map(({ fileName, location }) => [fileName, location]), [["rink.txt", "paragraph 2"]]);
});
it("a title that opens the work is said once in the conversation", () => {
  const said = (pieces) => {
    const message = { text: "" };
    giveAnswer({ ...run(), live: { message, closed: false, say: (words) => void (message.text += words), note: () => {} } }, { kind: "document", title: "Rink report", pieces, findings: [], notes: [] }, []);
    return message.text;
  };
  const body = { text: "The ice is ready." };
  assert.equal(said([{ kind: "heading", level: 1, text: "Rink report" }, body]), "Rink report\n\nThe ice is ready.");
  assert.equal(said([body]), "Rink report\n\nThe ice is ready.");
});
