// « Make sure the hours are in it », with a text open: it is done in the text, and not answered.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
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
});
