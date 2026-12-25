import assert from "node:assert/strict";
import { test } from "node:test";
import { recipes } from "../../packages/harness/dist/recipes/index.js";
import { understand } from "../../packages/harness/dist/understand/index.js";
import { createEvidence } from "../../packages/harness/dist/evidence/index.js";
import { profileFor } from "../../packages/harness/dist/model/profiles.js";

const notes = (...paragraphs) => [{ id: "n", name: "notes.txt", kind: "text", paragraphs }];
const read = (request, more = {}) => understand({ request, ui: "en", sources: [], today: "2026-12-24", ...more });

/** Answers in turn; the checks let everything through: they have their own tests. */
function kitOf(...answers) {
  const prompts = [], shapes = [];
  const model = {
    profile: profileFor("Nanbeige4.3-3B"),
    countTokens: async (text) => Math.ceil(text.length / 3),
    estimateMs: () => 0,
    generate: async ({ messages, shape }) => {
      shapes.push(shape);
      prompts.push(messages.at(-1).content);
      return { text: answers.shift() ?? "", finish: "stop", usage: { prompt: 0, output: 0 } };
    },
  };
  const checks = { polish: (t) => t, verify: () => [], settle: async (text) => ({ text, findings: [], status: "clean", rounds: 0 }) };
  return { prompts, shapes, kit: { model, checks, evidence: createEvidence(), io: { signal: new AbortController().signal, emit() {} } } };
}
const run = (task, kit) => recipes.find((r) => r.kinds.includes(task.kind)).run(task, kit);

test("a request says its kind, its language and its limits", () => {
  const sources = notes("The garden opens on May 4. Bring gloves.");
  const cases = [
    ["Peux-tu traduire cette note en anglais?", "translate", "en"],
    ["Écris en anglais une lettre de remerciement au conseil", "letter", "en"],
    ["Summarize this in two sentences.", "summary", "en"],
    ["When does the garden open?", "docqa", "en"],
    ["Write an email to the supplier about the late order", "email", "en"],
    ["Raccourcis ce texte", "shorten", "en"],
  ];
  for (const [request, kind, out] of cases) {
    const task = read(request, { sources });
    assert.deepEqual([task.kind, task.out], [kind, out], request);
  }
  assert.deepEqual(read("Summarize this in two sentences.", { sources }).limits, [{ of: "sentences", min: 2, max: 2 }]);
  assert.deepEqual(read("Shorten this to under 100 words", { sources }).limits, [{ of: "words", max: 99 }]);
  assert.deepEqual(read("Résume en trois courtes puces", { sources }).limits, [{ of: "bullets", min: 3, max: 3 }]);
});

test("every demand is counted, and what must stay out is known", () => {
  const { demands } = read("Write to the shop and ask for a refund. Don’t mention the first order.", { sources: notes("x") });
  assert.deepEqual(demands.map((d) => d.verb), ["do", "ask", "exclude"]);
});

test("a pasted text is material, not an order", () => {
  const task = read("Correct this: The team are meeting on Monday at nine");
  assert.equal(task.input.sources[0].paragraphs[0], "The team are meeting on Monday at nine");
  assert.equal(task.input.request, "Correct this");
});

test("a follow-up keeps what was asked before", () => {
  const first = read("Write an email to the club about the picnic", { sources: notes("Picnic on June 6.") });
  const next = read("Add that I bring the salad", { previous: first });
  assert.deepEqual([next.kind, next.demands.length, next.input.sources.length], ["email", 2, 1]);
  const blocks = [{ id: "b1", kind: "paragraph", text: "The picnic is on June 6 at the park and everyone is welcome to come." }];
  assert.equal(read("Shorter please", { previous: first, target: { blocks } }).kind, "shorten");
  assert.deepEqual([read("Now in French", { previous: first, target: { blocks } })].map((t) => [t.kind, t.out])[0], ["translate", "fr"]);
});

test("an answer quotes the passage itself, and says when there is none", async () => {
  const task = read("When does the garden open?", { sources: notes("The garden opens on May 4.", "Bring gloves.") });
  const outcome = await run(task, kitOf("It opens on May 4 [1].").kit);
  assert.equal(outcome.citations[0].quote, "The garden opens on May 4.");
  assert.equal((await run(task, kitOf("NONE").kit)).text, "The documents do not say.");
});

test("a reply marks what the notes do not answer", async () => {
  const task = read("Reply that I can come", { sources: [{ id: "m", name: "mail", kind: "mail", turns: [{ from: "Ana", text: "Can you come on Friday? Is parking free?" }] }] });
  const { kit, prompts } = kitOf("1: Yes, I can come.\n2: NONE", "Subject: Friday\n\nHello Ana,\n\nI can come. Parking: [to confirm].");
  const outcome = await run(task, kit);
  assert.equal(outcome.subject, "Friday");
  assert.match(prompts[1], /\[to confirm\]/);
  assert.equal(outcome.notes.length, 1);
});

test("totals are made without the model, and no filled cell is written over", async () => {
  const sources = [{ id: "s", name: "b.xlsx", kind: "sheet", sheets: [{ name: "Budget", rows: [["Item", "Cost"], ["Pens", "12"], ["Paper", "30"]] }] }];
  const total = await run(read("Add the totals", { sources }), kitOf().kit);
  assert.deepEqual(total.cells, [{ sheet: "Budget", ref: "B4", formula: "=SUM(B2:B3)" }]);
  const task = read("Put a formula that doubles the cost", { sources });
  assert.deepEqual((await run(task, kitOf("B2 =B3*2\nC2 =B2*2").kit)).cells, [{ sheet: "Budget", ref: "C2", formula: "=B2*2" }]);
});

test("the open text is read by the work that does not change it", async () => {
  const target = { blocks: [{ id: "b1", text: "The pool closes at 9 p.m. on Sunday.", kind: "paragraph" }] };
  for (const [request, hint] of [["Sum this up for the notice board", "summary"], ["What do you make of it?", "ask"], ["Tell the staff", "email"]]) {
    const { kit, prompts } = kitOf("Subject: Pool\n\nThe pool closes at 9 p.m. on Sunday.");
    await run(read(request, { target, hint }), kit);
    assert.match(prompts[0], /closes at 9 p\.m\./, hint);
  }
});

test("a general request keeps the file it came with", async () => {
  const { kit, prompts } = kitOf("Fine.");
  await run(read("Any thoughts?", { sources: notes("The roof leaks."), hint: "ask" }), kit);
  assert.match(prompts[0], /roof leaks/);
});

test("without a signature, a made-up name goes from the end of an email and no sentence does", async () => {
  const ends = async (end) => (await run(read("Write an email: the key is ready. I am Paul Roy.", { hint: "email" }), kitOf(`Subject: Key\n\nHello,\n\nThe key is ready.\n\n${end}`).kit)).pieces.map((p) => p.text).join("\n").split("ready.\n")[1];
  for (const [end, kept] of [
    ["Best regards,\nCocoon", "Best regards,"],
    ["Best regards,\nThe Office of Québec", "Best regards,"],
    ["Best regards,\nAna Lee\nCity Library", "Best regards,"],
    ["Bien cordialement,\n\nCocoon", "Bien cordialement,"],
    ["Warm regards, Cocoon", "Warm regards,"],
    ["See you soon,\nCocoon", "See you soon,"],
    ["Merci!\nBonne journée,\nCocoon", "Merci!\nBonne journée,"],
    ["Best regards,\nPaul Roy", "Best regards,\nPaul Roy"],
    ["Best regards,\nPaul Roy, Library Director", "Best regards,\nPaul Roy, Library Director"],
    ["Thank you.\nIt is at the desk until 5 p.m.\nPlease bring the old one.", "Thank you.\nIt is at the desk until 5 p.m.\nPlease bring the old one."],
    ["Best regards,\nP.S. The office closes at noon on Friday.", "Best regards,\nP.S. The office closes at noon on Friday."],
  ]) assert.equal(await ends(end), kept, end);
});

test("a translated sentence and a mended one are asked for as one bare line", async () => {
  const { kit, shapes } = kitOf("no line", "no line", "Ne pas ouvrir.");
  await run(read("Translate into French", { sources: notes("Do not open.") }), kit);
  assert.ok(shapes.slice(2).length && shapes.slice(2).every((s) => /root ::= \[\^/.test(s?.grammar ?? "")));
});

test("the sentences of a text are translated together, one numbered line for each", async () => {
  const text = "The gate opens at seven every single morning of the week. Please do not block the ramp with your bicycle at any time.";
  const good = kitOf("1: La barrière ouvre à sept heures.\n2: Ne bloquez pas la rampe.");
  const outcome = await run(read("Translate into French", { sources: notes(text) }), good.kit);
  assert.equal(outcome.text, "La barrière ouvre à sept heures. Ne bloquez pas la rampe.");
  assert.equal(good.prompts.length, 1);
  const lost = kitOf("1: La barrière ouvre.", "1: La barrière ouvre.", "La barrière ouvre à sept heures.", "Ne bloquez pas la rampe.");
  assert.equal((await run(read("Translate into French", { sources: notes(text) }), lost.kit)).text, "La barrière ouvre à sept heures. Ne bloquez pas la rampe.", "a line is missing: one by one");
});

test("a translated list keeps its lines and its marks", async () => {
  const text = "1. The gate opens at seven every morning.\n2. Please keep the ramp free for the wheelchairs\nand the strollers.\n\n- Dogs stay outside the fence.";
  const { kit, prompts } = kitOf("1: La barrière ouvre à sept heures.\n2: Gardez la rampe libre.\n3: Les chiens restent dehors.");
  const outcome = await run(read("Translate into French", { sources: notes(text) }), kit);
  assert.equal(outcome.text, "1. La barrière ouvre à sept heures.\n2. Gardez la rampe libre.\n\n- Les chiens restent dehors.");
  assert.match(prompts[0], /2: Please keep the ramp free for the wheelchairs and the strollers\./);
});

test("the excerpt of a source holds the figures said, not only its closest sentence", async () => {
  const short = "The rink index stood at 164.2 for all goods. For skates it stood at 195.3.";
  const one = await run(read("What was the index for skates? Cite it.", { sources: notes(short) }), kitOf("The rink index for skates, not all goods, was 195.3 [1].").kit);
  assert.equal(one.citations[0].quote, short);
  const filler = "The committee thanked the volunteers for their patience during the long winter season at the rink. ".repeat(5);
  const long = `${filler}The index stood at 164.2 for all goods. For skates it stood at 195.3. ${filler}`;
  const two = await run(read("What was the index for skates? Cite it.", { sources: notes(long) }), kitOf("The index for skates was 195.3 [1]. For all goods the index stood at 164.2 [1].").kit);
  assert.equal(two.citations[0].quote, "The index stood at 164.2 for all goods. For skates it stood at 195.3.");
});

test("a summary is not asked to say what the text lacks", async () => {
  for (const request of ["Summarize this", "Résume ce texte"]) {
    const { kit, prompts } = kitOf("Eighty orders came in June.");
    await run(read(request, { sources: notes("Eighty orders came in June."), hint: "summary" }), kit);
    assert.doesNotMatch(prompts.at(-1), /still to be set|reste à préciser/);
  }
});

test("a question is answered in one paragraph, unless a list is asked for", async () => {
  const sources = notes("The pool opens at 7 a.m.", "It is closed on Monday.");
  const plain = kitOf("The pool opens at 7 a.m. [1].");
  await run(read("When does the pool open?", { sources }), plain.kit);
  assert.match(plain.shapes.at(-1).ask, /one paragraph/);
  const inLines = [
    "Which days is the pool closed? Answer as a list.", "When is it open? Put each day on its own line.", "Go through the opening hours point by point.", "What are the rules? Number them.",
    "Quels jours la piscine est-elle fermée? Réponds en puces.", "Donne les heures, une par ligne.", "Énumère les jours de fermeture.", "Explique la fermeture étape par étape.",
  ];
  for (const request of inLines) {
    const { kit, shapes } = kitOf("- Monday [1]");
    await run(read(request, { sources, hint: "docqa" }), kit);
    assert.doesNotMatch(shapes.at(-1).ask ?? "", /one paragraph|seul paragraphe/, request);
  }
});

test("an email stops at its closing, and what the person said to put there stays", async () => {
  const under = async (end) => (await run(read("Write an email: the key is ready. I am Paul Roy, at 514 555-0134.", { hint: "email" }), kitOf(`Subject: Key\n\nHello,\n\nThe key is ready.\n\n${end}`).kit)).pieces.map((p) => p.text).join("\n").split("ready.\n")[1];
  for (const [end, kept] of [
    ["Best regards,\n\nBest regards, write an email to say that the key is ready and that it is at the", "Best regards,"],
    ["Cordialement,\n[Nom de l’organisme]", "Cordialement,"],
    ["Best regards,\n[Your Name]\nPaul Roy", "Best regards,\nPaul Roy"],
    ["Best regards,\nPaul Roy\n514 555-0134", "Best regards,\nPaul Roy\n514 555-0134"],
    ["Best regards,\nPaul Roy\nP.S. The office is closed at noon on Friday, so come before then please.", "Best regards,\nPaul Roy\nP.S. The office is closed at noon on Friday, so come before then please."],
    ["Thank you\nThe old key can go in the box beside the front door at any time.\nBest regards,", "Thank you\nThe old key can go in the box beside the front door at any time.\nBest regards,"],
  ]) assert.equal(await under(end), kept, end);
});

test("a second draft is asked for with what was forgotten, and nothing about faults", async () => {
  const { kit, prompts } = kitOf("Subject: Key\n\nHello.", "Subject: Key\n\nThe key is ready.\n\nBest regards,\n[Your Name]");
  let again;
  kit.checks.settle = async (text, _brief, _finish, tools) => { again = await tools.again(2, ["514 555-0134", "Friday"]); return { text, findings: [], status: "clean", rounds: 0 }; };
  await run(read("Write an email: the key is ready.", { hint: "email" }), kit);
  assert.equal(again.text, "The key is ready.\n\nBest regards,", "without its subject, like the first");
  assert.equal(prompts[1], `${prompts[0]}\n\nDo not leave out: 514 555-0134; Friday`);
});
