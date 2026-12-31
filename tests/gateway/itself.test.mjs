// What a request says word for word goes in the letter by code: a model may change it, or speak of it.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { p, saying, setup } from "./_box.mjs";
import { load } from "./_dist.mjs";

const { aboveLastWords, aboveTheClosing, ofItself } = await load("gateway/engine/itself.js");
const B = (...texts) => texts.map((text, i) => p(`b${i + 1}`, text));
const wordsOf = (block) => block.runs.map((run) => run.text).join("");
const seen = (blocks, request) => ofItself(blocks, request)?.map(({ op }) => [op.blockId ?? `after ${op.afterId}`, wordsOf(op.block)]) ?? null;

const letter = B("Dear members,", "The big hall costs $80 a night and the small one costs $35. Children pay half.", "The pool opens on June 2 and closes on September 6. It is open from 9 a.m. to 6 p.m.", "We have 14 lockers.", "Regards,", "Ana Roy", "Secretary");
const lettre = B("Bonjour,", "La grande salle coûte 80 $ par soir et la petite, 35 $.", "Il reste 14 casiers. Le départ est à 8 h 15, le retour à 17 h.", "Cordialement,", "Ana Roy");

describe("words that the request holds", () => {
  it("« add that »: they stand above the last words, as they were said", () => {
    for (const [request, line] of [
      ["Add that the sauna is closed on Mondays", "The sauna is closed on Mondays."],
      ["please also mention that we have free parking behind the hall", "We have free parking behind the hall."],
      ["Add a line saying that lunch is included!", "Lunch is included!"],
      ["Say that I’ll call on Tuesday, not on Monday.", "I’ll call on Tuesday, not on Monday."],
      ["Mention that Ana and Leo bring the tent", "Ana and Leo bring the tent."],
    ]) assert.deepEqual(seen(letter, request), [["after b4", line]], request);
    for (const [request, line] of [
      ["Ajoute que le stationnement est gratuit", "Le stationnement est gratuit."],
      ["Précise qu’il y a deux toilettes", "Il y a deux toilettes."],
      ["Ajoutez aussi une phrase pour dire que la salle est chauffée", "La salle est chauffée."],
    ]) assert.deepEqual(seen(lettre, request), [["after b3", line]], request);
  });
  it("« Bye », « Amitiés » and a name alone are the end of a letter too", () => {
    const body = ["The barbecue is on Sunday.", "Come any time after noon."];
    const added = (texts, request = "Add that the pool is open") => seen(B(...texts), request)[0][0];
    const above = (end, start = "Hi Remy,") => assert.equal(added([start, ...body, ...end]), "after b3", end.join(" / "));
    for (const end of [["Bye,", "Alex"], ["Bye!", "Alex"], ["See you Sunday!", "Alex"], ["Take care,", "Alex", "514 555-0100"], ["Cheers"], ["All the best,", "Ana Roy", "Treasurer"], ["Love,\nMom"], ["Alex"], ["— Ana & Ben"], ["Ana Roy"], ["Thanks again!", "Alex"]]) above(end);
    for (const end of [["À bientôt,", "Alex"], ["Amitiés,", "Zoé"], ["Bises", "Mamie"], ["Bonne fin de semaine !", "Zoé et Hugo"], ["À dimanche !"], ["Zoé Roy"]]) above(end, "Salut Rémi,");
    above(["Alex"], "Hi Remy!");
    // One paragraph for all of it.
    assert.deepEqual(seen(B("Hi Remy,\nThe barbecue is on Sunday.\nBye,\nAlex"), "Add that the pool is open"), [["b1", "Hi Remy,\nThe barbecue is on Sunday.\nThe pool is open.\nBye,\nAlex"]]);
  });
  it("a short line that leads to the name belongs to it, whatever its words", () => {
    const body = ["The barbecue is on Sunday.", "Come any time after noon."];
    const at = (texts) => aboveTheClosing(B(...texts), "add a line on the oven");
    for (const end of [["With all my thanks to you,", "Paul"], ["Your friend from the choir,", "Ana Roy"], ["Hope to see you there!", "Alex"], ["Many hugs to all of you,", "your old neighbour,", "Zoé"], ["Alex", "P.S. Bring your boots."], ["Bye,", "Alex", "P.S. Bring your boots."]]) assert.equal(at(["Hi Remy,", ...body, ...end]), 2, end.join(" / "));
    // The letter itself is short, and ends like that.
    assert.equal(at(["Hi Remy,", "Come on Sunday!", "Alex"]), 1);
    // Longer, it is a sentence of the letter.
    assert.equal(at(["Hi Remy,", ...body, "Bring your boots, your hat and a chair for your mother!", "Alex"]), 3);
    // « … is held in / Gatineau » is one sentence.
    assert.equal(at(["Hi Remy,", "The party this year is held in", "Gatineau"]), 2);
  });
  it("what only looks like an end stays where it is, and what goes with the name goes under it", () => {
    const last = (texts, request = "Add that the pool is open") => assert.deepEqual(seen(B(...texts), request)[0][0], `after b${texts.length}`, texts.join(" / "));
    last(["Hi Remy,", "She only said:", "Bye", "Then she left, and nobody saw her again."]);
    last(["Hi Remy,", "These people come:", "Ana Roy", "Ben Cole"]);
    last(["Hi Remy,", "The winner is:", "Ana Roy"]);
    last(["The hall is closed.", "The pool is closed too."]);
    // Nobody is greeted: a title, a place.
    last(["The hall is closed on Monday.", "Montreal"]);
    last(["Hi Remy,", "The barbecue is on Sunday.", "Bring your boots."]);
    const open = B("Hi Remy,", "The barbecue is on Sunday.", "Bye,", "Alex");
    assert.equal(aboveTheClosing(open, "add a p.s. on the oven"), 3);
    assert.equal(aboveTheClosing(open, "add a line on the oven"), 1);
  });
  it("« add that »: a model finds the words when they are not all there", () => {
    for (const request of [
      // « She » is « you » in a letter to her, and « at the end » is a place.
      "Add that she should bring boots", "Précise qu’il doit apporter ses bottes", "Add that the choir sings at the end", "Add that the hall is free in the second paragraph", "Ajoute que le café est offert, en anglais", "Add politely that they are late", "Mention that the hall is closed, politely",
      // Something else is asked too.
      "Add that it’s free, and make it shorter", "Add that the hall is closed. Then thank Leo", "Ajoute que c’est gratuit et corrige les fautes", "Add that the price includes tax; change the title",
      "Add that the hall is closed?", `Add that ${"the hall is closed and ".repeat(20)}`, "Add a line on the hall", "Rappelle que les prix changent",
    ]) assert.equal(seen(letter, request), null, request);
  });
  it("« add a sentence that »: what it says is still to be found, and how to say it is no part of it", () => {
    for (const request of [
      "Add a line that tells where the lockers are", "Add a note that invites them to the party", "Add a sentence that is a bit funny", "Mention a line that gives my phone, 418 555-0100",
      "Say that we are late, with a kind tone", "Say that the hall is closed in a friendly way", "Mention that they owe us money, without sounding harsh", "Add firmly that dogs stay outside",
      "Dis que la salle est fermée, avec douceur", "Ajoute que c’est complet, d’une façon polie", "Précise que le café est offert, sur un ton léger",
    ]) assert.equal(seen(letter, request), null, request);
    for (const [request, line] of [
      ["Add a note that dogs are welcome", "Dogs are welcome."], ["Add a sentence that the hall has a ramp", "The hall has a ramp."], ["Mention that the ramp is on the left, please", "The ramp is on the left."],
      ["Say that we have a way to heat the hall", "We have a way to heat the hall."],
    ]) assert.deepEqual(seen(letter, request), [["after b4", line]], request);
    for (const [request, line] of [["Ajoute que la rampe est à gauche svp", "La rampe est à gauche."], ["Mentionne que le ton de la soirée est léger", "Le ton de la soirée est léger."]]) assert.deepEqual(seen(lettre, request), [["after b3", line]], request);
  });
  it("one thing has one figure: the new one takes the place of the old one, or the model is asked", () => {
    assert.deepEqual(seen(letter, "Say that the pool opens on June 9"), [["b3", wordsOf(letter[2]).replace("June 2", "June 9")]]);
    assert.deepEqual(seen(lettre, "Précise que le retour est à 18 h"), [["b3", wordsOf(lettre[2]).replace("17 h", "18 h")]]);
    const tent = B("The tent costs $45 for a day and $80 for two.", "Regards,", "Ana Roy");
    // Of which of the two prices? With its name, it is clear.
    for (const request of ["The tent costs $50", "The tent now costs $50", "Mention that the tent costs $50"]) assert.equal(seen(tent, request), null, request);
    assert.deepEqual(seen(tent, "The tent now costs $50 for a day"), [["b1", "The tent costs $50 for a day and $80 for two."]]);
    // Another thing has its own.
    assert.deepEqual(seen(tent, "Add that the lamp costs $5"), [["after b1", "The lamp costs $5."]]);
  });
  it("a word on the signature inside what is said does not put it under the name", () => {
    for (const request of ["Mention that we need a signature on page 2", "Add that my number is on the door"]) assert.equal(seen(letter, request)[0][0], "after b4", request);
    assert.equal(seen(letter, "Add as a P.S. that the sauna is closed")?.[0][0] ?? "after b7", "after b7");
  });
  it("a figure that is now another takes the place of the one said of the same thing", () => {
    for (const [request, ...changes] of [
      ["The big hall now costs $95", ["b2", wordsOf(letter[1]).replace("$80", "$95")]],
      ["The small hall is $40 now", ["b2", wordsOf(letter[1]).replace("$35", "$40")]],
      ["The big hall now costs $95 and the small hall now costs $40", ["b2", wordsOf(letter[1]).replace("$80", "$95").replace("$35", "$40")]],
      ["The big hall now costs $95, and the pool opens on June 9.", ["b2", wordsOf(letter[1]).replace("$80", "$95")], ["b3", wordsOf(letter[2]).replace("June 2", "June 9")]],
      ["The pool closes on September 13", ["b3", wordsOf(letter[2]).replace("September 6", "September 13")]],
      ["Pool now opens on June 9", ["b3", wordsOf(letter[2]).replace("June 2", "June 9")]],
      ["We now have 16 lockers", ["b4", "We have 16 lockers."]],
      // Longer than the old one, in the same paragraph; of another month.
      ["The big hall now costs $1,095 and the small hall now costs $140", ["b2", wordsOf(letter[1]).replace("$80", "$1,095").replace("$35", "$140")]],
      ["The pool opens on July 9", ["b3", wordsOf(letter[2]).replace("June 2", "July 9")]],
    ]) assert.deepEqual(seen(letter, request), changes, request);
    for (const [request, from, to] of [["La grande salle coûte maintenant 95 $", "80 $", "95 $"], ["Il reste maintenant 12 casiers", "14", "12"], ["Le retour est à 18 h", "17 h", "18 h"]]) {
      const [[id, text]] = seen(lettre, request);
      assert.equal(text, wordsOf(lettre.find((block) => block.id === id)).replace(from, to), request);
    }
  });
  it("a sentence keeps its last dot, and gets no second one", () => {
    for (const [line, request, wanted] of [
      ["Le bal est le 3 mars.", "Le bal est le 5 mars.", "Le bal est le 5 mars."],
      ["Le bal est le 3 mars à 14 h.", "Le bal est le 5 mars.", "Le bal est le 5 mars à 14 h."],
      ["The fair is on May 3. Come early.", "The fair is on May 9", "The fair is on May 9. Come early."],
      ["The fair opens at 3 p.m. in the park.", "The fair opens at 4:30.", "The fair opens at 4:30 in the park."],
      ["The fair opens at 3 p.m.", "The fair opens at 4:30", "The fair opens at 4:30."],
      ["The fair opens at 3:30.", "The fair opens at 4 p.m.", "The fair opens at 4 p.m."],
    ]) assert.equal(seen(B(line, "Regards,"), request)?.[0][1], wanted, request);
  });
  it("said to be moved, to take place or to cost, a thing is the same thing", () => {
    const fair = B("The fair is on May 3 and a table is $20.", "Regards,");
    for (const [request, line] of [["The fair is moved to May 9", "The fair is on May 9 and a table is $20."], ["The fair has been postponed to May 9", "The fair is on May 9 and a table is $20."], ["The fair will take place on May 9", "The fair is on May 9 and a table is $20."], ["A table costs $25", "The fair is on May 3 and a table is $25."]]) assert.equal(seen(fair, request)?.[0][1], line, request);
    const bal = B("Le bal est le 3 mai et une table est à 20 $.", "Cordialement,");
    for (const [request, line] of [["Le bal est reporté au 9 mai", "Le bal est le 9 mai et une table est à 20 $."], ["Le bal aura lieu le 9 mai", "Le bal est le 9 mai et une table est à 20 $."], ["Une table coûte 25 $", "Le bal est le 3 mai et une table est à 25 $."]]) assert.equal(seen(bal, request)?.[0][1], line, request);
  });
  it("a figure without a clear place is left to the model", () => {
    for (const request of [
      // Of another hall, of something the letter does not speak of, of two at once.
      "The old hall now costs $60", "The secretary earns $95", "We sold 200 tickets", "It closes at 8 p.m. now",
      // Said to be wrong, said already, or something more to do.
      "The big hall does not cost $95", "The pool opens on September 6", "The pool opens on June 9, and make it shorter", "The pool opens on June 9 in the rain, call me", "The big hall now costs $95 or $96", "Set the lockers to 16", "The pool is now closed", "Does the big hall cost $95?", "The big hall now costs $95, the big hall now costs $96",
    ]) assert.equal(seen(letter, request), null, request);
    assert.equal(seen(lettre, "La petite salle coûte maintenant 40 $"), null, "« la petite, 35 $ » does not say of what");
    assert.equal(seen(B("Everybody likes the big hall. The small hall costs $35."), "The big hall now costs $95"), null, "the sentence before speaks of another");
    assert.equal(seen(B("The tent costs $45."), "Now $50"), null, "of what?");
    assert.equal(seen(B("The hall has two gates."), "The hall now has 3 gates"), null, "a number in letters may be no number");
    assert.equal(seen(B("The pool opens on June 2, 2027."), "The pool now opens on June 9, 2027")[0][1], "The pool opens on June 9, 2027.");
    assert.equal(seen(B("The meeting is on Tuesday, June 2."), "The meeting is now on June 9"), null, "June 9 is no Tuesday");
    assert.equal(seen(B("The tent costs $40.", "The boat costs $40."), "The tent now costs $50"), null, "the same figure twice");
    assert.equal(seen(B("Tickets cost $12 for adults, $8 for students and $5 for children."), "Tickets for students now cost $9")[0][1], "Tickets cost $12 for adults, $9 for students and $5 for children.");
    assert.equal(seen(B("Seats cost $12 on Friday. Seats cost $15 on Sunday."), "Seats now cost $20"), null);
  });
  it("« sign it from »: the name alone under the last words is another", () => {
    for (const request of ["Sign it from Leo Wright instead", "I’m away next week, sign it from Leo Wright", "Sign it from Leo Wright, same address", "Please sign as Leo Wright."]) assert.deepEqual(seen(letter, request), [["b6", "Leo Wright"]], request);
    for (const request of ["Signe de la part de Léo Dubé plutôt", "Signe-la au nom de Léo Dubé"]) assert.deepEqual(seen(lettre, request), [["b5", "Léo Dubé"]], request);
    assert.deepEqual(seen(lettre, "signe Marie de la Tour"), [["b5", "Marie de la Tour"]]);
    for (const request of ["Sign it from Leo Wright and add his phone", "Make it warmer and sign it from Leo Wright", "Sign it from Leo Wright, 418-555-0100", "sign as the secretary", "Who will sign it?"]) assert.equal(seen(letter, request), null, request);
    for (const blocks of [B("The hall is free."), B("Ana Roy", "The hall is free."), B("The hall is free.", "Regards,"), B("The hall is free.", "Regards,", "Ana Roy, secretary since 2019.")]) assert.equal(seen(blocks, "Sign it from Leo Wright"), null);
    const bold = [...letter.slice(0, 5), { ...letter[5], runs: [{ text: "Ana Roy", bold: true }] }];
    assert.deepEqual(ofItself(bold, "Sign it from Leo Wright")[0].op.block.runs, [{ text: "Leo Wright", bold: true }]);
  });
  it("in a letter of one paragraph, what is added stands above its last words too", async () => {
    const [short, court] = [B("Hi,\nPickup is at 5:45. Two pizzas.\nThanks."), B("Bonjour,\nLe départ est à 8 h.\nMerci,\nAna Roy")];
    assert.deepEqual(seen(short, "Add that the hall is closed"), [["b1", "Hi,\nPickup is at 5:45. Two pizzas.\nThe hall is closed.\nThanks."]]);
    assert.deepEqual(seen(court, "Ajoute que la salle est fermée"), [["b1", "Bonjour,\nLe départ est à 8 h.\nLa salle est fermée.\nMerci,\nAna Roy"]]);
    assert.deepEqual(seen(B("Hi Ana,", "The hall is free.", "Thanks,\nLou"), "Add that the pool is closed"), [["after b2", "The pool is closed."]]);
    const under = (blocks, text, asked = "Add a line about the oven", type = "paragraph") => aboveLastWords(blocks, [{ op: { op: "insert_block", afterId: blocks.at(-1).id, block: { ...p("n1", text), type } } }], asked).map(({ op }) => op.op);
    assert.deepEqual(under(short, "Keep it if it is in the oven."), ["replace_block"]);
    // A list, a second letter, a P.S., a text without last words: as before.
    for (const args of [[short, "One", undefined, "list_item"], [short, "Hello,\nKeep it.\nThanks."], [short, "P.S. Keep it.", "Add a P.S. on the oven"], [B("Hi,\nThanks."), "Keep it."], [B("The hall is free."), "Keep it."]]) assert.deepEqual(under(...args), ["insert_block"], args[1]);
    // As the model does it: the line comes back alone.
    const model = { ...saying("If it is in the oven, keep it as it is."), local: async () => ({ profile: { family: "inkling" } }) };
    const box = setup({ model });
    const { id } = box.start({ kind: "email", email: { to: [], cc: [], subject: "Pickup", blocks: short } });
    await box.ask("Add a line asking them to keep the order as it is if it is already in the oven.", { docId: id });
    const { changes } = box.docs.changeSets(id).at(-1);
    assert.deepEqual(changes.map(({ op }) => wordsOf(op.block)), ["Hi,\nPickup is at 5:45. Two pizzas.\nIf it is in the oven, keep it as it is.\nThanks."]);
  });
  it("no model is asked, but on Max, and when the person has picked a place", async () => {
    const ask = async (family, selection) => {
      const model = { ...saying("The sauna stays closed."), local: async () => ({ profile: { family } }) };
      const box = setup({ model });
      const { id } = box.start({ kind: "text", blocks: letter });
      await box.ask("Add that the sauna is closed", { docId: id, ...(selection ? { selection: { docId: id, ...selection } } : {}) });
      const { op } = box.docs.changeSets(id).at(-1).changes[0];
      return [model.calls.length, op.block ? wordsOf(op.block) : op.op];
    };
    assert.deepEqual(await ask("inkling"), [0, "The sauna is closed."]);
    assert.ok((await ask("glimmer"))[0] > 0);
    assert.deepEqual(await ask("inkling", { text: "Children pay half.", blockIds: ["b2"] }), [1, "The sauna stays closed."]);
  });
});
