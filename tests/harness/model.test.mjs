import assert from "node:assert/strict";
import net from "node:net";
import test from "node:test";

const at = (name) => import(`../../packages/harness/dist/model/${name}.js`);
const { choice, sourceIds, lines, json, g, compile } = await at("grammar");
const { createLlamaModel } = await at("client");
const { loopbackTransport } = await at("transport");
const { leaning } = await import("../../packages/harness/dist/check/judge.js");
const { createGuard } = await at("guard");
const { profileFor } = await at("profiles");

const signal = new AbortController().signal;
const words = (text, finish = "stop") => [
  ...text.match(/\S+\s*/g).map((content) => ({ choices: [{ delta: { content } }] })),
  { choices: [{ delta: {}, finish_reason: finish }] },
  { choices: [], usage: { prompt_tokens: 900, completion_tokens: 20 }, timings: { cache_n: 100, prompt_n: 800, prompt_ms: 1000, predicted_n: 20, predicted_ms: 1000 } },
];
function scripted(...answers) {
  const bodies = [];
  return {
    bodies,
    async post(path, body, { signal: stop, onFrame }) {
      bodies.push(body);
      const answer = answers[Math.min(bodies.length, answers.length) - 1];
      if (answer instanceof Error) throw answer;
      if (answer === "silence") return new Promise((_, reject) => stop.addEventListener("abort", () => reject(stop.reason)));
      for (const frame of answer) { stop.throwIfAborted(); onFrame(frame); }
    },
  };
}
const ask = { messages: [{ role: "user", content: "Hello" }], kind: "extract", maxTokens: 50, signal };
const LOOP = words("The caretaker checks the blue door today. ".repeat(12));

test("shapes read what fits and refuse the rest", () => {
  assert.equal(choice(["a", "b"]).parse(" b\n"), "b");
  assert.equal(choice(["a"]).parse("none"), "none");
  assert.equal(choice(["a"], { none: false }).parse("none"), undefined);
  assert.deepEqual(sourceIds(["1", "2", "3"], 2).parse("1, 3"), ["1", "3"]);
  assert.deepEqual(sourceIds(["1"], 2).parse("none"), []);
  assert.equal(sourceIds(["1", "2"], 2).parse("4"), undefined);
  assert.match(sourceIds(["1"], 2).ask, /^Answer only .* or none: 1$/);
  assert.match(sourceIds(["1"], 2, "fr").ask, /^Répondez seulement .* par none .* : 1$/);
  const two = lines(["b1", "b2"], 20);
  assert.deepEqual(two.parse("b1: Un : deux\nb2: Trois"), [{ id: "b1", text: "Un : deux" }, { id: "b2", text: "Trois" }]);
  assert.equal(two.parse("b1: Un"), undefined, "a line is missing");
  assert.equal(two.parse(`b1: ${"x".repeat(20)}\nb2: y`), undefined, "a line was cut");
});

test("JSON is checked again after the grammar", () => {
  const shape = json({ type: "object", properties: { n: { type: "integer" }, tags: { type: "array", maxItems: 2, items: { type: "string", enum: ["x", "y"] } } } }, (value) => value, 50);
  assert.deepEqual(shape.parse('{"n": 38, "tags": ["x"]}'), { n: 38, tags: ["x"] });
  assert.equal(shape.parse('{"n": 38, "tags": ["z"]}'), undefined);
  assert.equal(shape.parse('{"n": 38, "ta'), undefined);
  assert.match(compile(g.lit('say "hi"\n')), /^root ::= "say \\"hi\\"\\n"$/);
});

test("the guard sees loops, not tables or drawings", () => {
  assert.equal(createGuard().push("Please bring the signed form on Monday. ".repeat(4)), "loop");
  assert.equal(createGuard().push("one two three four five six seven eight nine ten eleven twelve ".repeat(4)), "loop");
  assert.equal(createGuard().push(`Start${" ".repeat(100)}`), "runaway");
  assert.equal(createGuard().push("| a | b |\n|---|---|\n".repeat(20)), undefined);
  assert.equal(createGuard().push("┌──────┐\n│      │\n".repeat(20)), undefined);
});

test("three messages may say the same things, and one said again and again is a loop", () => {
  const cut = (text) => {
    const guard = createGuard();
    for (let at = 0; at <= text.length; at += 5) if (guard.push(text.slice(0, at))) return at;
    return null;
  };
  const message = (to) => `${to}\n\nThe paint you asked for comes ten days later than planned. We are sorry for the trouble that this makes for your work.\nYou may keep the date or choose another colour that we have here today.\n\nThank you for waiting,\n\n`;
  const lettre = (to) => `${to}\n\nLa peinture que vous attendez arrivera dix jours plus tard que prévu. Nous sommes désolés des ennuis que cela vous cause au travail.\n\nMerci de votre patience,\n\n`;
  assert.equal(cut(["Hi Ana,", "Hi Luc,", "Hi Mina,", "Hi Omar,", "Hi Rosa,"].map(message).join("")), null);
  assert.equal(cut(["**Message 1 – Ana**", "**Message 2 – Luc**", "**Message 3 – Mina**"].map((to) => message(`${to}\n\nHello,`)).join("---\n\n")), null);
  assert.equal(cut(["Bonjour Ana,", "Bonjour Luc,", "Chère Mina,"].map(lettre).join("")), null);
  assert.equal(cut(["### Version A", "### Version B", "### Version C"].map(lettre).join("")), null);
  assert.ok(cut(message("Hi Ana,").repeat(6)) !== null);
  // A model that loops can count: eight texts may share a sentence, and no more.
  const counted = (open, write, many) => cut(Array.from({ length: many }, (_, i) => write(open(i + 1))).join(""));
  for (const [open, write] of [[(n) => `**Option ${n}**`, message], [(n) => `Note ${n} :`, lettre]]) {
    assert.equal(counted(open, write, 8), null);
    const at = counted(open, write, 30) ?? Infinity;
    assert.ok(at < write(open(1)).length * 9 + 40, `cut after ${at} characters`);
  }
  const own = (n) => `**Option ${n}**\n\nThe room of plan ${n} is painted in its own colour, number ${n * 7}.\n\n`;
  assert.equal(cut(Array.from({ length: 30 }, (_, i) => own(i + 1)).join("")), null, "thirty texts that differ");
  assert.equal(cut(Array.from({ length: 8 }, (_, i) => message(`**Option ${i + 1}**`)).join("") + own(9) + own(10)), null, "eight that share, and two of their own");
  assert.ok(cut(["Hi Ana,", "Hi Luc,"].map(message).join("").repeat(5)) !== null);
  assert.ok(cut(`Hi Ana,\n\n${"The paint comes ten days later than planned. ".repeat(5)}`) !== null);
});

test("the body: no thoughts under a grammar, the form in words, usage and speed", async () => {
  const transport = scripted(words("parking"));
  const model = createLlamaModel({ transport, profile: profileFor("Muse-Glimmer-1.5-30B.gguf") });
  const result = await model.generate({ ...ask, think: true, shape: choice(["parking"]) });
  const [body] = transport.bodies;
  assert.equal(result.text, "parking");
  assert.deepEqual([body.reasoning_effort, body.thinking_budget_tokens], ["low", undefined]);
  assert.match(body.messages[0].content, /exactly one of these.*parking, none$/);
  assert.deepEqual(result.usage, { prompt: 900, output: 20, cached: 100 });
  assert.equal(model.estimateMs(800, 20), 2000);
});

test("each request replaces the effort the server was started with", async () => {
  const { glimmerAdapter } = await import("../../packages/model-adapters/dist/index.js");
  const args = glimmerAdapter.buildServerArgs({ modelPath: "/m.gguf", contextTokens: 16384, maxOutputTokens: 2400, threads: 4, executionMode: "gpu", gpuLayers: 99, host: "127.0.0.1", port: 1, cachePrompt: true });
  assert.ok(args.includes("--reasoning-effort"), "without this flag the rule is not needed");
  const transport = scripted(words("Yes."));
  const model = createLlamaModel({ transport, profile: profileFor("Muse-Glimmer-1.5-30B.gguf") });
  for (const think of [false, true]) await model.generate({ ...ask, think });
  await model.generate({ ...ask, think: true, thinkTokens: 900 });
  // The template takes no effort at all for the longest thinking, and « off » is an error for it.
  assert.deepEqual(transport.bodies.map((body) => [body.reasoning_effort, body.thinking_budget_tokens]), [["low", undefined], ["low", 768], ["low", 900]]);
});

test("a model that thinks even when told not to is held to the opening of an answer, which nobody sees", async () => {
  const profile = profileFor("Inkling-2-Mini-Q2.gguf");
  const chunks = (...some) => [...some.map((content) => ({ choices: [{ delta: { content } }] })), { choices: [{ delta: {}, finish_reason: "stop" }] }];
  const heard = [];
  for (const [answer, text] of [
    [chunks("<|message_model|>", "<|content_text|>", "It is", " open."), "It is open."],
    [chunks("<|message", "_model|><|content_text|>It is", " open."), "It is open."],
    [chunks("It is", " open."), "It is open."],
    [chunks("<b>", "Open"), "<b>Open"],
  ]) {
    const transport = scripted(answer);
    let said = "";
    const result = await createLlamaModel({ transport, profile }).generate({ ...ask, onDelta: (delta) => { said += delta; } });
    assert.deepEqual([result.text, said], [text, text]);
    heard.push(transport.bodies[0].grammar);
  }
  assert.match(heard[0], /^root ::= <\|message_model\|> <\|content_text\|> answer\nanswer ::= \[\^\\x00\]\*$/);
  const asked = async (more, of = profile) => { const transport = scripted(words("parking")); await createLlamaModel({ transport, profile: of }).generate({ ...ask, ...more }); return transport.bodies[0].grammar; };
  assert.match(await asked({ shape: choice(["parking"]) }), /^root ::= <\|message_model\|> <\|content_text\|> answer\nanswer ::= .*parking/);
  assert.equal(await asked({ think: true }), undefined, "it may think when it is asked to");
  assert.equal(await asked({}, profileFor("a-model-nobody-knows.gguf")), undefined);
});

test("Cocoon Wing is held to the opening of its own template, and stops before a second message", async () => {
  const profile = profileFor("Muse-Glimmer-1.5-30B.gguf");
  const transport = scripted([" to", "=us", "er<|message|>It is", " open."].map((content) => ({ choices: [{ delta: { content } }] })).concat({ choices: [{ delta: {}, finish_reason: "stop" }] }), words("Yes."), words("Yes."));
  const model = createLlamaModel({ transport, profile });
  assert.equal((await model.generate(ask)).text, "It is open.");
  await model.generate({ ...ask, stop: ["END"] });
  await model.generate({ ...ask, think: true });
  const [plain, stopped, thought] = transport.bodies;
  assert.equal(plain.grammar, 'root ::= " to" "=user" <|message|> answer\nanswer ::= [^\\x00]*');
  assert.deepEqual([plain.stop, stopped.stop], [["<|start|>"], ["END", "<|start|>"]]);
  assert.deepEqual([thought.stop, thought.grammar], [undefined, undefined], "its thoughts are a message of their own");
});

test("the first word that counts comes after the opening", async () => {
  const token = (name, p = 1) => ({ choices: [{ delta: { content: name }, logprobs: { content: [{ token: name, logprob: Math.log(p), top_logprobs: [{ token: name, logprob: Math.log(p) }] }] } }] });
  const transport = scripted([token("<|message_model|>"), token("<|content_text|>"), token("yes", 0.75), { choices: [{ delta: {}, finish_reason: "stop" }] }]);
  const result = await createLlamaModel({ transport, profile: profileFor("inkling-2") }).generate({ ...ask, topProbs: 3 });
  assert.deepEqual(result.probs.map((one) => one.token), ["yes"]);
  const room = async (name) => { const asked = scripted(words("yes")); await createLlamaModel({ transport: asked, profile: profileFor(name) }).generate({ ...ask, maxTokens: 1 }); return asked.bodies[0].max_tokens; };
  assert.deepEqual([await room("inkling-2"), await room("x")], [3, 1], "the opening takes no room from the answer");
});

test("a loop is tried once more, unless its words were shown", async () => {
  const again = scripted(LOOP, words("All is well."));
  assert.equal((await createLlamaModel({ transport: again, profile: profileFor("x") }).generate(ask)).text.trim(), "All is well.");
  assert.equal(again.bodies[1].dry_multiplier, 0.5);
  const shown = scripted(LOOP);
  const result = await createLlamaModel({ transport: shown, profile: profileFor("x") }).generate({ ...ask, onDelta() {} });
  assert.equal(result.finish, "loop");
  assert.equal(shown.bodies.length, 1);
});

test("cut, silent, cancelled and broken answers are told apart", async () => {
  const run = (answer, extra = {}) => createLlamaModel({ transport: scripted(answer), profile: profileFor("x"), silenceMs: 20 }).generate({ ...ask, ...extra });
  assert.equal((await run(words("half", "length"))).finish, "length");
  assert.equal((await run([{ choices: [{ delta: { content: "half" } }] }])).finish, "length", "the stream closed early");
  assert.equal((await run("silence")).finish, "timeout");
  assert.equal((await run("silence", { signal: AbortSignal.timeout(2) })).finish, "cancelled");
  await assert.rejects(run(new Error("refused")), /refused/);
  await assert.rejects(run([{ error: { code: 400, message: "too long" } }]), /too long/);
});

test("tokens are estimated when the server cannot count", async () => {
  assert.equal(await createLlamaModel({ transport: scripted(new Error("no")), profile: profileFor("x") }).countTokens("abcdef"), 2);
});

test("a line put in the place of another brings nothing around it", async () => {
  const { inPlaceOf } = await at("grammar");
  const shape = inPlaceOf("The shed key is under the mat.", "fr");
  assert.equal(shape.parse("Traduction en français : La clé du cabanon est sous le tapis."), "La clé du cabanon est sous le tapis.");
  assert.equal(shape.parse("Voici la phrase demandée : La clé est là."), "La clé est là.");
  for (const label of ["Revised text:", "Here is the rewritten version:", "**Texte réécrit** :".replace(/\*/g, ""), "Nouvelle version :"]) assert.equal(shape.parse(`${label} La clé est là.`), "La clé est là.", label);
  assert.equal(shape.parse("La clé est là.\nNote : fidèle."), undefined);
  assert.equal(shape.parse("Heures : 9 h à 17 h"), "Heures : 9 h à 17 h", "a colon of the text itself stays");
  for (const said of ["Voici l’horaire : la salle ouvre à midi.", "Voici la liste : pommes et pain.", "Réponse : 4 heures"]) assert.equal(shape.parse(said), said, "words of the text are not a label");
  assert.equal(inPlaceOf("Below is the translation: hello.", "fr").parse("Voici la traduction : bonjour."), "Voici la traduction : bonjour.");
  const [start, rest] = shape.grammar.match(/\[\^.*?[^\\]\]/g);
  for (const mark of ["*", "«", '\\"', "#", "("]) assert.ok(start.includes(mark), mark);
  assert.ok(rest.includes("*") && !rest.includes("«"), "quotation marks may come inside");
  const [quote, bold] = inPlaceOf("« **Fermé** »", "en").grammar.match(/\[\^.*?[^\\]\]/g);
  assert.ok(!quote.includes("«") && !bold.includes("*"), "what the old line had is allowed");
});

/** A server that gives these pieces, byte for byte as llama-server b13755 does, and closes. */
async function onTheWire(t, ...pieces) {
  const chunk = (frame) => `data: ${JSON.stringify(frame)}\n\n`;
  const sized = (text) => `${Buffer.byteLength(text).toString(16)}\r\n${text}\r\n`;
  const server = net.createServer((socket) => {
    socket.on("error", () => undefined);
    socket.once("data", async () => {
      socket.write("HTTP/1.1 200 OK\r\nKeep-Alive: timeout=5, max=100\r\nContent-Type: text/event-stream\r\nServer: llama.cpp\r\nTransfer-Encoding: chunked\r\n\r\n");
      for (const [i, frames] of pieces.entries()) {
        await new Promise((resolve) => setTimeout(resolve, 5));
        socket.write(frames.map((frame) => sized(chunk(frame))).join("") + (i === pieces.length - 1 ? "0\r\n\r\n" : ""));
      }
      socket.end();
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  return createLlamaModel({ transport: loopbackTransport(`http://127.0.0.1:${server.address().port}`), profile: profileFor("Muse-Glimmer-1.5-30B.gguf", { contextTokens: 8192 }) });
}

const reading = (processed) => ({ choices: [{ finish_reason: null, index: 0, delta: { role: "assistant", content: null } }], prompt_progress: { total: 960, cache: 0, processed } });
const refused = { error: { code: 500, message: "The model produced output that does not match the expected peg-native format", type: "server_error" } };

test("an engine that fails in the middle of an answer and closes leaves nobody waiting", { timeout: 20_000 }, async (t) => {
  const yes = { token: "yes", logprob: -0.1, top_logprobs: [{ token: "yes", logprob: -0.1 }] };
  const word = await onTheWire(t, [reading(0)], [reading(960)], [{ choices: [{ finish_reason: null, index: 0, delta: { content: null }, logprobs: { content: [yes] } }] }], [refused]);
  for (let i = 0; i < 3; i += 1) await assert.rejects(leaning(word, "Is it open?", ["yes", "no"], signal), { name: "TransportError", status: 500 });
  const text = await onTheWire(t, [reading(960)], [{ choices: [{ delta: { content: "Good morn" } }] }, refused]);
  await assert.rejects(text.generate({ ...ask, onDelta: () => undefined }), { name: "TransportError", status: 500 });
});

test("an answer that we end as the server closes is given all the same", { timeout: 20_000 }, async (t) => {
  const model = await onTheWire(t, [reading(960)], LOOP.slice(0, -2));
  assert.equal((await model.generate({ ...ask, onDelta: () => undefined })).finish, "loop");
  const stop = new AbortController();
  const stopped = await onTheWire(t, [reading(960)], [{ choices: [{ delta: { content: "Good" } }] }]);
  assert.equal((await stopped.generate({ ...ask, signal: stop.signal, onDelta: () => stop.abort() })).finish, "cancelled");
});
