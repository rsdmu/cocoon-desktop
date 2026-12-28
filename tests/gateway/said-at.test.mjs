// Short paragraphs are read together: the place shown beside an answer is still that of the words cited.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { p, saying, setup } from "./_box.mjs";
import { load } from "./_dist.mjs";

const { CitationFilter } = await load("gateway/engine/citing.js");
const { passagesOf } = await load("gateway/engine/context.js");
const { giveAnswer } = await load("gateway/engine/harness.js");

const NOTES = ["Notes of the evening", "The hall costs 1,250 $ from July 1.", "Luc calls the plumber before Friday.", "The choir sings on August 12, and Nadia Fortin opens the door."];
const read = (lines, where = (n) => `paragraph ${n}`) => passagesOf(lines.join("\n\n"), { sourcePath: "/ok/notes.docx", fileName: "notes.docx" }, where);

/** The answer as it is shown, and the place of each source. */
function shown(answer, passages = read(NOTES)) {
  const [whole, bits] = [[answer], answer.match(/[\s\S]{1,3}/g)].map((pieces) => {
    const filter = new CitationFilter(passages);
    const text = pieces.map((piece) => filter.push(piece)).join("") + filter.end();
    return [text, filter.used.map(({ location }) => location), filter.used.map(({ excerpt }) => excerpt)];
  });
  assert.deepEqual(bits, whole, "the same, word by word");
  return whole;
}
const places = (answer, passages) => shown(answer, passages)[1];

describe("the place of a fact", () => {
  it("each fact has its own paragraph, and the same paragraph one number", () => {
    const [text, at, excerpts] = shown("The hall is 1,250 $ [1]. The choir sings on August 12 [1]. The price begins on July 1 [1].");
    assert.equal(text, "The hall is 1,250 $ [1]. The choir sings on August 12 [2]. The price begins on July 1 [1].");
    assert.deepEqual(at, ["paragraph 2", "paragraph 4"]);
    assert.deepEqual(excerpts, [NOTES[1], NOTES[3]]);
  });

  it("an answer in the other language finds it by its figures and its names", () => {
    assert.deepEqual(places("La salle coûte 1 250 $ [1].\nLa porte est ouverte par Nadia Fortin [1]."), ["paragraph 2", "paragraph 4"]);
  });

  it("when nothing says which, all the paragraphs read together", () => {
    assert.deepEqual(places("Everything is ready [1]."), ["paragraphs 1–4"]);
    assert.deepEqual(places("Luc calls the plumber [1].\n[1] Everything is ready."), ["paragraph 3", "paragraphs 1–4"]);
    assert.equal(shown("Everything is ready [1].")[2][0], NOTES.join("\n"));
    assert.deepEqual(places("Tout est prêt [1].", read(NOTES, (n) => `paragraphe ${n}`)), ["paragraphes 1–4"]);
  });

  it("a sentence made of two paragraphs shows from the first to the last", () => {
    assert.deepEqual(places("The hall costs 1,250 $ and the choir sings on August 12 [1]."), ["paragraphs 2–4"]);
    assert.deepEqual(places("The plumber is called before Friday, says Nadia [1]."), ["paragraphs 3–4"]);
    // A figure taken from another paragraph counts, even alone.
    assert.deepEqual(places("The garden opens at noon and its long fence of cedar is new, for 480 $ [1].", read(["The garden opens at noon; its long fence of cedar is new.", "Total: 480 $"])), ["paragraphs 1–2"]);
    // The same figure in two places: nothing says which.
    assert.deepEqual(places("It is 90 $ [1].", read(["Ana pays 90 $.", "Luc pays 90 $."])), ["paragraphs 1–2"]);
  });

  it("a word that several paragraphs share weighs little, unless almost all is shared", () => {
    const works = ["The piano in the hall was tuned on Monday.", "The hall is closed.", "The hall has a new floor."];
    assert.deepEqual(places("The hall piano was tuned [1].", read(works)), ["paragraph 1"]);
    assert.deepEqual(places("The blue door of the shop opens at new times [1].", read(["The blue door of the shop stays closed until Monday.", "The blue door of the shop then opens, at times to be told."])), ["paragraph 2"]);
    const counts = ["In May 2024, Ana counted 310 chairs.", "In June 2024, Luc counted 290 chairs."];
    assert.deepEqual(places("In 2024 there were 310 chairs, as counted [1].", read(counts)), ["paragraph 1"]);
    assert.deepEqual(places("On Monday, forty bags of flour were collected [1].", read(["Monday’s list asks for flour, in bags.", "The slip says: bags of flour collected, 40."])), ["paragraphs 1–2"]);
    assert.deepEqual(places("The tuned piano is old [1].", read(["The piano is old and was tuned.", "The piano is tuned."])), ["paragraphs 1–2"]);
  });

  it("a mark after the full stop stands for all that was said since the last one, on its line", () => {
    assert.deepEqual(places("The hall costs 1,250 $. Luc calls the plumber. [1]"), ["paragraphs 2–3"]);
    assert.deepEqual(places("The hall costs 1,250 $. Luc calls the plumber [1]."), ["paragraph 3"]);
    assert.deepEqual(places("The hall costs 1,250 $ [1] and the choir sings on August 12 [1]."), ["paragraph 2", "paragraph 4"]);
    assert.deepEqual(places("The hall costs 1,250 $.\n- Luc calls the plumber. [1]"), ["paragraph 3"]);
  });

  it("two marks side by side stand for the same words, each in its own source", () => {
    const passages = [...read(NOTES), ...read(["Prices", "Hall: 1,250 $", "Chairs: 40 $"])];
    assert.deepEqual(places("The hall costs 1,250 $ [1][2].", passages), ["paragraph 2", "paragraph 2"]);
    assert.equal(shown("The hall costs 1,250 $ [1][2].", passages)[0], "The hall costs 1,250 $ [1][2].");
  });

  it("the pieces of a long paragraph are one place, and a page or a slide stays what it is", () => {
    const long = `${"The committee met again to speak of the garden and of its fence. ".repeat(25)}The fence costs 480 $.`;
    assert.ok(places("The fence costs 480 $ [1] [2] [3].", read([long])).every((at) => at === "paragraph 1"));
    const page = read(NOTES, () => "page 7");
    assert.deepEqual(shown("Luc calls the plumber [1].", page).slice(1), [["page 7"], [page[0].citation.excerpt]]);
  });

  it("an answer that code checked keeps the words it quotes, and gets the same places", () => {
    const passages = read(NOTES);
    const given = (text, quote, doc = "d1") => {
      const message = { citations: [] };
      const run = { locale: "en", session: { id: "s" }, live: { message, closed: false, say: (words) => { message.text = words; }, note: () => undefined } };
      const passage = { doc, place: { kind: "paragraph", n: 1 }, text: passages[0].text };
      giveAnswer(run, { kind: "answer", text, citations: [{ n: 3, passage, quote }], findings: [], notes: [] }, [{ name: "notes", passages }]);
      return [message.text, ...message.citations.map(({ location, excerpt }) => `${location}: ${excerpt}`)];
    };
    const two = `${NOTES[2]}\n${NOTES[3]}`;
    assert.deepEqual(given("Luc calls the plumber[3]. The choir sings on August 12 [3].", two), ["Luc calls the plumber [1]. The choir sings on August 12 [2].", `paragraph 3: ${NOTES[2]}`, `paragraph 4: ${NOTES[3]}`]);
    assert.deepEqual(given("On August 12 [3].", "The choir sings on August 12"), ["On August 12 [1].", "paragraph 4: The choir sings on August 12"]);
    assert.deepEqual(given("Everything is ready [3].", two), ["Everything is ready [1].", `paragraphs 3–4: ${two}`]);
    assert.deepEqual(given("Everything is ready [3].", NOTES[1]), ["Everything is ready [1].", `paragraph 2: ${NOTES[1]}`]);
    assert.deepEqual(given("On August 12 [3] [4].", NOTES[3], "gone"), ["On August 12."]);
  });

  it("the model is given the same text and the same numbers, and never sees those of the screen", async () => {
    const work = setup({ model: saying("The hall is 1,250 $ [1]. The choir sings on August 12 [1].", "Friday [1].") });
    work.start({ kind: "text", blocks: NOTES.map((text, i) => p(`b_${i}`, text)) }, "Notes");
    const m = await work.ask("When does the choir sing, and what does the hall cost?");
    assert.deepEqual(m.citations.map(({ location }) => location), ["paragraph 2", "paragraph 4"]);
    assert.match(work.model.calls[0].messages.at(-1).content, /\[1\] Notes of the evening\nThe hall costs/);
    await work.ask("And by when does Luc call the plumber?");
    const [, answered] = work.model.calls[1].messages;
    assert.equal(answered.content, "The hall is 1,250 $. The choir sings on August 12.");
  });
});
