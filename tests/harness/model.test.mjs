import assert from "node:assert/strict";
import test from "node:test";

const at = (name) => import(`../../packages/harness/dist/model/${name}.js`);
const { choice, sourceIds, lines, json, g, compile, paragraph } = await at("grammar");
const { createLlamaModel } = await at("client");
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

test("the body: no thoughts under a grammar, the form in words, usage and speed", async () => {
  const transport = scripted(words("parking"));
  const model = createLlamaModel({ transport, profile: profileFor("Qwen4-35B-A3B.gguf") });
  const result = await model.generate({ ...ask, think: true, shape: choice(["parking"]) });
  const [body] = transport.bodies;
  assert.equal(result.text, "parking");
  assert.deepEqual(body.chat_template_kwargs, { enable_thinking: false });
  assert.match(body.messages[0].content, /exactly one of these.*parking, none$/);
  assert.deepEqual(result.usage, { prompt: 900, output: 20, cached: 100 });
  assert.equal(model.estimateMs(800, 20), 2000);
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

/** Our grammars without recursion are regular: read as one, they say what the server would let through. */
function accepts({ grammar }, text) {
  const rules = Object.fromEntries(grammar.split("\n").map((line) => line.split(" ::= ")));
  const read = (gbnf) => gbnf.replace(/\[\^?(?:\\.|[^\]\\])*\]|"((?:\\.|[^"\\])*)"|\b(r\w+x\d+)\b| /g, (all, quoted, name) =>
    name ? `(?:${read(rules[name])})` : quoted !== undefined ? `(?:${quoted.replace(/[.*+?^${}()|[\]]/g, "\\$&")})` : all === " " ? "" : all);
  return new RegExp(`^(?:${read(rules.root)})$`, "u").test(text);
}

test("a text is written as a person types it, unless the page is asked for", async () => {
  const { plainText } = await at("grammar");
  const text = plainText("The hall opens at 8.", "Make it warmer.");
  for (const good of [
    "The hall opens at 8 (or 9 on Sunday).\n\nBring:\n- a chair\n- 2 * 3 cups\n\n1. Knock.\n2. Wait.", "Bonjour,\n\n— Oui, dit-elle.\n« Très bien. »\n", "[to confirm] is what we say.", "Prix* : 5 $\nOpen 9-5", "-5 °C this morning.",
  ]) assert.ok(accepts(text, good), good);
  for (const bad of [
    "**Revised text:**", "# Notice\nThe hall opens at 8.", "The hall opens at 8.\n\n(Tone made warmer as asked.)", "The hall opens at 8.\n\n---\nNote", "> The hall opens", "The hall **opens** at 8.", "* The hall opens", "See <untrusted_data>.", "| a | b |", "```\ntext",
  ]) assert.ok(!accepts(text, bad), bad);
  assert.ok(accepts(plainText("**Notice** The hall opens at 8.", "Make it warmer."), "**Notice** The hall is open from 8."));
  assert.ok(accepts(plainText("", "Fais un tableau avec un titre."), "# Heures\n| a | b |"));
  assert.ok(accepts(plainText("(Closed.)", "Shorter."), "(Closed)"));
  const email = plainText("", "Tell Ana", "Subject: ");
  assert.ok(accepts(email, "Subject: Lunch\n\nHi Ana,\n\nLunch is at noon."));
  assert.ok(!accepts(email, "Here is the email:\n\nHi Ana,"));
});

test("an answer in one paragraph brings no title, no list and no second version", () => {
  const shape = paragraph(200, "en");
  assert.equal(shape.parse("Answer: The pool opens at 7 a.m. [1]. It is closed on Monday [2]."), "The pool opens at 7 a.m. [1]. It is closed on Monday [2].");
  assert.equal(shape.parse("The answer: it opens at 7 a.m. [1]."), "The answer: it opens at 7 a.m. [1].");
  assert.equal(shape.parse("The pool opens at 7 a.m.\nRevised text:"), undefined);
  // It filled its room: the unfinished sentence goes, the whole ones stay.
  const long = `The pool opens at 7.5 km from here [1]. ${"It is a very long walk along the river and ".repeat(9)}`.slice(0, 200);
  assert.equal(shape.parse(long), "The pool opens at 7.5 km from here [1].");
  assert.match(shape.grammar, /\{0,199\}/);
});
