import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mail, saying, setup } from "./_box.mjs";
import { load } from "./_dist.mjs";
import { profileFor } from "../../packages/harness/dist/index.js";

const { subjectIn } = await load("gateway/engine/subject.js");

/** The subject, or null, that the request gives; what was asked of the model for the rest; what was said. */
async function ask(text, answer = "REPLACE b1: See you.") {
  const model = saying(answer);
  const box = setup({ model });
  const doc = box.start(mail());
  const said = await box.ask(text, { docId: doc.id });
  const sets = box.docs.changeSets(doc.id);
  const ops = sets.flatMap((set) => set.changes.map((c) => c.op));
  return {
    subject: ops.find((op) => op.op === "set_email" && op.subject !== undefined)?.subject ?? null,
    cc: ops.find((op) => op.op === "set_email" && op.cc)?.cc,
    body: ops.some((op) => op.op !== "set_email"),
    calls: model.calls.length,
    asked: model.calls.at(-1)?.messages.at(-1).content ?? "",
    summary: sets[0]?.summary,
    said: said.text,
  };
}

describe("the subject of an email, as the request gives it", () => {
  it("is the new one, when the old one is said too", async () => {
    for (const [text, want] of [
      ["Change the subject from “Lunch to go” to “Picnic plans”", "Picnic plans"],
      ["Change l’objet de « Repas pour emporter » à « Pique-nique »", "Pique-nique"],
      ["Remplace l’objet « Repas pour emporter » par « Pique-nique »", "Pique-nique"],
      ["Replace the subject “Lunch to go” with “Picnic plans”", "Picnic plans"],
      // « Visit » is the subject of the open email.
      ["Change the subject from Visit to Picnic plans", "Picnic plans"], ["Change l’objet de Visit à Pique-nique", "Pique-nique"],
      ["Change the subject to Visit to the farm", "Visit to the farm"],
    ]) {
      const got = await ask(text);
      assert.deepEqual([got.subject, got.calls], [want, 0], text);
    }
  });

  it("is the new one without quotes too, when the old one holds « to » or « pour »", () => {
    for (const [text, old, want] of [
      ["Change the subject from Lunch to go to Picnic plans", "Lunch to go", "Picnic plans"], ["Change l’objet de Repas pour emporter à Pique-nique", "Repas pour emporter", "Pique-nique"],
      ["Remplace l’objet Repas pour emporter par Pique-nique", "Repas pour emporter", "Pique-nique"], ["Change the subject to Lunch to go to the park", "Lunch to go", "Lunch to go to the park"],
    ]) assert.deepEqual(subjectIn(text, old), { subject: want, rest: [] }, text);
  });

  it("keeps words of its own that look like another order", async () => {
    for (const [text, want] of [
      ["Change the subject to Come and fix the fence", "Come and fix the fence"], ["Change the subject to Bring it and fix it", "Bring it and fix it"],
      ["Change the subject to Gate closed. Do not enter.", "Gate closed. Do not enter."], ["Change the subject to Bread, soup and tea", "Bread, soup and tea"],
      ["Change the subject to “Stop and add a line”", "Stop and add a line"], ["Change the subject to “Swan Lake” tickets", "“Swan Lake” tickets"],
      ["Change the subject to The “Nutcracker” show", "The “Nutcracker” show"],
      ["Change l’objet pour Venez et ajoutez votre nom", "Venez et ajoutez votre nom"], ["Change l’objet pour Corrigé et remis", "Corrigé et remis"],
    ]) {
      const got = await ask(text);
      assert.deepEqual([got.subject, got.calls], [want, 0], text);
    }
  });

  it("is not made of a sentence that only speaks of a subject", async () => {
    for (const text of [
      "Add a paragraph about the subject to study", "Add a sentence on the subject of the week: the garden", "Ajoute une phrase sur l’objet à retrouver pour mardi",
      "Change the paragraph about the subject to a list", "Add a sentence about the subject: the garden",
      "Change the subject and add a line to the end", "Shorten this:\nSubject: Garden hours\nHello all, the garden opens at nine.",
    ]) {
      const got = await ask(text);
      assert.deepEqual([got.subject, got.calls], [null, 1], text);
    }
  });

  it("is found with other verbs, and with none", async () => {
    for (const [text, want] of [
      ["Rewrite the subject to: Picnic plans", "Picnic plans"], ["Please update the subject line of the email to Picnic plans", "Picnic plans"], ["Make the subject: Picnic plans", "Picnic plans"],
      ["I’d like the subject changed to “Picnic plans”", "Picnic plans"], ["Edit the subject so that it reads: Picnic plans", "Picnic plans"],
      ["Mets l’objet à jour : Pique-nique", "Pique-nique"], ["Peux-tu modifier l’objet du courriel pour Pique-nique", "Pique-nique"],
    ]) assert.equal((await ask(text)).subject, want, text);
  });

  it("goes with the rest of the request, which is done too", async () => {
    for (const [text, want, rest] of [
      ["Make it warmer.\nChange the subject to Picnic plans", "Picnic plans", "Make it warmer."],
      ["Make it warmer and change the subject to Picnic plans", "Picnic plans", "Make it warmer"],
      ["Change the subject to Picnic plans and make it warmer", "Picnic plans", "make it warmer"],
      ["Change the subject to “Picnic plans”. Then shorten the first paragraph.", "Picnic plans", "shorten the first paragraph."],
      ["Shorten the text and change the subject to:\n\nPicnic plans\n", "Picnic plans", "Shorten the text"],
      ["Raccourcis-le et change l’objet pour Pique-nique", "Pique-nique", "Raccourcis-le"],
      ["Change l’objet pour Pique-nique, puis rends-le plus chaleureux", "Pique-nique", "rends-le plus chaleureux"],
    ]) {
      const got = await ask(text);
      assert.deepEqual([got.subject, got.body, got.calls], [want, true, 1], text);
      assert.ok(got.asked.includes(rest) && !/subject|objet/i.test(got.asked), `${text}: ${got.asked}`);
      assert.equal(got.summary, text.replace(/\s+/g, " ").trim(), "the proposal says all that was asked");
    }
  });

  it("goes with the people to add, without a model", async () => {
    for (const text of ["Change the subject to Picnic plans and add paul@example.org in cc", "Change l’objet pour « Picnic plans » et ajoute paul@example.org en cc"]) {
      const got = await ask(text);
      assert.deepEqual([got.subject, got.cc, got.calls], ["Picnic plans", ["paul@example.org"], 0], text);
    }
  });

  it("says so when nothing came of the rest", async () => {
    const got = await ask("Make it warmer. Change the subject to Picnic plans", "");
    assert.deepEqual([got.subject, got.body], ["Picnic plans", false]);
    assert.match(got.said, /Only the subject changes/);
    const alone = await ask("Hello,\nPlease change the subject to Picnic plans\nThank you");
    assert.deepEqual([alone.subject, alone.calls], ["Picnic plans", 0]);
    assert.doesNotMatch(alone.said, /Only the subject/);
  });

  it("says so when the rest is a question, and leaves plain facts alone", async () => {
    const question = await ask("Change the subject to “Picnic plans”. Is the text too long?");
    assert.deepEqual([question.subject, question.calls], ["Picnic plans", 0]);
    assert.match(question.said, /The rest of your request is not done/);
    const french = await ask("Change l’objet pour « Pique-nique ». Est-ce que le texte est trop long ?");
    assert.match(french.said, /Le reste de votre demande n’est pas fait/);
    assert.doesNotMatch((await ask("We moved the picnic. Change the subject to Picnic plans")).said, /not done/);
  });

  it("is proposed too when the rest is answered in words", async () => {
    const local = { profile: profileFor("nanbeige"), generate: async () => ({ text: "They meet on Friday.", finish: "stop", usage: { prompt: 1, output: 1 } }) };
    const box = setup({ model: { ...saying("No."), local: async () => local } });
    const doc = box.start(mail());
    const said = await box.ask("Change the subject to “Picnic plans” and condense it into a summary", { docId: doc.id });
    assert.deepEqual(box.docs.changeSets(doc.id)[0]?.changes.map((c) => c.op), [{ op: "set_email", subject: "Picnic plans" }]);
    assert.match(said.text, /Friday/);
    assert.doesNotMatch(said.text, /not done/);
  });

  it("may be set or renamed", async () => {
    for (const text of ["Set the subject to Picnic plans", "Rename the subject to Picnic plans", "Renomme l’objet en Picnic plans"]) {
      assert.equal((await ask(text)).subject, "Picnic plans", text);
    }
  });

  it("is found at once in a text as long as allowed", async () => {
    const fill = (start, run, end = "") => start + run.repeat(Math.floor((20_000 - start.length - end.length) / run.length)) + end;
    for (const text of [
      fill("", "change the subject ", "to Tea"), fill("", "change the subject\n"), fill("", "subject: “” "), fill("Change the subject to ", "“"), fill("Change the subject to ", "« » "),
      fill("Change the subject to ", "and "), fill("Change the subject to ", "a, make it "), fill("", ". ", "change the subject to Tea"), fill("", "and ", "change the subject to Tea"), fill("", "l’objet à ", "Tea"),
    ]) {
      const from = performance.now();
      await ask(text);
      const took = performance.now() - from;
      assert.ok(took < 1000, `${Math.round(took)} ms for ${JSON.stringify(text.slice(0, 40))}`);
    }
  });
});
