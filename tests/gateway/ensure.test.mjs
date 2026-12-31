// « Make sure the hours are in it », with a text open: it is done in the text, and not answered.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { profileFor } from "../../packages/harness/dist/index.js";
import { p, saying, setup } from "./_box.mjs";
import { load } from "./_dist.mjs";

const { decideJob } = await load("gateway/engine/intent.js");
const lines = ["Hello everyone,", "The library is closed on Monday.", "Please bring your books back before then.", "Thank you,", "Ana Roy"];
const blocks = lines.map((text, i) => p(`b${i + 1}`, text));
const letter = { kind: "text", blocks };
const mail = { kind: "email", email: { to: [], cc: [], subject: "Library closed", blocks } };
const job = (text, content) => decideJob({ text, doc: content ? { content } : null, attachments: [] });

describe("something is to be so in the open text", () => {
  it("is an order to change it, in every way it is said", () => {
    for (const request of [
      "Make sure the hours are mentioned", "Be sure the phone number is in it", "Ensure the date is right at the top", "See to it that nobody feels blamed", "Can you make sure the address is there?",
      "It's for seniors. Make sure it is easy to read.", "Assure-toi que les heures y sont", "Assurez-vous que le numéro est mentionné", "Fais en sorte que ce soit facile à lire", "Veillez à mentionner le stationnement",
      "Peux-tu t'assurer que l'adresse est là ?", "C'est pour des aînés. Assure-toi que c'est clair.", "Make it shorter. Make sure to keep the date.",
    ]) for (const content of [letter, mail]) assert.equal(job(request, content), "edit_text", request);
  });
  it("a question stays one, and what is asked first is what is done", () => {
    for (const request of ["Are you sure that the date is right?", "Es-tu sûr que la date est bonne ?", "How do I make sure they reply?", "Comment s'assurer que les gens viennent ?", "Summarize it. Make sure to keep the dates."]) for (const content of [letter, mail]) assert.equal(job(request, content), "answer", request);
    assert.equal(job("Reply to Luc that I agree. Make sure it's short.", letter), "new_email");
    // With nothing open, as before.
    assert.equal(job("Assure-toi que les heures y sont", null), "answer");
  });
  for (const family of ["glimmer", "inkling"]) it(`is proposed in the text, and nothing is when it is there already, ${family}`, async () => {
    const ask = async (request, content, ...answers) => {
      const model = { ...saying(...answers), local: async () => ({ profile: { family } }) };
      const box = setup({ model });
      const doc = box.start(content);
      const said = await box.ask(request, { docId: doc.id });
      assert.equal(said.docId, doc.id, request);
      return { said, changes: said.changeSetId ? box.docs.changeSets(doc.id).at(-1).changes.map(({ op }) => op.block?.runs.map(({ text }) => text).join("") ?? op.op) : [] };
    };
    const added = "We open again on Tuesday at 9 a.m.";
    const more = [...lines.slice(0, 3), added, ...lines.slice(3)].join("\n\n");
    for (const request of ["Make sure it says that we open again on Tuesday at 9 a.m.", "Assure-toi que ça dit qu'on ouvre de nouveau mardi à 9 h", "Fais en sorte que ça dise qu'on ouvre de nouveau mardi à 9 h"]) assert.deepEqual((await ask(request, letter, more)).changes, [added], request);
    for (const request of ["Make sure Monday is mentioned", "Assure-toi que lundi est mentionné"]) {
      const { said, changes } = await ask(request, letter, lines.join("\n\n"));
      assert.deepEqual(changes, [], request);
      assert.match(said.text, /no change to propose|aucune modification/, request);
    }
  });
  it("an order that names the letter changes it too, in a text too long to be written again whole", async () => {
    const long = { kind: "text", blocks: [...lines.slice(0, 3), ...Array.from({ length: 14 }, (_, i) => `Point ${i + 1}: the library was closed twice this year for the new roof, and the readers were told of it by a notice on the door and by a letter sent to each of them.`), ...lines.slice(3)].map((text, i) => p(`b${i + 1}`, text)) };
    for (const request of ["Make sure the letter is polite", "Ensure the text says 7 p.m.", "Assure-toi que la lettre tient sur une page", "Fais en sorte que le courriel soit clair"]) {
      const generate = async ({ kind }) => ({ text: kind === "choose" ? "1" : "Please bring your books back in good time.", finish: "stop", usage: { prompt: 1, output: 1 } });
      const model = { ...saying("A whole new letter."), local: async () => ({ profile: profileFor("Inkling-2-Mini"), generate, countTokens: async (text) => Math.ceil(text.length / 4), estimateMs: () => 1 }) };
      const box = setup({ model });
      const doc = box.start(long);
      const said = await box.ask(request, { docId: doc.id });
      assert.ok(said.docId === doc.id && said.changeSetId, request);
    }
    assert.equal(job("Write an email to Ana and make sure the email says 7 p.m.", letter), "new_email");
  });
  it("a remark on the open text is an order too, and a question or a remark on something else is not", () => {
    for (const request of [
      "Too long, one page at most", "Much too long, half a page please", "Still too long.", "One page max, please", "It has to fit on one page", "The letter must fit on a single page", "Not warm enough", "No, still too formal",
      "Trop long, une page au plus", "Encore trop long", "Une demi-page maximum", "Il faut que ça tienne en une page", "Doit tenir sur une page", "Pas assez chaleureux",
      "Half a page, not more", "Une demi-page, pas davantage", "Not simple enough yet", "Still not brief enough yet", "It doesn’t fit on one page", "The letter still doesn't fit on a page", "Ça dépasse une page", "Ça ne tient pas sur une page", "C'est plus d'une page",
    ]) for (const content of [letter, mail]) assert.equal(job(request, content), "edit_text", request);
    for (const request of ["Is it too long?", "Too long?", "How long is too long for a letter?", "Trop long ?", "Do letters have to fit on one page?", "La réunion était trop longue, non ?", "Why doesn't it fit on one page?", "Ça dépasse une page ?"]) assert.equal(job(request, letter), "answer", request);
    assert.equal(job("One page at most", null), "answer");
    // Of another paper, and not of the open text.
    for (const request of ["The contract is more than one page", "Le bail dépasse une page", "My report must fit on one page", "My resume is longer than a page", "Mon CV fait plus d'une page", "The poster doesn't fit on a page", "Le rapport doit tenir sur une page"]) for (const content of [letter, mail]) assert.notEqual(job(request, content), "edit_text", request);
  });
});
