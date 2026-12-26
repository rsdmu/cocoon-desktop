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
const LONG = 60_000;
const run = (start, bit, end = "x", size = LONG) => start + bit.repeat(Math.floor(size / bit.length)) + end;
const time = async (work, size) => {
  const from = performance.now();
  await work(size);
  return performance.now() - from;
};
/**
 * Over the limit, the machine may be slow or busy: a text four times shorter then takes about four times less. With a rule
 * that tries every way, it takes sixteen times less. Each length is taken twice, and the better time counts.
 */
async function quick(what, work, size = LONG) {
  const took = await time(work, size);
  if (took < MOST) return;
  fair(what, Math.min(took, await time(work, size)), Math.min(await time(work, size / 4), await time(work, size / 4)));
}
function fair(what, long, short) {
  assert.ok(long < 8 * short, `${what}: ${Math.round(long)} ms, and ${Math.round(short)} ms for a text four times shorter`);
  assert.ok(long < 10_000, `${what}: ${Math.round(long)} ms`);
}

describe("long runs of one thing hold nothing up", () => {
  for (const [what, work] of [
    ["what to delete", (size) => editShape(run("delete", " ", "x", size))],
    ["a line of dashes in a table", (size) => blocksOf(`| a | b |\n${run("|", "-", "x |", size)}\n| 1 | 2 |`)],
    ["a calculation after words", (size) => workedOut(run("", "a ;", "x", size), "en")],
    ["the number of a slide", (size) => slideOf(run("diapo", "1", "x", size), false)],
    ["a request about files of before", (size) => goesOn(run("", "«", "x", size), "The rink opens at nine.")],
    ["names in a request about files", (size) => goesOn(run("What about", " ", "x", size), "The rink opens at nine.")],
    ["addresses", (size) => addressesIn(run("", "a", "", size))],
    ["sentences of a request, full stops", (size) => sentencesOf(run("", ".", "x", size))],
    ["sentences of a request, abbreviations", (size) => sentencesOf(run("", "mr. ", "x", size))],
    ["demands, spaces", (size) => demandsOf(run("Write", " ", "x", size))],
    ["demands, commas", (size) => demandsOf(run("Write it", ",", "x", size))],
    ["words between marks", (size) => quotedIn(run("«", " ", "x", size))],
    ["a text between marks", (size) => marked(run("Résume «", " ", "x", size), false)],
    ["sentences of a text", (size) => sentences(run("", "!", "x", size))],
    ["facts, empty lines", (size) => facts(run("", "\n", "x", size), "en", "source")],
  ]) it(what, () => quick(what, work));

  it("a passage from the model, all spaces between two marks", async () => {
    let length = 0;
    const box = setup({ model: { ...saying(""), generate: async ({ onDelta }) => (onDelta(run('"', " ", "x", length)), run('"', " ", "x", length)) } });
    const doc = box.start(letter);
    await quick("an edit", (size) => ((length = size), box.ask("Make the first paragraph warmer", { docId: doc.id, selection: { docId: doc.id, blockIds: ["b_one"], text: "" } })), 8000);
  });

  it("a rule that tries every way is found, and a slow machine is not blamed", () => {
    // Given times, and not a slow rule on the clock: a busy machine measures anything.
    for (const [long, short] of [[1600, 100], [800, 100], [9000, 700]]) assert.throws(() => fair("a rule", long, short), /four times shorter/);
    assert.throws(() => fair("a rule", 10_000, 2500), /10000 ms$/);
    for (const [long, short] of [[799, 100], [2800, 700], [9999, 2500]]) assert.doesNotThrow(() => fair("a rule", long, short));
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
