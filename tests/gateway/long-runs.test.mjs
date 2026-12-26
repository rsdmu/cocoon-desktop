import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { letter, mail, saying, setup } from "./_box.mjs";
import { load, repoRoot } from "./_dist.mjs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const harness = (file) => import(pathToFileURL(path.join(repoRoot, "packages/harness/dist", file)).href);
const { editShape } = await load("gateway/engine/intent.js");
const { blocksOf } = await load("gateway/engine/markdown.js");
const { workedOut } = await load("gateway/engine/deckFigures.js");
const { slideOf } = await load("gateway/engine/draft.js");
const { goesOn } = await load("gateway/engine/filesBefore.js");
const { addressesIn } = await load("gateway/engine/material.js");
const { profileFor } = await harness("index.js");
const { sentencesOf, demandsOf } = await harness("understand/demands.js");
const { quotedIn } = await harness("understand/limits.js");
const { marked } = await harness("understand/pasted.js");
const { sentences } = await harness("evidence/text.js");
const { facts } = await harness("evidence/facts.js");

/** The gateway does one thing at a time. A rule that tries every way to share out a long run of spaces stops every screen. */
const MOST = 700;
const run = (start, bit, end = "x", size = 60_000) => start + bit.repeat(Math.floor(size / bit.length)) + end;
async function quick(what, work) {
  const from = performance.now();
  const result = await work();
  const took = performance.now() - from;
  assert.ok(took < MOST, `${what}: ${Math.round(took)} ms`);
  return result;
}

describe("long runs of one thing hold nothing up", () => {
  for (const [what, work] of [
    ["what to delete", () => editShape(run("delete", " "))],
    ["a line of dashes in a table", () => blocksOf(`| a | b |\n${run("|", "-", "x |")}\n| 1 | 2 |`)],
    ["a calculation after words", () => workedOut(run("", "a ;"), "en")],
    ["the number of a slide", () => slideOf(run("diapo", "1"), false)],
    ["a request about files of before", () => goesOn(run("", "«"), "The rink opens at nine.")],
    ["names in a request about files", () => goesOn(run("What about", " "), "The rink opens at nine.")],
    ["addresses", () => addressesIn(run("", "a", ""))],
    ["sentences of a request, full stops", () => sentencesOf(run("", "."))],
    ["sentences of a request, abbreviations", () => sentencesOf(run("", "mr. "))],
    ["demands, spaces", () => demandsOf(run("Write", " "))],
    ["demands, commas", () => demandsOf(run("Write it", ","))],
    ["words between marks", () => quotedIn(run("«", " "))],
    ["a text between marks", () => marked(run("Résume «", " "), false)],
    ["sentences of a text", () => sentences(run("", "!"))],
    ["facts, empty lines", () => facts(run("", "\n"), "en", "source")],
  ]) it(what, () => quick(what, work));

  it("a passage from the model, all spaces between two marks", async () => {
    const box = setup({ model: { ...saying(""), generate: async ({ onDelta }) => (onDelta(run('"', " ", "x", 8000)), run('"', " ", "x", 8000)) } });
    const doc = box.start(letter);
    await quick("an edit", () => box.ask("Make the first paragraph warmer", { docId: doc.id, selection: { docId: doc.id, blockIds: ["b_one"], text: "" } }));
  });

  it("requests as long as allowed, from the first word to the answer", async () => {
    const said = "Hello Marie,\n\nThe visit is on Friday at 10:30.\n\nThank you,";
    const small = { ...saying(said), local: async () => ({ profile: profileFor("Nanbeige4.3-3B-Q4_K_M.gguf"), generate: async () => ({ text: said, finish: "stop", usage: { prompt: 9, output: 9 } }), countTokens: async (text) => Math.ceil(text.length / 3), estimateMs: () => 1 }) };
    await setup({ model: small }).ask("Tell Marie I am late");
    for (const model of [small, saying(said)]) for (const text of [run("Résume « ", "\n", "x", 19_900), run("Send this to ", ".", "x", 19_900), run("Delete ", " ", "x", 19_900), run("What is ", "\n", "x", 19_900), run("Translate this: ", "-", "x", 19_900), run("", "«", "x", 19_900)]) {
      const box = setup({ model });
      const doc = box.start(mail());
      const from = performance.now();
      await box.ask(text, { docId: doc.id });
      assert.ok(performance.now() - from < 3000, `${JSON.stringify(text.slice(0, 20))}: ${Math.round(performance.now() - from)} ms`);
    }
  });
});

describe("the same rules still say the same", () => {
  it("what to delete", () => {
    for (const text of ["Delete this paragraph.", "delete  this", "Supprimez cette section !", "Efface le texte", "Remove the selection", "Remove these lines"]) assert.equal(editShape(text), "delete", text);
    for (const text of ["Delete", "Delete the word Monday", "Supprime la phrase sur le stationnement", "Remove this from the letter"]) assert.notEqual(editShape(text), "delete", text);
  });
  it("where a sentence of a request ends", () => {
    assert.deepEqual(sentencesOf("Write to Mr. Roy at 7 a.m. on May 3. Say thanks!! Write “Merci.” Then stop"), ["Write to Mr. Roy at 7 a.m. on May 3.", "Say thanks!!", "Write “Merci.”", "Then stop"]);
    assert.deepEqual(demandsOf("Group them, and name all four. Then sort them ,;").map((one) => one.text), ["Group them", "name all four.", "Then sort them"]);
  });
  it("what stands between marks", () => {
    assert.deepEqual(quotedIn("Garde « à bientôt », “see you” and \"thanks\", pas « a »"), ["à bientôt", "see you", "thanks", "a"]);
    assert.deepEqual(marked("Traduis « À bientôt, mon ami. » en anglais", false), { order: "Traduis en anglais", text: "À bientôt, mon ami." });
  });
  it("tables, sentences, addresses, numbers of slides, lists", () => {
    assert.deepEqual(blocksOf("| a | b |\n| :-- | --: |\n| 1 | 2 |").map((b) => [b.type, JSON.stringify(b).includes("--")]), [["table", false]]);
    assert.deepEqual(sentences("It opens… Really?! Yes. [2] “Come.” Now"), ["It opens…", "Really?!", "Yes. [2]", "“Come.”", "Now"]);
    assert.deepEqual(addressesIn("Write to <marie.roy@example.org>, bo+1@a-b.ca. And not @x"), ["marie.roy@example.org", "bo+1@a-b.ca"]);
    assert.equal(slideOf("Diapositive 3 : Budget | Un", false).title, "Budget");
    assert.deepEqual(facts("\n\n 2. Bring 3 chairs", "en", "source").map((fact) => fact.raw), ["3"]);
  });
});
