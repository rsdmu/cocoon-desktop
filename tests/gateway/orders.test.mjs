// What a sentence is, with a document open: what the program does itself and what a person tells of their day change nothing.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { letter, saying, setup } from "./_box.mjs";
import { load } from "./_dist.mjs";

const { isAbout, isThanks, saidOf } = await load("gateway/engine/orders.js");
const all = (kind, texts) => assert.deepEqual(texts.map((text) => [text, saidOf(text)]), texts.map((text) => [text, kind]));

describe("a sentence with a document open", () => {
  it("what the program does itself is a command, whatever stands around it", () => {
    all("command", ["Undo the thing you just did", "redo it please", "Zoom out a little", "défile jusqu'en bas", "go back to the earlier version", "Remets la version originale", "put it back the way it was",
      "Print it before the bus comes", "Imprime-le pour ma tante", "save the file on my key", "Partage la présentation avec l'équipe", "share this with Omar", "arrête ça, on mange", "hold on, the phone",
      "open full screen", "plein écran s'il te plaît", "begin my presentation now", "lance le diaporama", "go to the last page", "va à la diapo 6"]);
  });
  it("the same verbs with a part of the text are an order", () => {
    all("order", ["undo that and use a warmer tone", "stop calling her madam", "Save the garden story for the end", "cancel the Thursday visit", "share the cost between the four families", "go back to a softer tone", "Reviens à un ton plus léger",
      "restore some hope in the last lines", "start the presentation with the budget", "arrête de répéter son nom", "print the names in capitals", "Save this sentence, drop the rest", "jump to the end of the story much sooner than you do", "scroll down and thin out the last part", "va à la diapo 6 et allège-la"]);
    assert.equal(saidOf("go to the last page and tell me who signs"), "question");
  });
  it("an order whose result is words is told, not written", () => {
    all("tell", ["quiz me on this", "Éclaire-moi sur la deuxième clause", "help me picture forty chairs in there", "figure out who still owes us", "play the landlord, I'll answer", "argue for the other side", "rate this out of five", "Choose the safest route and explain why"]);
    all("question", ["j'aimerais savoir qui vient", "I'd just like to know who pays"]);
    all("order", ["leave me out of it", "help the reader find the date", "work out the kinks in the last part", "play down the delay", "apologize and say why we are late", "Rate per hour goes in the first column"]);
  });
  it("a person who talks of their day gives no order", () => {
    all("fact", ["can't wait for the weekend", "couldnt sleep at all", "painted all day and it rained", "slept four hours", "just got home", "went to see my brother"]);
    all("order", ["need all of it in bold", "embed my logo at the top", "feed the numbers to the table", "shed two of the examples"]);
    assert.equal(saidOf("didn't we say forty chairs?"), "question");
    assert.equal(isAbout("couldnt sleep at all", "The hall is closed on Fridays."), false);
  });
});

it("thanks alone get a word back at once; a request with a thank you in it is still a request", async () => {
  const yes = ["Thanks!", "ok great, thank you so much 🙏", "Perfect. Many thanks, Cocoon!", "Thank you for your help, that's all.", "merci", "Super, merci beaucoup !", "C’est parfait, merci pour tout.", "Je vous remercie.", "Thanks in advance", "Merci à toi !"];
  const no = ["No thanks", "non merci", "thank Luc for me", "Thanks, now make it shorter", "merci de corriger les fautes", "Thank you card for my nurse", "Merci à toute l’équipe pour hier", "great", "How do I say thank you?", "yes, thank you", "oui merci", "Thanks 改成法语", "merci, на русском"];
  assert.deepEqual([yes.filter((text) => !isThanks(text)), no.filter(isThanks)], [[], []]);

  const box = setup({ model: saying("A card for her.") });
  assert.equal((await box.ask("Merci !")).text, "Avec plaisir.");
  box.start(letter);
  const answer = await box.ask("Thank you!");
  assert.deepEqual([answer.text, answer.status, box.model.calls.length], ["You’re welcome.", "done", 0]);
  // With a shortcut or a file, the same words are a thing to write or to read.
  await box.ask("Thank you!", { shortcut: "email" });
  await box.ask("Merci", { attachments: [{ kind: "file", path: "/ok/card.txt", name: "card.txt" }] });
  assert.equal(box.model.calls.length, 2);
});

it("thanks after a question of Cocoon are an answer to it: the model reads them", async () => {
  for (const [asked, said] of [["Here is the note. Shall I add the date?", "Good, thanks"], ["C’est fait.\n\nVoulez-vous aussi une version anglaise ? Elle serait courte.", "Bien, merci"], ["Here it is. **Do you want a copy?**", "ok thanks"]]) {
    const { ask, model } = setup({ model: saying(asked, "Done.") });
    await ask("What does the note say about the hall?");
    assert.deepEqual([(await ask(said)).text, model.calls.length], ["Done.", 2], said);
  }
  // A question further up was not the last word.
  const { ask, model } = setup({ model: saying("Which hall do you mean?", "The blue one? Yes.\n\nIt opens at nine.") });
  await ask("When does it open?");
  await ask("The blue one");
  assert.deepEqual([(await ask("ok thanks")).text, model.calls.length], ["You’re welcome.", 2]);
});
