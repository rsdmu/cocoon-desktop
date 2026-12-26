import assert from "node:assert/strict";
import { it } from "node:test";
import { profileFor } from "../../packages/harness/dist/index.js";
import { letter, saying, setup } from "./_box.mjs";

const EN = "There is nothing between your quotation marks. Paste the text there, or attach a file.";
const FR = "Il n’y a rien entre vos guillemets. Collez-y le texte, ou joignez un fichier.";

it("asks for the text when nothing stands between the quotes, also after another answer", async () => {
  const model = saying("Fine.");
  const box = setup({ model });
  await box.ask("What is a leap year?");
  const calls = model.calls.length;
  for (const [text, want] of [
    ["Translate “ ” into French", EN], ["Please translate “” into French", EN], ["Correct this: \"  \"", EN], ["Shorten « … »", EN],
    ["Traduis «\u00a0\u00a0» en anglais", FR], ["Corrige les fautes : «  »", FR], ["Peux-tu résumer “...” en trois lignes ?", FR],
    ["Sum up “”", EN], ["Translate to French “”", EN], ["Translate '' into plain English, please", EN], ["Proofread “ \"", EN], ["Rewrite the following text: “”", EN], ["Shorten this paragraph “ ” to two lines.", EN],
    ["Traduis en anglais « »", FR], ["Traduis-moi ce texte « » en anglais svp", FR], ["Reformule la phrase suivante « … »", FR],
  ]) assert.equal((await box.ask(text)).text, want, text);
  assert.equal(model.calls.length, calls, "no model is asked");
});

it("leaves the requests that have a text, or that speak of the quotes", async () => {
  for (const text of [
    "Rewrite the last answer without any “”", "Simplify it and take out the “…”", "Correct the « » in the second line", "Fix “” in it", "Translate it to French with « »", "Rewrite to say “”", "Shorten your answer: “”", "Rephrase the “” part",
    "Reformule ta réponse sans « »", "Corrige-la et mets des « » partout", "Traduis-le avec des « » au lieu des “”", "Résume ta réponse : « »", "Corrige les « » du titre",
    "Translate “no” into French", "Translate “…and then?” into French", "Correct this “”: I recieve your parcel", "Rewrite it with “”", "What does “” mean in a formula?",
    "Traduis « Bonjour… » en anglais", "Fix “” in this line that I paste here, the hall are closed on Fridays",
  ]) {
    const model = saying("Fine.");
    await setup({ model }).ask(text);
    assert.equal(model.calls.length, 1, text);
  }
});

it("works on the open document or on the file as before", async () => {
  const model = saying("REPLACE b1: Bonjour.");
  const box = setup({ model, texts: { "/ok/a.txt": "The hall is closed." } });
  await box.ask("Translate “” into French", { attachments: [{ kind: "file", path: "/ok/a.txt", name: "a.txt" }] });
  box.start(letter);
  await box.ask("Translate “” into French");
  assert.ok(model.calls.length >= 2);
});

it("says that a text is missing in the language of the request, not in the one it is translated to", async () => {
  const local = { profile: profileFor("nanbeige"), generate: async () => assert.fail("nothing to write") };
  const box = () => setup({ model: { ...saying("No."), local: async () => local } });
  assert.match((await box().ask("Translate it into French")).text, /^There is no text to work on/);
  assert.match((await box().ask("Traduis-le en anglais")).text, /^Il n’y a aucun texte/);
});
