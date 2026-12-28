// A work wanted in a language that is neither English nor French.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { letter, saying, setup } from "./_box.mjs";

/** The language line of a request: the second of what the model is told. */
const told = (call) => call.system.split("\n")[1];
const cocoon = (family, ...answers) => ({ ...saying(...answers), local: async () => ({ profile: { family }, generate: async () => { throw new Error("not the harness"); } }) });
const large = (...answers) => ({ ...saying(...answers), local: async () => ({ profile: { family: "glimmer" } }) });
const WARNED = /someone who knows Spanish/;

describe("another language", () => {
  it("is named to the model, alone when the whole text is in it", async () => {
    const model = saying("Subject: Viernes\n\nHola Luc, nos vemos el viernes.");
    const { ask } = setup({ model });
    for (const text of ["Write an email to Luc in Spanish: see you on Friday", "Écris un courriel à Luc en espagnol pour vendredi", "Write an email to Luc in French and Spanish about Friday", "Write an email to Luc: see you on Friday", "How do I say good luck in Spanish?"]) await ask(text);
    assert.deepEqual(model.calls.map(told), [
      "Write in Spanish.",
      "Écrivez en espagnol.",
      "Écrivez dans la langue demandée.",
      "Write in the language of the text.",
      "Write in English. Only the text that is asked for in Spanish is in Spanish.",
    ]);
  });
  it("« now in Spanish » is said in full, when it is about the answer above", async () => {
    const model = saying("The pool is closed.", "La piscina está cerrada.");
    const { ask, start } = setup({ model });
    const last = () => model.calls.at(-1).messages.at(-1).content;
    await ask("Now in Spanish");
    assert.match(last(), /Now in Spanish/, "nothing was said before");
    await ask("Is the pool closed?");
    for (const text of ["Now in Spanish", "Can you give me the same thing in Spanish, please?", "Et maintenant en espagnol"]) {
      await ask(text);
      assert.match(last(), /Translate your last answer into Spanish|Traduisez votre dernière réponse en espagnol/, text);
    }
    for (const text of ["How do I say good luck in Spanish?", "The menu in Spanish"]) {
      await ask(text);
      assert.ok(last().includes(text), text);
    }
    await ask("Now in Spanish", { docId: start(letter).id });
    assert.match(last(), /Now in Spanish/, "a document is open");
  });
  it("a model that writes it poorly says so, and only when it wrote", async () => {
    const asked = "Write an email to Luc in Spanish: see you on Friday";
    const email = "Asunto: Viernes\n\nHola Luc, nos vemos el viernes.";
    const box = setup({ model: cocoon("inkling", email) });
    const { text, docId } = await box.ask(asked);
    assert.match(text, WARNED);
    assert.equal(box.docs.get(docId).content.email.subject, "Viernes");
    assert.doesNotMatch((await setup({ model: large(email) }).ask(asked)).text, WARNED);
    assert.match((await setup({ model: large(email) }).ask("Write an email to Luc in Welsh: see you on Friday")).text, /someone who knows Welsh/);
    assert.doesNotMatch((await setup({ model: cocoon("inkling", "") }).ask(asked)).text, WARNED);
    assert.doesNotMatch((await setup({ model: cocoon("inkling", "Fine.") }).ask("What does paella mean?")).text, WARNED);
    const open = setup({ model: cocoon("unknown", "Nada.") });
    assert.doesNotMatch((await open.ask("Translate the second paragraph into Spanish", { docId: open.start(letter).id })).text, WARNED, "no change was proposed");
  });
});
