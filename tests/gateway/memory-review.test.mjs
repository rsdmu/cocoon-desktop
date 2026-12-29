// The memory that keeps itself: once a day, what was typed since the last time, in the person's words.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { device, saying, setup } from "./_box.mjs";

const ON = { memoryDaily: true };
const box = (values = ON) => setup({ model: saying("Fine."), memory: true, values });
/** Typed by hand, as the window says it. */
const typed = { typed: true };
const day = (n) => new Date(2027, 0, n, 9);
const active = ({ memory }) => memory.list().filter((line) => !line.replacedAt).map(({ text }) => text);
const another = (work, more = {}) => work.talk(work.sessions.create({ origin: "desktop", ...more }).id);
const tell = async (work, ...texts) => { for (const text of texts) await another(work)(text, typed); };

describe("the daily review of the memory", () => {
  it("keeps short lines in the person's words, with their day and their conversation", async () => {
    const work = box();
    await work.ask("By the way, the office closes at 4 p.m. Write a sign for the door.", typed);
    await tell(work, "Mon propriétaire est Paul Roy. Écris-lui au sujet du chauffage.", "Explain photosynthesis");
    const review = work.memory.review(day(2));
    assert.deepEqual([review.added, review.replaced, review.merged, review.full], [2, 0, 0, false]);
    const lines = work.memory.list();
    assert.deepEqual(lines.map(({ text }) => text).sort(), ["Mon propriétaire est Paul Roy", "The office closes at 4 p.m."]);
    assert.ok(lines.every(({ byItself, createdAt, session }) => byItself && createdAt === day(2).toISOString() && session.id));
    // It serves like any other line.
    await another(work)("Write a letter about the office hours");
    assert.match(work.model.calls.at(-1).system, /- The office closes at 4 p\.m\./);
  });

  it("reads once a day, and only what is new", async () => {
    const work = box();
    await tell(work, "The office closes at 4");
    assert.equal(work.memory.review(day(2)).added, 1);
    await tell(work, "The library opens at 9");
    assert.equal(work.memory.review(day(2)), null, "the same day");
    assert.equal(work.memory.review(day(3)).added, 1);
    assert.equal(work.memory.review(day(4)), null, "nothing new");
    // After a restart, and with a clock put back, nothing is read twice.
    assert.equal(work.remembers().review(day(1)), null);
    assert.equal(work.memory.list().length, 2);
  });

  it("never reads what was not typed, nor what was typed while the memory was shut", async () => {
    const work = box();
    await another(work)("My landlord is Paul Roy");
    await another(work, { memory: false })("My landlord is Paul Roy", typed);
    for (const values of [{ useMemory: false }, { memoryDaily: false }]) {
      work.settings.patch(values);
      await tell(work, "My landlord is Paul Roy");
      assert.equal(work.memory.review(day(2)), null);
      work.settings.patch({ useMemory: true, memoryDaily: true });
    }
    const phone = { id: "tel", kind: "phone", scope: { sessionId: work.session.id, docId: null, canEdit: true, canApprove: false } };
    await work.talk(work.session.id, phone)("My landlord is Paul Roy", typed);
    assert.equal(work.memory.review(day(3)), null);
    assert.deepEqual(work.memory.list(), []);
    // Off from the start, until it is measured.
    assert.equal(setup({ memory: true }).settings.get().memoryDaily, false);
  });

  it("reads nothing that is made up, quoted, or said in a text for somebody else", async () => {
    const work = box();
    await tell(work, "Write a story. My landlord is Karl Marsh. I work at the library.", "Tell the tenants: the office closes at 4. My landlord is Paul Roy.", "Correct this “My landlord is Karl Marsh. The office closes at 4.”", "Write on behalf of my sister. I work at the library.", `The office closes at 4.${"\nA line.".repeat(8)}`, `The office closes at 4. ${"More words here. ".repeat(100)}`);
    assert.equal(work.memory.review(day(2)), null);
  });

  it("makes one line of what several conversations say, and the newest serves", async () => {
    const work = box();
    await tell(work, "Choir is on Wednesdays at 7 pm", "Our choir meets every Wednesday at 19:00", "Choir is on Wednesdays at 7 pm.");
    assert.deepEqual([work.memory.review(day(2)).added, active(work)], [1, ["Choir is on Wednesdays at 7 pm"]]);
    await tell(work, "Choir is on Thursdays at 7 pm", "My landlord is Paul Roy");
    assert.equal(work.memory.review(day(3)).replaced, 1);
    await tell(work, "My landlord is Ana Côté", "My sister is Rosa", "My sister is Zoé");
    work.memory.review(day(4));
    assert.deepEqual(active(work).sort(), ["Choir is on Thursdays at 7 pm", "My landlord is Ana Côté", "My sister is Rosa", "My sister is Zoé"]);
    // What was replaced stays, and can be read.
    assert.deepEqual(work.memory.list().filter((line) => line.replacedAt).map(({ text }) => text).sort(), ["Choir is on Wednesdays at 7 pm", "My landlord is Paul Roy"]);
    // Another day and another hour is a second time.
    await tell(work, "Choir is on Sundays at 10");
    work.memory.review(day(5));
    assert.ok(active(work).includes("Choir is on Thursdays at 7 pm") && active(work).includes("Choir is on Sundays at 10"));
  });

  it("ends a line that the person takes back", async () => {
    for (const [was, now] of [["Choir is on Wednesdays", "Choir is not on Wednesdays any more"], ["The office closes at 4", "The office no longer closes at 4."], ["The office closes at 4", "The office doesn’t close at 4 any more, it closes later"], ["La chorale est le mercredi", "La chorale n’est plus le mercredi"], ["Paul Roy is my landlord", "Paul Roy is not my landlord any more"]]) {
      const work = box();
      await tell(work, was);
      work.memory.review(day(2));
      assert.equal(active(work).length, 1, was);
      await tell(work, now);
      work.memory.review(day(3));
      assert.deepEqual([active(work), work.memory.list().length], [[], 1], now);
    }
  });

  it("leaves alone what the person asked for, or corrected", async () => {
    const work = box();
    await work.ask("Remember that the office closes at 5");
    await tell(work, "The library opens at 9");
    work.memory.review(day(2));
    work.memory.change(work.memory.list().find(({ text }) => /library/.test(text)).id, "The library opens at 10");
    await tell(work, "The office closes at 4", "The library opens at 8", "The office doesn’t close at 5 any more");
    work.memory.review(day(3));
    assert.deepEqual(active(work).sort(), ["The library opens at 10", "The office closes at 5"]);
    assert.ok(work.memory.list().every(({ byItself }) => !byItself));
  });

  it("never brings back what was deleted, in other words either, until it is asked for", async () => {
    const work = box();
    await tell(work, "My landlord is Paul Roy", "The office closes at 4");
    work.memory.review(day(2));
    work.memory.remove(work.memory.list().find(({ text }) => /Paul/.test(text)).id);
    await tell(work, "Paul Roy is our landlord", "My landlord is Paul Roy");
    assert.equal(work.memory.review(day(3)), null);
    const { lines, gone, reviews } = work.vault.read("app/memory");
    assert.ok(gone.flat().every((mark) => /^[0-9a-f]{12}$/.test(mark)), "the mark tells nothing");
    assert.doesNotMatch(JSON.stringify([lines.map(({ text }) => text), reviews.flatMap(({ before }) => before.map(({ text }) => text))]), /Paul|landlord/);
    // « Delete all » is an empty memory that begins now.
    await tell(work, "The library opens at 9");
    work.memory.clear();
    assert.equal(work.memory.review(day(4)), null);
    await tell(work, "The office closes at 4", "My landlord is Ana Côté");
    work.memory.review(day(5));
    assert.deepEqual(active(work), ["My landlord is Ana Côté"]);
    await work.ask("Remember that the office closes at 4");
    assert.ok(active(work).includes("The office closes at 4"));
  });

  it("is undone whole, and leaves what was done since", async () => {
    const work = box();
    await tell(work, "My landlord is Paul Roy");
    work.memory.review(day(2));
    await tell(work, "My landlord is Ana Côté", "The office closes at 4", "The library opens at 9");
    const { id } = work.memory.review(day(3));
    assert.equal(work.memory.lastReview().id, id);
    work.memory.change(work.memory.list().find(({ text }) => /library/.test(text)).id, "The library opens at 10");
    work.remembers();
    work.memory.undoReview(id);
    assert.deepEqual(active(work).sort(), ["My landlord is Paul Roy", "The library opens at 10"]);
    assert.throws(() => work.memory.undoReview(id), (error) => error.code === "not_found" && !!error.words.fr);
    await tell(work, "The office closes at 4");
    assert.equal(work.memory.review(day(4)), null, "undone, it does not come back");
  });

  it("keeps five lines a day at most, the others the day after, and has a room of its own", async () => {
    const work = box();
    await tell(work, ...["Ana", "Rosa", "Zoé", "Luc", "Omar", "Hugo", "Ines"].map((name) => `My cousin is ${name}`));
    assert.equal(work.memory.review(day(2)).added, 5);
    assert.equal(work.memory.review(day(3)).added, 2);
    const line = (i, more) => ({ id: `mem_${i}`, text: `Line ${i}`, createdAt: day(1).toISOString(), ...more });
    const full = box();
    full.vault.write("app/memory", { version: 1, lines: Array.from({ length: 300 }, (_, i) => line(i, { byItself: true })) });
    const memory = full.remembers();
    await tell(full, "My landlord is Paul Roy");
    assert.equal(memory.review(day(2)), null);
    assert.equal(memory.keep({ text: "The office closes at 4" }).where, "memory");
  });

  it("takes little time over ten thousand messages", async () => {
    const work = box();
    const session = work.sessions.create({ origin: "desktop" });
    for (let i = 0; i < 10_000; i += 1) work.sessions.putMessage({ id: `m_${i}`, sessionId: session.id, role: "user", text: `Message ${i} says that this and that is so. My cousin is Ana.`, createdAt: new Date(i).toISOString(), status: "done", steps: [], citations: [], attachments: [], typed: true });
    const since = performance.now();
    work.memory.review(day(2));
    assert.ok(performance.now() - since < 5000, `${Math.round(performance.now() - since)} ms`);
    assert.equal(work.memory.list().length, 1);
  });
});
