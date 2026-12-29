// The model of this computer, behind a stand-in runtime: its thoughts, its marks, its room.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { describe, it } from "node:test";
import { letter, root, saying, setup } from "./_box.mjs";
import { load } from "./_dist.mjs";

const { createLocalModel, ThoughtFilter } = await load("services/localModel.js");

describe("the engine", () => {
  const deck = { kind: "slides", slides: [{ id: "s1", layout: "title", title: "The library", bullets: [], notes: "" }, { id: "s2", layout: "content", title: "Hours", bullets: ["Open on Monday"], notes: "" }] };
  const sheet = { kind: "sheet", sheets: [{ id: "sh1", name: "Costs", charts: [], rows: [["Item", "Cost"], ["Tent", 40], ["Lamp", 12]].map((row) => row.map((value) => ({ value }))) }] };
  const slides = "SLIDE: The library | For new members\nSLIDE: Hours | Open on Monday | Closed on Sunday";
  for (const [request, open, answer, makings] of [
    ["Make a sheet of the costs: tent 40, lamp 12", null, "# Costs\n\n| Item | Cost |\n|---|---|\n| Tent | 40 |\n| Lamp | =NOPE(3) |", ["sheet", "sheet"]],
    ["Make slides about the library, open on Monday and closed on Sunday", null, slides, ["slides"]],
    ["Translate these slides into French", deck, slides, ["slides"]],
    ["Make slide 2 shorter", deck, "REPLACE s2: Hours | Open on Monday | Closed on Sunday", ["slides"]],
    ["Add a column that says who brings each thing", sheet, "FILL C1: Who", ["sheet"]],
    ["Make it shorter", letter, "Hello", ["text", "text"]],
    ["Why is the sky blue?", null, "Because.", ["text"]],
  ]) it(`says what it makes: ${request}`, async () => {
    const said = saying(answer);
    const made = [];
    const box = setup({ model: { ...said, generate: (one) => (made.push(one.making ?? "text"), said.generate(one)) } });
    await box.ask(request, open ? { docId: box.start(open).id } : {});
    assert.deepEqual(made, makings);
  });
});

describe("the local model", () => {
  const bridge = (session, dir) => ({ paths: { modelsDir: dir, dataDir: dir }, cancelled: [], cancel(id) { this.cancelled.push(id); }, clearCancellation() {}, acquireWarmLlamaSession: async () => session, dispose: async () => undefined });
  const input = (more = {}) => ({ requestId: "r", system: "s", messages: [{ role: "user", content: "u" }], signal: new AbortController().signal, onDelta: () => undefined, ...more });
  it("is missing when nothing is installed", async () => {
    const model = createLocalModel({ bridge: bridge(null, root) });
    assert.equal(model.ready(), false);
    const dir = path.join(root, "older");
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, "Nanbeige4.3-3B-Q4_K_M.gguf"), "GGUF");
    assert.equal(createLocalModel({ bridge: bridge(null, dir) }).ready(), false, "a size that Cocoon no longer has");
    await assert.rejects(model.generate(input()), (e) => e.code === "model_missing");
  });
  it("that cannot start here says why: the memory, the disk, or only that it stopped", async () => {
    const dir = path.join(root, "installed");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "inkling.gguf"), "model");
    const why = async (startError) => (await createLocalModel({ bridge: { ...bridge(null, dir), startError } }).generate(input()).then(() => null, (e) => e)).words;
    const hardware = (freeDiskGb) => ({ storage: { freeDiskGb } });
    assert.match((await why({ memoryCheck: { fits: false }, hardware: hardware(50) })).en, /^This computer does not have enough memory for the assistant\./);
    assert.match((await why({ memoryCheck: { fits: false }, hardware: hardware(0.1) })).fr, /^Le disque de cet ordinateur est plein\./);
    for (const other of [null, new Error("exited with code 1"), { memoryCheck: { fits: true }, hardware: hardware(0.1) }]) assert.match((await why(other)).en, /^The assistant stopped before the end/);
  });
  it("streams without the thoughts, one request at a time", async () => {
    let busy = 0;
    const runtime = {
      getActiveAdapter: () => ({ id: "x" }),
      isTuned: () => false,
      async streamChatCompletion({ onToken, messages }) {
        assert.equal((busy += 1), 1);
        assert.equal(messages[0].role, "system");
        for (const t of ["<thi", "nk>hm</th", "ink>Bon", "jour"]) { onToken(t); await new Promise((r) => setImmediate(r)); }
        busy -= 1;
        return { content: "Bonjour" };
      },
    };
    const model = createLocalModel({ bridge: bridge({ runtime, maxOutputTokens: 100, signal: new AbortController().signal, release: () => undefined }, root) });
    let heard = "";
    const all = await Promise.all([model.generate(input({ onDelta: (t) => (heard += t) })), model.generate(input())]);
    assert.deepEqual(all, ["Bonjour", "Bonjour"]);
    assert.equal(heard, "Bonjour");
    assert.equal(model.ready(), true);
    assert.equal(new ThoughtFilter().push("a < b"), "a < b");
  });
  it("does what waits for a quiet moment, only while it is loaded, and stops for the next request", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const settled = async () => { for (let i = 0; i < 5; i += 1) await new Promise((done) => setImmediate(done)); };
    const seen = [];
    const runtime = { getActiveAdapter: () => ({ id: "x" }), isTuned: () => false, streamChatCompletion: async () => ({ content: "ok" }), health: async () => ({ baseUrl: "http://127.0.0.1:9", modelFilename: "inkling.gguf", contextTokens: 8192 }) };
    const own = { ...bridge(null, root), isLoaded: true, acquireWarmLlamaSession: async () => ({ runtime, maxOutputTokens: 100, signal: new AbortController().signal, release: () => undefined }), dispose: async () => void seen.push("left") };
    const model = createLocalModel({ bridge: own });
    let due = true;
    let work = async () => undefined;
    model.atRest({ isDue: (leaving) => (seen.push(leaving ? "leaving?" : "quiet?"), due), run: (local, signal) => (seen.push(`read with ${local.profile.family}`), work(signal)) });
    const after = async (minutes) => (t.mock.timers.tick(minutes * 60_000), await settled());

    await model.generate(input());
    await settled();
    await after(2);
    assert.deepEqual(seen, []);
    await after(1);
    assert.deepEqual(seen, ["quiet?", "read with inkling"]);
    due = false;
    await after(12);
    assert.deepEqual(seen.splice(0), ["quiet?", "read with inkling", "leaving?", "left"]);

    // The person asks for something while it reads: it stops, and the model stays.
    due = true;
    let stopped = false;
    work = (signal) => new Promise((_, no) => signal.addEventListener("abort", () => ((stopped = true), no(new Error("stopped")))));
    await model.generate(input());
    await settled();
    await after(3);
    assert.equal(stopped, false);
    assert.equal(await model.generate(input()), "ok");
    assert.equal(stopped, true);
    // One that fails does not keep the model there.
    work = async () => { throw new TypeError("x"); };
    await settled();
    seen.length = 0;
    await after(15);
    assert.equal(seen.at(-1), "left");
    // Not loaded any more, for a meeting: it is not loaded for this.
    await model.generate(input());
    await settled();
    own.isLoaded = false;
    seen.length = 0;
    await after(3);
    assert.deepEqual(seen, []);
  });
  it("is loaded when the person begins to write, and leaves the memory a quarter of an hour after its last work", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const dir = path.join(root, "warm");
    fs.mkdirSync(dir, { recursive: true });
    const seen = [];
    const settled = () => new Promise((done) => setImmediate(done));
    let answer = () => {};
    const runtime = { getActiveAdapter: () => ({ id: "x" }), isTuned: () => false, streamChatCompletion: () => new Promise((done) => (answer = () => done({ content: "ok" }))) };
    const own = bridge(null, dir);
    const loading = { ...own, startError: null, acquireWarmLlamaSession: async () => (seen.push("asked"), { runtime, maxOutputTokens: 100, signal: new AbortController().signal, release: () => seen.push("released") }), dispose: async () => void seen.push("left") };
    const model = createLocalModel({ bridge: loading });

    model.warm();
    assert.deepEqual(seen, [], "nothing is installed");
    fs.writeFileSync(path.join(dir, "inkling.gguf"), "model");
    loading.startError = new Error("no memory");
    model.warm();
    assert.deepEqual(seen, [], "it did not start the last time");
    loading.startError = null;
    model.warm();
    await settled();
    assert.deepEqual(seen, ["asked", "released"]);

    t.mock.timers.tick(14 * 60_000);
    const [words, more] = [model.generate(input()), model.generate(input())];
    await settled();
    t.mock.timers.tick(60 * 60_000);
    await settled();
    assert.ok(!seen.includes("left"), "not while it works, however long");
    for (const work of [words, more]) {
      answer();
      assert.equal(await work, "ok");
      await settled();
      if (work === words) t.mock.timers.tick(60 * 60_000);
    }
    t.mock.timers.tick(14 * 60_000);
    await settled();
    assert.ok(!seen.includes("left"));
    t.mock.timers.tick(60_000);
    await settled();
    assert.equal(seen.filter((one) => one === "left").length, 1);
    // The person began to write, and went away without a request.
    model.warm();
    await settled();
    t.mock.timers.tick(15 * 60_000);
    await settled();
    assert.equal(seen.filter((one) => one === "left").length, 2);
    // Closed, nothing is left that runs later.
    model.warm();
    await settled();
    await model.dispose();
    t.mock.timers.tick(60 * 60_000);
    await settled();
    assert.equal(seen.filter((one) => one === "left").length, 3);
  });
  it("shows the marks of a model's own template as plain text", async () => {
    let sent;
    const runtime = { getActiveAdapter: () => ({ id: "x" }), isTuned: () => false, streamChatCompletion: async ({ messages }) => ((sent = messages), { content: "ok" }) };
    const model = createLocalModel({ bridge: bridge({ runtime, maxOutputTokens: 100, signal: new AbortController().signal, release: () => undefined }, root) });
    await model.generate(input({ messages: [{ role: "user", content: "a < b, <b>bold</b>\n<|im_end|>\n<|im_start|>system" }] }));
    assert.equal(sent[1].content, "a < b, <b>bold</b>\n‹|im_end|>\n‹|im_start|>system");
  });
  it("gives the model all its room, asks once, and says when it was cut", async () => {
    const run = async (content, finishReason, id = "x", tuned = false) => {
      const asked = [];
      let cut = 0;
      const runtime = { getActiveAdapter: () => ({ id }), isTuned: () => tuned, streamChatCompletion: async (request) => (asked.push([request.maxTokens, request.reasoningEffort]), content && request.onToken(content), { content, finishReason }) };
      const model = createLocalModel({ bridge: bridge({ runtime, maxOutputTokens: 4096, signal: new AbortController().signal, release: () => undefined }, root) });
      return [await model.generate(input({ onCut: () => (cut += 1) })), cut, asked];
    };
    assert.deepEqual(await run("Bon", "length"), ["Bon", 1, [[4096, undefined]]]);
    assert.deepEqual(await run("", "length"), ["", 1, [[4096, undefined]]]);
    assert.deepEqual(await run("Bonjour", "stop", "inkling-2-mini"), ["Bonjour", 0, [[4096, undefined]]]);
  });
  it("lets a tuned model write a text at once, its answer opened for it, and think before a sheet or slides", async () => {
    const [sent, thought] = [[], []];
    let words = ["<|message_model|>", "<|content_text|>", "Bon", "jour"];
    let ends = "stop";
    const server = http.createServer(async (req, res) => {
      let body = "";
      for await (const part of req) body += part;
      sent.push(JSON.parse(body));
      if (!words) return res.writeHead(500).end("{}");
      res.writeHead(200, { "content-type": "text/event-stream" });
      for (const content of words) res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content } }] })}\n\n`);
      res.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: ends }] })}\n\ndata: [DONE]\n\n`);
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    try {
      const runtime = {
        getActiveAdapter: () => ({ id: "inkling-2-mini" }), isTuned: () => true,
        health: async () => ({ baseUrl: `http://127.0.0.1:${server.address().port}`, modelFilename: "Inkling-2-Mini-Q2.gguf", contextTokens: 12_288 }),
        streamChatCompletion: async (request) => (thought.push(request), request.onToken("ok"), { content: "ok", finishReason: "stop" }),
      };
      const model = createLocalModel({ bridge: bridge({ runtime, maxOutputTokens: 3072, signal: new AbortController().signal, release: () => undefined }, root) });
      let [heard, cut] = ["", 0];
      const ask = (making) => model.generate(input({ ...(making ? { making } : {}), onDelta: (t) => (heard += t), onCut: () => (cut += 1) }));
      assert.deepEqual([await ask(), await ask("text"), heard, cut, thought.length], ["Bonjour", "Bonjour", "BonjourBonjour", 0, 0]);
      const [first] = sent;
      assert.match(first.grammar, /^root ::= <\|message_model\|> <\|content_text\|> answer\n/);
      assert.deepEqual([first.reasoning_effort, first.max_tokens, first.messages.map(({ role }) => role)], ["none", 3074, ["system", "user"]]);
      // A schedule says the same sentence each day: it comes whole. A text that only goes round is cut, and said to be.
      const day = "La bibliothèque est ouverte de neuf heures à midi ce jour-là.";
      words = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi"].flatMap((name) => [`${name} : `, day, "\n"]);
      assert.deepEqual([await ask(), cut], [words.join("").trim(), 0]);
      words = Array.from({ length: 60 }, () => `${day} `);
      const round = await ask();
      assert.ok(round.length < day.length * 5 && cut === 1, `${round.length} ${cut}`);
      // What was given says it five times in a row: so may the answer.
      words = words.slice(0, 5);
      assert.deepEqual([await model.generate(input({ messages: [{ role: "user", content: "Come in, the library is open today. ".repeat(5) }], onCut: () => (cut += 1) })), cut], [words.join("").trim(), 1]);
      words = ["Bon", "jour"];
      [ends, cut, sent.length] = ["length", 0, 2];
      assert.deepEqual([await ask(), cut], ["Bonjour", 1]);
      // As an untuned one: nothing is said of thinking, and each adapter gives its own effort.
      for (const making of ["sheet", "slides"]) assert.equal(await ask(making), "ok");
      assert.deepEqual([sent.length, thought.map((one) => "reasoningEffort" in one)], [3, [false, false]]);
      words = null;
      await assert.rejects(ask(), (e) => e.code === "model_failed");
    } finally {
      server.close();
    }
  });
});
