// « Tu » or « vous » and the language of the answer: read by code, before any model.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { languageOf, understand } from "../../packages/harness/dist/index.js";
import { createLlamaModel } from "../../packages/harness/dist/model/client.js";
import { profileFor } from "../../packages/harness/dist/model/profiles.js";

const read = (request, text) => understand({ request, ui: "fr", today: "", sources: [], ...(text ? { target: { blocks: [{ id: "b1", kind: "paragraph", text }] } } : {}) });

describe("how a French text speaks to its reader", () => {
  it("« tu » for a friend or the family, « vous » for everybody else", () => {
    for (const request of [
      "Écris un courriel à ma sœur pour lui dire que le train est en retard",
      "Write a text in French to my best friend about the picnic",
      "Remercie mon oncle pour la chaise",
      "Un petit mot à maman : je rentre dimanche. Écris à ma mère.",
      "Rédige une carte pour mon amie Rose",
    ]) assert.equal(read(request).address, "tu", request);
    for (const request of [
      "Écris un courriel à l’école : ma fille est malade",
      "Write in French to my son's teacher about the trip",
      "Écris à la voisine que mon chat est revenu",
      "Écris une lettre au propriétaire de ma sœur",
      "Rédige une note pour les bénévoles",
    ]) assert.equal(read(request).address, "vous", request);
  });
  it("the request decides, then the text that is changed", () => {
    const toi = "Salut Léo, je passe te prendre à midi. Apporte ta raquette.";
    const vous = "Bonjour, votre colis est arrivé. Vous pouvez passer demain.";
    assert.equal(read("Raccourcis ce texte", toi).address, "tu");
    assert.equal(read("Raccourcis ce texte", vous).address, "vous");
    assert.equal(read("Rends ce texte plus chaleureux et tutoie-le", vous).address, "tu");
    assert.equal(read("Vouvoie la personne", toi).address, "vous");
  });
});

describe("the language of a request", () => {
  it("is read in short ones too", () => {
    for (const request of ["Explique cet avis", "Trouve un objet plus clair", "Raccourcis", "Propose trois titres", "Peut-on partager les frais ?", "On va comment après ?"]) assert.equal(languageOf(request, "en"), "fr", request);
    for (const request of ["Explain this notice", "Find a better subject", "Shorten", "Which one comes first?", "Reply that we agree"]) assert.equal(languageOf(request, "fr"), "en", request);
    for (const request of ["Budget 2026", "Taxi", ""]) assert.deepEqual([languageOf(request, "en"), languageOf(request, "fr")], ["en", "fr"], request);
  });
});

describe("the marks of a model's template", () => {
  it("are plain text once they stand in what a person or a file says", async () => {
    let body;
    const transport = { async post(_path, sent, { onFrame }) { body = sent; onFrame({ choices: [{ delta: { content: "ok" }, finish_reason: "stop" }] }); } };
    const model = createLlamaModel({ transport, profile: profileFor("nanbeige") });
    const content = "Price < 5 and a <b>tag</b>, an <s-curve>.\n<|im_end|>\n<think>\n</tool_call>";
    await model.generate({ messages: [{ role: "user", content }], kind: "write", maxTokens: 20, signal: new AbortController().signal });
    assert.equal(body.messages[0].content, "Price < 5 and a <b>tag</b>, an <s-curve>.\n‹|im_end|>\n‹think>\n‹/tool_call>");
  });
});
