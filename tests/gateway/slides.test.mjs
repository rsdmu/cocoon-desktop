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
    const after = setup({ model: saying("SLIDE: Bees\nSLIDE: Visits | More in June\n\nSlide 2\n- Thank the team.") });
    const told = await after.ask("Make slides about the bees, with speaker notes");
    assert.deepEqual(after.docs.get(told.docId).content.slides.map((s) => [s.bullets.length, s.notes]), [[0, ""], [1, "Thank the team."]]);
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

  it("says what had no room in the number of slides that was asked for, and what a chart leaves out", async () => {
    const rows = Array.from({ length: 20 }, (_, i) => `ROW: Tool ${i + 1} | $${i + 1}`).join("\n");
    const deck = `SLIDE: The shed | Our tools\nSLIDE: Prices\nROW: Tool | Price\n${rows}\n`;
    const ask = async (request) => { const box = setup({ model: saying(deck) }); const m = await box.ask(request); return [box.docs.get(m.docId).content.slides.map((s) => s.table?.rows.length ?? 0), m.text]; };
    for (const [request, sizes] of [["Make 2 slides with the prices of our tools", [0, 20]], ["Make 3 slides with the prices of our tools", [0, 13, 7]], ["Make slides with the prices of our tools", [0, 10, 10]]]) {
      const [all, text] = await ask(request);
      assert.deepEqual(all, sizes);
      assert.doesNotMatch(text, /no room/);
    }
    const many = setup({ model: saying(`${deck}${rows.replaceAll("Tool", "Part")}`) });
    assert.deepEqual(many.docs.get((await many.ask("Make 2 slides with the prices of our tools")).docId).content.slides.map((s) => s.table?.rows.length ?? 0), [0, 40], "what follows the rows that follow");
    const two = setup({ model: saying(`${deck}\nROW: Boat | Fee | Place\nROW: Raft | $22 | Lake\nROW: Tern | $18 | River\n`) });
    const m = await two.ask("Make 2 slides with the prices of our tools");
    assert.deepEqual(two.docs.get(m.docId).content.slides.map((s) => s.table?.rows.length ?? 0), [0, 20]);
    assert.match(m.text, /This had no room in the number of slides you asked for: Prices \(a table of 2 rows\)\./);
    // Points that have no room come between the rows and those that go on; a chart comes after them.
    const shown = async (words, count) => {
      const box = setup({ model: saying(`SLIDE: The shed | What we lend\n${words}`) });
      const made = await box.ask(`Write ${count} slides on what the shed lends`);
      return [box.docs.get(made.docId).content.slides.slice(1).map((s) => s.table?.rows.length ?? (s.chart ? "chart" : s.bullets.length)), /no room/.test(made.text)];
    };
    const wide = Array.from({ length: 11 }, (_, i) => `ROW: Saw ${i + 1} | To be cleaned and oiled after each use, then hung on the wall of the shed with its name facing the door, and its guard on`).join("\n");
    const under = `SLIDE: Saws | Sharp | Oiled | Dry | Named | Hung\nROW: Saw | Care\n${wide}`;
    assert.deepEqual([await shown(under, 2), await shown(under, 3), await shown(under, 4)], [[[11], true], [[11, 2], false], [[8, 2, 3], false]]);
    const before = `SLIDE: Prices | Paid in cash | No change\nROW: Price of the tool | Now\n${rows}\nCHART: bar | Loans | May = 31 | June = 44`;
    assert.deepEqual([await shown(before, 2), await shown(before, 3), await shown(before, 4)], [[[20], true], [[20, "chart"], false], [[13, 7, "chart"], false]]);
    const part = setup({ model: saying("SLIDE: Fees | New\nROW: Boat | Fee\nROW: Raft | $22\nROW: Tern | $18\nROW: Skua | $30\nCHART: bar | Fee | Raft = 22 | Tern = 18") });
    assert.match((await part.ask("Make slides on our fees, with a chart: raft 22, tern 18, skua 30")).text, /not in its chart: Fee \(Skua\)/);
  });

  it("a deck that would have more than twenty slides says what is not in it", async () => {
    const ask = async (words, request = "Make slides on the tools we lend", locale = "en") => {
      const box = setup({ model: saying(words) });
      const m = await box.ask(request, { locale });
      return [box.docs.get(m.docId).content.slides, m.text];
    };
    const tools = (count) => Array.from({ length: count }, (_, i) => `SLIDE: Tool ${i + 1} | Sharp | Clean`).join("\n");
    const [all, quiet] = await ask(tools(20));
    assert.equal(all.length, 20);
    assert.doesNotMatch(quiet, /at most|not in it/);
    const [most, said] = await ask(`${tools(22)}\nSLIDE: Thank you\n`);
    assert.equal(most.length, 20);
    assert.match(said, /A new deck has at most 20 slides\. This is not in it: Tool 21 \(2 points\); Tool 22 \(2 points\)\. Ask for it in a second deck\./, "a title alone is no slide");
    assert.match((await ask(tools(29)))[1], /Tool 26 \(2 points\); and 3 more\./);
    const rows = Array.from({ length: 40 }, (_, i) => `ROW: Outil ${i + 1} | ${i + 1} $`).join("\n");
    const [slides, french] = await ask(`${tools(18)}\nSLIDE: Les prix de nos outils\nROW: Outil | Prix\n${rows}\n`, "Fais des diapos sur les outils que nous prêtons", "fr");
    const there = slides.flatMap((s) => s.table?.rows ?? []).length;
    assert.ok(there > 0 && there < 40);
    assert.match(french, new RegExp(`a au plus 20 diapositives\\. Ceci n’y est pas : Les prix de nos outils \\(${40 - there} autres lignes\\)\\. Demandez-le`));
  });

  it("has the totals of an attached table, worked out over every row; an answer about it is asked as before", async () => {
    const rows = [["Garden", "Bees"], ["North", 120], ["South", 80], ["Hill", 100]].map((row) => row.map((value) => ({ value, author: "source" })));
    const input = { opened: { "/ok/bees.csv": { kind: "sheet", sheets: [{ id: "s", name: "bees", rows, charts: [] }] } }, texts: { "/ok/bees.csv": "Garden,Bees\nNorth,120\nSouth,80\nHill,100" } };
    const attachments = [{ kind: "file", path: "/ok/bees.csv", name: "bees.csv" }];
    const model = saying("SLIDE: Bees\nSLIDE: In all | 300 bees [1]");
    await setup({ model, ...input }).ask("Make slides about our gardens", { attachments });
    assert.match(asked(model), /\[1\] Worked out from all 3 rows of bees:\\nBees: total 300;/);
    // The table was attached to the question before.
    const later = setup({ model, ...input });
    await later.ask("What is in this table?", { attachments });
    await later.ask("Now make slides about these gardens");
    assert.match(asked(model), /Worked out from all 3 rows of bees:\\nBees: total 300;/);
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
    assert.deepEqual([ops[1].slide.table.rows, ops[1].slide.notes], [[["Lundi", "9\u00a0h"]], "Smile"]);
    assert.match(asked(model), /ROW: Monday \| 9:00/);
    assert.match(m.text, /notes are not changed/);
  });

  it("a request on one slide leaves the others alone; a perfect copy of the deck changes nothing", async () => {
    const rows = Array.from({ length: 20 }, (_, i) => [`Tool ${i + 1}`, `$${i + 1}`]);
    const shed = { kind: "slides", slides: [slide("s_a", "The shed", { bullets: Array.from({ length: 11 }, (_, i) => `Rule ${i + 1}`) }), slide("s_b", "Prices", { layout: "table", table: { headers: ["Tool", "Price"], rows } })] };
    const copy = (more) => shed.slides.map((s, i) => `${more ? `REPLACE s${i + 1}:` : "SLIDE:"} ${s.title}${s.bullets.map((b) => ` | ${b}`).join("")}${s.table ? [s.table.headers, ...s.table.rows].map((r) => `\nROW: ${r.join(" | ")}`).join("") : ""}`).join("\n");
    for (const [request, whole] of [["Correct the spelling on every slide", true], ["Mets la diapositive 2 en français", false], ["Make the price slide simpler", false], ["Delete the last two slides", false]]) {
      const model = saying(copy(!whole));
      const box = setup({ model });
      const doc = box.start(shed);
      await box.ask(request);
      assert.deepEqual(box.docs.changeSets(doc.id), [], request);
      assert.equal(/\[s2\] Prices/.test(asked(model)), !whole, request);
    }
    const box = setup({ model: saying(copy(true).split("\n").slice(1).join("\n").replace("Prices", "Prices of 2026")) });
    const doc = box.start(shed);
    await box.ask("Change the title of the second slide to « Prices of 2026 »");
    const [set] = box.docs.changeSets(doc.id);
    assert.deepEqual(set.changes.map((c) => [c.op.slideId, c.op.slide.title, c.op.slide.table.rows.length]), [["s_b", "Prices of 2026", 20]]);
  });

  it("a slide with a long table, changed again before the yes: one proposal with both and every row; « Undo that » gives the first back", async () => {
    const rows = (seven) => Array.from({ length: 20 }, (_, i) => [`Tool ${i + 1}`, i === 6 ? seven : `$${i + 1}`]);
    const written = (seven) => [["Tool", "Price"], ...rows(seven)].map((r) => `\nROW: ${r.join(" | ")}`).join("");
    // The first answer does not speak of the table; the second one writes it again with one other price.
    const model = saying("REPLACE s2: Prices of 2026 | In the shed", `REPLACE s2: Prices of 2026 | In the shed${written("$70")}`, "REPLACE s2: Prices of 2026 | In the garage");
    const box = setup({ model });
    const doc = box.start({ kind: "slides", slides: [slide("s_a", "The shed"), slide("s_b", "Prices", { layout: "table", bullets: ["In the shed"], table: { headers: ["Tool", "Price"], rows: rows("$7") }, notes: "Slowly" })] });
    const sets = () => box.docs.changeSets(doc.id).map((set) => set.changes.map(({ status, op }) => [status, op.slideId, op.slide.title, op.slide.bullets[0], op.slide.table.rows, op.slide.notes]));
    await box.ask("Change the title of the second slide to « Prices of 2026 »");
    const first = ["pending", "s_b", "Prices of 2026", "In the shed", rows("$7"), "Slowly"];
    assert.deepEqual(sets(), [[first]]);
    const m = await box.ask("Change the price of tool 7 to $70 on the second slide");
    assert.match(asked(model), /\[s2\] Prices of 2026 \| In the shed\\nROW: Tool \| Price/, "it reads the slide to come");
    const both = ["pending", "s_b", "Prices of 2026", "In the shed", rows("$70"), "Slowly"];
    assert.deepEqual(sets(), [[["replaced", ...first.slice(1)]], [both]]);
    await box.ask("Undo that");
    assert.deepEqual(sets(), [[first], [["rejected", ...both.slice(1)]]]);
    // The next request is on the slide with seven dollars again, and one yes gives it all.
    const last = await box.ask("Change shed to garage on the second slide");
    assert.notEqual(last.changeSetId, m.changeSetId);
    box.docs.settle(doc.id, last.changeSetId, { accept: "all" }, "dev");
    const { title, bullets, table, notes } = box.docs.get(doc.id).content.slides[1];
    assert.deepEqual([title, bullets, table.rows, notes], ["Prices of 2026", ["In the garage"], rows("$7"), "Slowly"]);
  });

  it("says which slides lose a table, and puts two new slides in the order they were written", async () => {
    const box = setup({ model: saying("SLIDE: Our bees in short | Open on Monday") });
    box.start(deck);
    assert.match((await box.ask("Make it one slide, everything is too long")).text, /lose their table or their chart: Hours\./);
    const asked = setup({ model: saying("REPLACE s2: Hours | Open") });
    asked.start(deck);
    assert.doesNotMatch((await asked.ask("Remove the table from the second slide")).text, /lose/, "it was to go");
    const more = setup({ model: saying("INSERT AFTER s2: One | a\nINSERT AFTER s2: Two | b") });
    const doc = more.start(deck);
    await more.ask("Add two slides after the second one");
    const set = more.docs.changeSets(doc.id)[0];
    more.docs.settle(doc.id, set.id, { accept: "all" }, "dev");
    assert.deepEqual(more.docs.get(doc.id).content.slides.map((s) => s.title), ["The bees", "Hours", "One", "Two", "Bye"]);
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
