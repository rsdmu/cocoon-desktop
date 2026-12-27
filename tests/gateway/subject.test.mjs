import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { takesLess } from "./_clock.mjs";
import { mail, saying, setup } from "./_box.mjs";
import { load } from "./_dist.mjs";
import { profileFor } from "../../packages/harness/dist/index.js";

const { asksOnlySubject, subjectIn } = await load("gateway/engine/subject.js");

/** The subject, or null, that the request gives; what was asked of the model for the rest; what was said. */
async function ask(text, answer = "REPLACE b1: See you all on Friday.") {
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
    ]) assert.deepEqual(subjectIn(text, old, () => false), { subject: want, rest: [] }, text);
  });

  it("keeps words of its own that look like another order", async () => {
    for (const [text, want] of [
      ["Change the subject to Come and fix the fence", "Come and fix the fence"], ["Change the subject to Bring it and fix it", "Bring it and fix it"],
      ["Change the subject to Gate closed. Do not enter.", "Gate closed. Do not enter."], ["Change the subject to Bread, soup and tea", "Bread, soup and tea"],
      ["Change the subject to “Stop and add a line”", "Stop and add a line"], ["Change the subject to “Swan Lake” tickets", "“Swan Lake” tickets"],
      ["Change the subject to The “Nutcracker” show", "The “Nutcracker” show"],
      // Said to the person who gets the email, or of something that is no part of it.
      ["Change the subject to Snow tonight, move your bike before the end of the day", "Snow tonight, move your bike before the end of the day"],
      ["Change the subject to Moving day, change the message of your answering machine", "Moving day, change the message of your answering machine"],
      ["Change the subject to Come and make it a summer to remember", "Come and make it a summer to remember"], ["Change the subject to Wash up; change of water at the last line", "Wash up; change of water at the last line"],
      ["Change l’objet pour Tempête, rentre ton vélo et ajoute une couverture à la fin", "Tempête, rentre ton vélo et ajoute une couverture à la fin"],
      ["Change l’objet pour Congé, changez le message de votre boîte vocale", "Congé, changez le message de votre boîte vocale"],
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

  it("changes after a word that only starts like a refusal", () => {
    for (const lead of [
      "I need to", "We need you to", "You needed to", "For the next email,", "Next,", "Next time you", "Another thing:", "I noticed the typo,", "Note to self,", "Nothing else,", "As noted,", "Donate or not?", "It is not clear so", "Without delay",
    ]) assert.equal(subjectIn(`${lead} change the subject to Picnic plans`, "Visit", () => false)?.subject, "Picnic plans", lead);
    for (const lead of ["Pour notre visite,", "Notre équipe veut", "Nettoie le texte et", "Je note :", "Nous voulons", "C’est net :", "Nos amis veulent", "Il n’est pas clair donc", "Sans attendre"]) assert.equal(subjectIn(`${lead} change l’objet pour Pique-nique`, "Visite", () => false)?.subject, "Pique-nique", lead);
    for (const text of ["Never change the subject to Picnic plans", "Avoid changing the subject to Picnic plans", "Ne change pas l’objet pour Pique-nique", "Évite de changer l’objet pour Pique-nique", "N’change pas l’objet pour Pique-nique"]) assert.equal(subjectIn(text, "Visit", () => false), null, text);
  });

  it("is for the model to find when the request says how it should be, and not what it is", () => {
    for (const text of ["Change the subject to a question", "Set the subject to more polite words", "Change the subject to French", "Mets l’objet en français", "Change the subject to be more precise", "Change the subject to something for the parents"]) {
      assert.deepEqual([subjectIn(text, "Visit", () => false), asksOnlySubject(text)], [null, true], text);
    }
    for (const [text, want] of [["Change the subject to More hours at the rink", "More hours at the rink"], ["Change the subject to French lessons", "French lessons"], ["Set the subject to “more”", "more"], ["Mets l’objet en : Plus de places", "Plus de places"]]) {
      assert.equal(subjectIn(text, "Visit", () => false)?.subject, want, text);
    }
    for (const text of ["Add a subject and make the text shorter", "Add a line about the subject", "Shorten it without changing the subject"]) assert.equal(asksOnlySubject(text), false, text);
  });

  it("is left alone when the request says so", async () => {
    for (const text of [
      "Don’t change the subject to another one, make the text shorter", "Do not set the subject to Picnic plans", "Shorten the text without changing the subject to something new",
      "Ne modifie pas l’objet pour Pique-nique", "Raccourcis le texte sans remplacer l’objet par un autre", "Raccourcis le texte, mais ne change pas l’objet pour autant",
    ]) assert.equal((await ask(text)).subject, null, text);
    for (const [text, want] of [
      ["Don’t forget to change the subject to Picnic plans", "Picnic plans"], ["N’oublie pas de changer l’objet pour Pique-nique", "Pique-nique"],
      ["Ne touche pas au texte, change l’objet pour Pique-nique", "Pique-nique"], ["Don’t make it longer, change the subject to Picnic plans", "Picnic plans"],
    ]) assert.equal((await ask(text)).subject, want, text);
  });

  it("is asked politely, and nothing else is said to be missing", async () => {
    for (const [text, want] of [
      ["Pourrais-tu changer l’objet pour Pique-nique ?", "Pique-nique"], ["S’il vous plaît, changez l’objet pour Pique-nique", "Pique-nique"], ["Bonjour, modifie l’objet pour « Pique-nique »", "Pique-nique"],
      ["Would you change the subject to Picnic plans?", "Picnic plans"], ["Hello there, please change the subject to Picnic plans", "Picnic plans"], ["If you can, change the subject to Picnic plans", "Picnic plans"],
      ["Now let’s change the subject to Picnic plans", "Picnic plans"], ["Change the subject to “Picnic plans”. Thank you, have a good day!", "Picnic plans"],
      // The question is the subject's own.
      ["Could you change the subject to Who brings the salad?", "Who brings the salad?"],
    ]) {
      const got = await ask(text);
      assert.deepEqual([got.subject, got.calls], [want, 0], text);
      assert.doesNotMatch(got.said, /not done|pas fait/, text);
    }
  });

  it("may hold any letter, also the one that hides the quotes", () => {
    assert.equal(subjectIn("Change the subject to \uE000 Picnic plans", "", () => false).subject.trim().endsWith("Picnic plans"), true);
    assert.equal(subjectIn("Change the subject to \uE000 Oh, “Go” signs", "", () => false).subject, "\uE000 Oh, “Go” signs");
    assert.equal(subjectIn("\uE000 Change the subject to “Picnic plans” \uE000", "", () => false).subject.includes("Picnic plans"), true);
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
      ["Change the subject to Picnic plans and add a line about the salad", "Picnic plans", "add a line about the salad"], ["Could you make it warmer and change the subject to Picnic plans?", "Picnic plans", "make it warmer"],
      ["Change l’objet pour Pique-nique et enlève la dernière phrase", "Pique-nique", "enlève la dernière phrase"], ["Peux-tu changer l’objet pour Pique-nique et raccourcir le texte ?", "Pique-nique", "raccourcir le texte"],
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
    ]) await takesLess(1000, () => ask(text), JSON.stringify(text.slice(0, 40)));
  });
});
