// What a sentence is, with a document open: what the program does itself and what a person tells of their day change nothing.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { load } from "./_dist.mjs";

const { isAbout, saidOf } = await load("gateway/engine/orders.js");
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
