// Slides from the request to the document: what the model is asked, what is made of its words, what is said of it.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { saying, setup } from "./_box.mjs";
import { load } from "./_dist.mjs";

const { decideJob, wholeDeck } = await load("gateway/engine/intent.js");

const slide = (id, title, more) => ({ id, layout: "content", title, bullets: [], notes: "", author: "cocoon", ...more });
const asked = (model) => JSON.stringify(model.calls.at(-1).messages);

describe("a new deck", () => {
  it("says which values of a chart nobody gave, and keeps notes only for who asks", async () => {
    const box = setup({ model: saying("SLIDE: Bees\nSLIDE: Visits | More in June\nCHART: bar | Visits | May = 31 | June = 44\nNOTES: Thank the team.") });
    const m = await box.ask("Make slides about the bees, with a chart: 31 visits in May, 40 in June");
    const [cover, year] = box.docs.get(m.docId).content.slides;
    assert.deepEqual([cover.layout, year.layout, year.bullets, year.notes], ["title", "chart", ["More in June"], ""], "nobody asked for notes");
    assert.match(m.text, /not in your files: June = 44\./);
    const spoken = setup({ model: saying("SLIDE: Bees\nSLIDE: Visits | More in June\nNOTES: Thank the team.") });
    const kept = await spoken.ask("Make slides about the bees, with speaker notes");
    assert.equal(spoken.docs.get(kept.docId).content.slides[1].notes, "Thank the team.");
    assert.match(asked(spoken.model), /one line « NOTES: »/);
    assert.doesNotMatch(asked(box.model), /NOTES/);
    // What is left of an amount comes from the line of the same name.
    const net = setup({ model: saying("SLIDE: The year\nSLIDE: Left\nCHART: bar | Dollars | Fair = 180 | Raffle = 75") });
    assert.doesNotMatch((await net.ask("Make slides on what is left, with a chart.\nFair: 300 in, 120 out\nRaffle: 95 in, 20 out")).text, /not in your files/);
  });

  it("the number of slides and the chart that were asked for reach the model and the reader", async () => {
    const model = saying("SLIDE: Bees\nSLIDE: Visits | More in June\nROW: Month | Visits | Sky\nROW: May | 31 | Rain, 9 days\nROW: June | 44 | Sun\nCHART: bar | Visits | May = 31 | June = 44");
    const box = setup({ model });
    const m = await box.ask("Make at most 4 slides about the bees with a graph: 31 visits in May, 44 in June");
    assert.match(asked(model), /At most 4 SLIDE lines/);
    assert.equal(box.docs.get(m.docId).content.slides[1].layout, "chart");
  });

  it("gets the number of slides that was asked for, unless the person changed it meanwhile", async () => {
    const deck = "SLIDE: Bees | Our year\nSLIDE: In May | Clean\nSLIDE: In June | Count\nSLIDE: Visits | Up | Again\nCHART: bar | Visits | May = 31 | June = 44\n";
    const box = setup({ model: saying(deck) });
    const m = await box.ask("Make 3 slides about the bees");
    assert.deepEqual(box.docs.get(m.docId).content.slides.map((s) => s.title), ["Bees", "In May / In June", "Visits"]);
    assert.match(m.text, /3 slides/);
    const taken = setup({ model: { ready: () => true, dispose: async () => undefined, generate: async ({ onDelta }) => {
      onDelta("SLIDE: Bees | Our year\nSLIDE: In May | Clean\nSLIDE: In June | Count\nSLIDE: In July | Rest\nSLIDE: End | Bye\nSLIDE: ");
      const { docId } = taken.sessions.list().map((s) => taken.sessions.get(s.id)).flatMap((s) => s.messages).at(-1);
      const doc = taken.docs.get(docId);
      taken.docs.apply(docId, doc.revision, [{ op: "delete_slide", slideId: doc.content.slides[0].id }], { deviceId: "dev", author: "user" });
      return deck;
    } } });
    const kept = await taken.ask("Make 3 slides about the bees");
    assert.deepEqual(taken.docs.get(kept.docId).content.slides.map((s) => s.title), ["In May", "In June", "In July", "End"]);
  });

  it("has the totals of an attached table, worked out over every row; an answer about it is asked as before", async () => {
    const rows = [["Garden", "Bees"], ["North", 120], ["South", 80], ["Hill", 100]].map((row) => row.map((value) => ({ value, author: "source" })));
    const input = { opened: { "/ok/bees.csv": { kind: "sheet", sheets: [{ id: "s", name: "bees", rows, charts: [] }] } }, texts: { "/ok/bees.csv": "Garden,Bees\nNorth,120\nSouth,80\nHill,100" } };
    const attachments = [{ kind: "file", path: "/ok/bees.csv", name: "bees.csv" }];
    const model = saying("SLIDE: Bees\nSLIDE: In all | 300 bees [1]");
    await setup({ model, ...input }).ask("Make slides about our gardens", { attachments });
    assert.match(asked(model), /\[1\] Worked out from all 3 rows of bees:\\nBees: total 300;/);
    const other = saying("Three.");
    await setup({ model: other, ...input }).ask("How many gardens are there?", { attachments });
    assert.doesNotMatch(asked(other), /Worked out/);
    assert.match(asked(other), /North,120/, "read as it always was");
    const third = saying("REPLACE s1: Bees | 300 in all");
    const box = setup({ model: third, ...input });
    box.start({ kind: "slides", slides: [slide("s_a", "Bees")] });
    await box.ask("Change the first slide: put how many bees there are in all", { attachments });
    assert.match(asked(third), /Worked out from all 3 rows/);
  });
});

describe("a deck that is open", () => {
  const table = { headers: ["Day", "Hour"], rows: [["Monday", "9:00"]] };
  const deck = { kind: "slides", slides: [slide("s_a", "The bees", { layout: "title" }), slide("s_b", "Hours", { layout: "table", bullets: ["Open"], table, notes: "Smile" }), slide("s_c", "Bye", { bullets: ["Thanks"] })] };

  it("in another language is written anew, tables too, and the notes are said to stay", async () => {
    const model = saying("SLIDE: Les abeilles\nSLIDE: Heures | Ouvert\nROW: Jour | Heure\nROW: Lundi | 9 h");
    const box = setup({ model });
    const doc = box.start(deck);
    const m = await box.ask("Translate these slides to French");
    const ops = box.docs.changeSets(doc.id)[0].changes.map((c) => c.op);
    assert.deepEqual(ops.map((op) => [op.op, op.slideId]), [["replace_slide", "s_a"], ["replace_slide", "s_b"], ["delete_slide", "s_c"]]);
    assert.deepEqual([ops[1].slide.table.rows, ops[1].slide.notes], [[["Lundi", "9 h"]], "Smile"]);
    assert.match(asked(model), /ROW: Monday \| 9:00/);
    assert.match(m.text, /notes are not changed/);
  });

  for (const [words, job, whole] of [
    ["It’s too long, they have ten minutes", "edit_slides", true],
    ["Trop long. 3 diapos, pas une de plus", "edit_slides", true],
    ["Thanks! Now I need it in French for my aunt", "edit_slides", true],
    ["Et en anglais, mêmes diapos", "edit_slides", true],
    ["En anglais, s’il te plaît", "edit_slides", true],
    ["Five slides, no more", "edit_slides", true],
    ["Les mêmes diapos, mais pour des enfants", "edit_slides", true],
    ["Mets le budget et le calendrier sur une seule diapo, pour en faire 5", "edit_slides"],
    ["Make a spreadsheet of the costs on slide 3", "new_sheet"],
    ["Fais un budget pour la fête", "new_sheet"],
    ["Is it too long for ten minutes?", "answer"],
    ["Write an email in French to the owner", "new_email"],
    ["Résume les diapos en français dans une lettre", "answer"],
    ["Thank you, see you in French class", "answer"],
  ]) it(`${words} → ${job}`, () => {
    assert.equal(decideJob({ text: words, doc: { content: deck }, attachments: [] }), job);
    if (whole) assert.ok(wholeDeck(words));
  });
});
