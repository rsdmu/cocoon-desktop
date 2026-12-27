// The language, « tu » or « vous », what is left of the conversation, and which questions stand alone.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { letter, mail, p, saying, setup } from "./_box.mjs";
import { load } from "./_dist.mjs";

const { standsAlone } = await load("gateway/engine/filesBefore.js");
const large = (...answers) => ({ ...saying(...answers), local: async () => ({ profile: { family: "qwen4" } }) });
const text = (...lines) => ({ kind: "text", blocks: lines.map((line, i) => p(`b${i + 1}`, line)) });

/** The system prompt and the last message of the first request to the model. */
async function sent(request, { content, model = large("Fine."), ...more } = {}) {
  const box = setup({ model, texts: { "/ok/avis.txt": "La cour est fermée lundi.", "/ok/notes.txt": "The yard is closed on Monday." }, ...more });
  if (content) box.start(content);
  await box.ask(request, more.with);
  const { system, messages } = model.calls[0];
  return { system, messages, last: messages.at(-1).content };
}

describe("the voice of what is written", () => {
  it("a text that is changed keeps its language, whatever the language of the order", async () => {
    const french = text("Bonjour Karim,", "Le cours commence à 9 h. Apportez votre cahier.");
    assert.match((await sent("Make it warmer", { content: french })).system, /Écrivez en français du Québec, au « vous »/);
    assert.match((await sent("Raccourcis ce texte", { content: letter })).system, /Write in English\./);
    assert.match((await sent("Traduis ce texte en anglais", { content: french })).system, /Write in English\.[^]*Translate the whole document/);
    const spanish = text("Hola Luis, la clase empieza a las nueve.", "Trae el libro que te di, por favor. Nos vemos en la entrada.");
    assert.match((await sent("Make it shorter", { content: spanish })).system, /Write in the language of the text\./);
  });
  it("an order for a third language is given in the language of the person", async () => {
    const { system, last } = await sent("Translate this into Spanish", { content: letter });
    assert.match(system, /You are Cocoon[^]*Write in Spanish\.[^]*Translate the whole document/);
    assert.match(last, /Request: Translate this/);
  });
  it("a friend is « tu », an office is « vous »", async () => {
    assert.match((await sent("Écris un courriel à mon ami Paul pour le match")).system, /au « tu »/);
    assert.match((await sent("Écris un courriel à la mairie pour le match")).system, /au « vous »/);
    assert.match((await sent("Write an email in French to my sister about the match")).system, /français du Québec, au « tu »/);
  });
  it("an email in another language is translated whole, with its subject", async () => {
    const { system, last } = await sent("Translate this email into French", { content: mail() });
    assert.match(system, /Traduisez tout le courriel\. Première ligne : Objet :/);
    assert.match(last, /Objet : Visit/);
  });
  it("« find a better subject » changes the open email, and « find the date » reads it", async () => {
    for (const request of ["Find a better subject", "Trouve un objet plus clair", "Give it a shorter subject line"]) assert.match((await sent(request, { content: mail(), model: large("Subject: Your visit\n\nSee you on Friday.") })).system, /whole email again|tout le courriel/, request);
    for (const request of ["Find the date of the visit", "Trouve le nom du sujet"]) assert.match((await sent(request, { content: mail() })).system, /few short sentences|quelques phrases courtes/, request);
  });
});

describe("what is left of the conversation", () => {
  const long = Array.from({ length: 40 }, (_, i) => `Point ${i + 1} is about the garden beds.`).join(" ");
  it("the last answer is there whole when the request goes on with it, and short when it does not", async () => {
    for (const [request, whole] of [["Make it warmer", true], ["Write a poem on the moon landing", false]]) {
      const model = large(long);
      const box = setup({ model });
      await box.ask("Give me ideas for the garden beds");
      await box.ask(request);
      const told = model.calls.at(-1).messages.find((one) => one.role === "assistant").content;
      assert.equal(told.includes("Point 40"), whole, request);
      assert.ok(whole || told.length <= 500);
    }
  });
});

describe("a question of its own", () => {
  const known = "The yard is closed on Monday.\nThe rent is 400 $.";
  it("what anybody could ask needs no file", () => {
    for (const request of ["How do I boil an egg?", "ok, how long does it take to bake a potato?", "What is the capital of Peru?", "15% of 80", "Comment enlever une tache de café ?", "Qui a peint la Joconde ?", "Tell me a joke", "Raconte-moi une blague"]) assert.equal(standsAlone(request, known), true, request);
  });
  it("in doubt, the file stays", () => {
    for (const request of ["How do I pay the rent?", "How do I join?", "What is a yard?", "How do I cancel a booking?", "What is the rent?", "Comment renouveler un permis ?", "How long does it take?", "Who wrote this?", "What does it mean?", "Comment on fait ?", "Make it shorter"]) assert.equal(standsAlone(request, known), false, request);
  });
  it("is asked with nothing open, no file and nothing said before", async () => {
    const model = large("On Monday.", "Nine minutes.");
    const box = setup({ model, texts: { "/ok/notes.txt": known } });
    await box.ask("When is the yard closed?", { attachments: [{ kind: "file", path: "/ok/notes.txt", name: "notes.txt" }] });
    await box.ask("How do I boil an egg?");
    assert.deepEqual(model.calls.at(-1).messages.map((one) => one.content), ["Request: How do I boil an egg?"]);
    assert.match(model.calls.at(-1).system, /This message needs no file/);
  });
});
