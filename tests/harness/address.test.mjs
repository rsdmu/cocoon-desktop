// « Tu » or « vous » and the language of the answer: read by code, before any model.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isElsewhere, languageOf, understand } from "../../packages/harness/dist/index.js";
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
      "Écris un mot à Hugo, mon frère, pour dimanche",
      "Write a card in French to Mia, my best friend",
    ]) assert.equal(read(request).address, "tu", request);
    for (const request of [
      "Écris un courriel à l’école : ma fille est malade",
      "Write in French to my son's teacher about the trip",
      "Écris à la voisine que mon chat est revenu",
      "Écris une lettre au propriétaire de ma sœur",
      "Rédige une note pour les bénévoles",
      "Write in French to my cousin Hugo's boss",
      "Écris à Hugo, mon frère a perdu ses clés",
    ]) assert.equal(read(request).address, "vous", request);
  });
  it("the request decides, then the text that is changed", () => {
    const toi = "Salut Léo, je passe te prendre à midi. Apporte ta raquette.";
    const vous = "Bonjour, votre colis est arrivé. Vous pouvez passer demain.";
    assert.equal(read("Raccourcis ce texte", toi).address, "tu");
    assert.equal(read("Raccourcis ce texte", vous).address, "vous");
    assert.equal(read("Rends ce texte plus chaleureux et tutoie-le", vous).address, "tu");
    assert.equal(read("Vouvoie la personne", toi).address, "vous");
    assert.equal(read("Écris un courriel à mon oncle, au vous").address, "vous");
    assert.equal(read("Écris un courriel au concierge, au « tu »").address, "tu");
  });
});

describe("the language of a request", () => {
  it("is read in short ones too", () => {
    for (const request of ["Explique cet avis", "Trouve un objet plus clair", "Raccourcis", "Propose trois titres", "Peut-on partager les frais ?", "On va comment après ?"]) assert.equal(languageOf(request, "en"), "fr", request);
    for (const request of ["Explain this notice", "Find a better subject", "Shorten", "Which one comes first?", "Reply that we agree"]) assert.equal(languageOf(request, "fr"), "en", request);
    for (const request of ["Budget 2026", "Taxi", ""]) assert.deepEqual([languageOf(request, "en"), languageOf(request, "fr")], ["en", "fr"], request);
  });
});

describe("a text in neither French nor English", () => {
  it("is told by its small words, weighed against ours", () => {
    for (const text of [
      "Hola Marta, la cena del sábado es en la casa de Inés. Trae una silla.",
      "A reunião da sexta foi mudada para a sala grande. Não se esqueça das fotos.",
      "La riunione di venerdì è nella sala grande. Porta anche le foto della gita.",
      "Das Treffen am Freitag ist in der großen Halle. Bitte bringen Sie die Fotos mit.",
      "Reyinyon vandredi a ap fèt nan gwo sal la. Tanpri pote foto yo.",
      "Zebranie w piątek jest w dużej sali. Proszę przynieść zdjęcia, bo nie ma ich na stronie.",
      "Cuộc họp thứ sáu ở phòng lớn. Xin mang theo ảnh của buổi đi chơi.",
      "Збори у п’ятницю будуть у великій залі.",
      "الاجتماع يوم الجمعة في القاعة الكبيرة",
    ]) assert.equal(isElsewhere(text), true, text);
  });
  it("ordinary notices, minutes, lists and offers are ours", () => {
    for (const text of [
      "Fermeture de la piscine du 3 au 9 juin. Reprise des cours de natation le 10 juin.",
      "Présences : Omar, Lise, Kim. Adoption du budget. Prochaine rencontre à la salle 2.",
      "Poste de caissier, 20 heures par semaine, 18 $ de l’heure. Horaire de fin de semaine.",
      "Tente, lampe, corde, allumettes, gourde, trousse de premiers soins",
      "Toiture en bon état. Fissure au mur du garage. Porte de la remise à remplacer.",
      "Vente de plantes le 23 mai au centre de la rue Morin, de 9 h à 13 h.",
      "Menu de la semaine : lasagne, tacos, soupe de poisson, riz, salade",
      "Pool closed June 3 to 9. Lessons start again June 10.",
      "Present: Omar, Lise, Kim. Budget approved. Next meeting in room 2.",
      "Tent, lamp, rope, matches, water bottle, first aid kit",
      "Cashier, 20 hours a week, $18 an hour. Weekends.",
    ]) assert.equal(isElsewhere(text), false, text);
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
