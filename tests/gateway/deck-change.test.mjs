// A deck that is changed: what is given back stays as it was, and only what was asked is proposed.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { load } from "./_dist.mjs";

const { DeckReader } = await load("gateway/engine/deck.js");
const { beforeOf, deckEdits, deckLines, drawingsGone, slideEdits, wantsWithout } = await load("gateway/engine/deckChange.js");
const { someSlides, wholeDeck } = await load("gateway/engine/intent.js");

const slide = (id, title, bullets, more = {}) => ({ id, layout: "content", title, bullets, notes: "", author: "user", ...more });
const upTo = (n, one) => Array.from({ length: n }, (_, i) => one(i + 1));
/** The deck as a model that copies well gives it back, with other words in one place. */
function given(deck, change = (text) => text) {
  const reader = new DeckReader(new Set(), "en", { cover: true, notes: false, before: beforeOf(deck), free: true });
  const text = change(deck.map((s) => `SLIDE: ${deckLines(s).join("\n")}`).join("\n"));
  return deckEdits(deck, [...reader.push(text), ...reader.end()]);
}
const one = (old, text, more = {}) => slideEdits(text, new Set(), "en", { old, before: beforeOf([old]), ...more });

const bar = { type: "bar", labels: ["May", "June"], series: [{ name: "Visits", values: [31, 40] }, { name: "Sales", values: [5, 6.5] }] };
const hours = { headers: ["Day", "Hour"], rows: [["Monday", "9:00"]] };
/** Decks that people have, each with something the slides of a model do not have. */
const DECKS = {
  "two columns": slide("s", "For and against", ["Cheap", "Near"], { layout: "two_columns", bulletsRight: ["Small", "Loud"] }),
  "20 rows": slide("s", "Tools", ["In the shed"], { layout: "table", table: { headers: ["Tool", "Cost"], rows: upTo(20, (n) => [`Tool ${n}`, `$${n}`]) } }),
  "8 columns": slide("s", "Week", [], { layout: "table", table: { headers: ["", ...upTo(7, (n) => `Day ${n}`)], rows: [["8 h", ...upTo(7, (n) => `Name ${n}`)], ["9 h", ...upTo(7, () => "")]] } }),
  "31 days": slide("s", "Visits", ["Up"], { layout: "chart", chart: { type: "line", labels: upTo(31, String), series: [{ name: "Visits, all doors", values: upTo(31, (n) => n * 1.5) }] } }),
  "11 points": slide("s", "Rules", upTo(11, (n) => `Rule ${n}`)),
  "points over a table": slide("s", "Open", upTo(6, (n) => `Point ${n}`), { layout: "table", table: { headers: ["Day", "Hour"], rows: upTo(6, (n) => [`Day ${n}`, `${n}:00`]) } }),
  "a table and a chart": slide("s", "Year", ["Good"], { layout: "table", table: { headers: ["Month", "Visits"], rows: [["May", "31"], ["June", "40"]] }, chart: bar }),
  "an empty corner": slide("s", "Shifts", [], { layout: "table", table: { headers: ["", "Mon", "Tue"], rows: [["8 h", "Ann", ""], ["9 h", "", "Bo"]] } }),
  "figures as they are": slide("s", "Parts", ["Ratio 3 → 3", "12.5 $ each", "- not a list", "NOTE: bring a hat", "Two\nlines", "a | b", "ROWS below"], { layout: "table", table: { headers: ["Part", "Cost"], rows: [["10025", "1250.5"], ["88", "3000"], ["A long remark in the first cell alone", ""]] } }),
  "a paragraph": slide("s", "Why", ["We need more room. The hall is small. The roof leaks in the rain."]),
  "what the table says": slide("s", "Costs", ["Rope", "Cost"], { layout: "table", table: { headers: ["Item", "Cost"], rows: [["Rope", "$5"], ["Paint", "$9"]] } }),
  "titles only": slide("s", "To fill in", [], { layout: "table", table: { headers: ["Name", "Phone"], rows: [] } }),
  "no title": slide("s", "", ["A quiet slide", "Two points"]),
  "a number in the title": slide("s", "Slide 3: Costs", ["Rope"]),
  "amounts on one line": slide("s", "Le budget\u00a0: 5\u00a0000\u00a0$", ["11\u202f400\u00a0$ en mai", "De 7 h 30 à 9\u00a0h", "Il reste 300 $", "12,5\u00a0$ par sac"], { layout: "table", table: { headers: ["Poste", "Coût\u00a0$"], rows: [["Le quai", "1\u00a0250 $"]] } }),
  "a pie in words": slide("s", "Fruit", ["Pie", "Apple = 3", "Pear = 4"]),
  "a pie of answers": slide("s", "Answers", [], { layout: "chart", chart: { type: "pie", labels: ["Books = yes", "Films", "Total"], series: [{ name: "% of people; all", values: [80, 41, 121] }] } }),
};

describe("slides that change", () => {
  for (const [name, own] of Object.entries(DECKS)) {
    const deck = [slide("a", "The club", ["Meeting of May"], { layout: "title", notes: "Smile" }), { ...own, notes: "Slowly" }, slide("z", "Thanks", ["Bye"])];
    it(`${name}: given back word for word, nothing changes`, () => {
      assert.deepEqual(given(deck), []);
      assert.deepEqual(one(own, deckLines(own).join("\n")), []);
    });
    it(`${name}: another title changes the title only`, () => {
      const shown = deckLines(own)[0].split(" | ")[0];
      const old = deck[1];
      const [op, ...more] = given(deck, (text) => text.replace(`SLIDE: ${shown}`, "SLIDE: Another title"));
      assert.deepEqual([more, op.slideId], [[], "s"]);
      assert.deepEqual({ ...op.slide, author: old.author }, { ...old, title: "Another title" });
      const [same] = one(old, ["Another title", ...deckLines(own)[0].split(" | ").slice(1)].join(" | ") + "\n" + deckLines(own).slice(1).join("\n"));
      assert.deepEqual({ ...same.slide, author: old.author }, { ...old, title: "Another title" });
    });
  }

  it("are shown with their table and chart, as they are written", () => {
    assert.deepEqual(deckLines(slide("s1", "Hours | days", ["Open"], { layout: "table", table: hours })), ["Hours   days | Open", "ROW: Day | Hour", "ROW: Monday | 9:00"]);
    const reader = new DeckReader(new Set(), "en");
    const [again] = [...reader.push(`SLIDE: ${deckLines(slide("s2", "Year", [], { layout: "chart", chart: bar })).join("\n")}`), ...reader.end()];
    assert.deepEqual(again.chart, bar);
  });

  it("a model reads ordinary spaces, and what it changes has its amounts on one line", () => {
    const old = DECKS["amounts on one line"];
    assert.deepEqual(deckLines(old), ["Le budget : 5 000 $ | 11 400 $ en mai | De 7 h 30 à 9 h | Il reste 300 $ | 12,5 $ par sac", "ROW: Poste | Coût $", "ROW: Le quai | 1 250 $"]);
    assert.deepEqual(one(old, deckLines(old).join("\n").replace(/ (?=[$h:0-9])/g, "\u00a0")), [], "nor when it writes them itself");
    const [op] = one(old, deckLines(old).join("\n").replace("11 400", "12 400"));
    assert.deepEqual([op.slide.title, op.slide.bullets, op.slide.table], [old.title, ["12\u00a0400\u00a0$ en mai", ...old.bullets.slice(1)], old.table]);
  });

  it("one cell changes, one point goes: the rest of the slide stays", () => {
    const tools = DECKS["20 rows"];
    const [op] = one(tools, deckLines(tools).join("\n").replace("$7", "$70"));
    assert.deepEqual([op.slide.table.rows.length, op.slide.table.rows[6]], [20, ["Tool 7", "$70"]]);
    const parts = DECKS["figures as they are"];
    const [other] = one(parts, deckLines(parts).join("\n").replace("3000", "3100").replace(" | - not a list", ""));
    assert.deepEqual([other.slide.table.rows, other.slide.bullets], [[["10025", "1250.5"], ["88", "3100"], ["A long remark in the first cell alone", ""]], ["Ratio 3 → 3", "12.5 $ each", "NOTE: bring a hat", "Two\nlines", "a | b", "ROWS below"]]);
    const both = DECKS["two columns"];
    const [fewer] = one(both, "For and against | Cheap | Small | Loud");
    assert.deepEqual([fewer.slide.layout, fewer.slide.bullets, fewer.slide.bulletsRight], ["two_columns", ["Cheap"], ["Small", "Loud"]]);
    const days = DECKS["31 days"];
    const [chart] = one(days, deckLines(days).join("\n").replace("| 2 = 3 |", "| 2 = 4 |"));
    assert.deepEqual([chart.slide.chart.labels.length, chart.slide.chart.series[0].name, chart.slide.chart.series[0].values[1]], [31, "Visits, all doors", 4]);
  });

  it("a figure changes, and all that stands around it is written as it was", () => {
    const next = (old, from, to) => one(old, deckLines(old).join("\n").replace(from, to)).map((op) => op.slide);
    const answers = DECKS["a pie of answers"];
    assert.deepEqual(next(answers, "41", "42")[0].chart, { ...answers.chart, series: [{ name: "% of people; all", values: [80, 42, 121] }] });
    const costs = slide("s", "Costs", ["Up"], { layout: "table", table: { headers: ["Work", "Cost"], rows: [["Roof", "$38148"], ["Door", "$900"]] } });
    assert.deepEqual(next(costs, "$900", "$950")[0].table.rows, [["Roof", "$38148"], ["Door", "$950"]]);
    const shifts = DECKS["an empty corner"];
    const more = { ...shifts, table: { ...shifts.table, rows: [...shifts.table.rows, ["", "Cy", ""]] } };
    assert.deepEqual(next(more, "Ann", "Al")[0].table.rows, [["8 h", "Al", ""], ["9 h", "", "Bo"], ["", "Cy", ""]]);
    const year = { ...DECKS["a table and a chart"], layout: "chart" };
    const [first, ...others] = next(year, "May | 31", "Early May | 31");
    assert.deepEqual([first.table.rows, first.chart, first.layout, others], [[["Early May", "31"], ["June", "40"]], bar, "chart", []]);
    assert.deepEqual(one(DECKS["a number in the title"], "Slide 3: Costs | Rope | Paint")[0].slide.title, "Slide 3: Costs");
    const sides = one(DECKS["two columns"], "For and against | Cheap | Near | Tiny | Loud")[0].slide;
    assert.deepEqual([sides.bullets, sides.bulletsRight], [["Cheap", "Near"], ["Tiny", "Loud"]]);
    const open = slide("s", "Hours", ["Open"], { layout: "table", table: hours });
    assert.deepEqual(one(open, "Hours | Open\n| Day | Hour |\n| --- | --- |\n| Monday | 10:00 |")[0].slide.table, { ...hours, rows: [["Monday", "10:00"]] });
  });

  it("a point of the person stays beside a chart with the same names", () => {
    const old = slide("s", "Costs", ["Rope for the dock"], { layout: "chart", chart: { type: "bar", labels: ["Rope", "Paint"], series: [{ name: "Cost", values: [5, 9] }] } });
    const [{ slide: now }] = one(old, "Costs | Rope for the dock | Brush\nCHART: bar | Cost | Rope = 5 | Paint = 9 | Brush = 3");
    assert.deepEqual([now.bullets, now.chart.labels], [["Rope for the dock"], ["Rope", "Paint", "Brush"]]);
  });

  it("two tables put on one slide: the second is said in points, once", () => {
    const costs = { headers: ["Work", "Cost"], rows: [["Roof", "$900"], ["Door", "$150"]] };
    const deck = [slide("a", "The hall", ["Open"], { layout: "title" }), slide("b", "Costs", [], { layout: "table", table: costs }), slide("c", "Hours", [], { layout: "table", table: { headers: ["Day", "Hour"], rows: [["Monday", "9:00"], ["Friday", "13:00"]] } })];
    const rows = [...deckLines(deck[1]).slice(1), ...deckLines(deck[2]).slice(1)].join("\n");
    const seen = (points) => one(deck[1], `Costs and hours${points}\n${rows}`, { before: beforeOf(deck) }).map((op) => [op.op, op.slide.table, op.slide.bullets]);
    assert.deepEqual(seen(""), [["replace_slide", costs, ["Monday : 9:00", "Friday : 13:00"]]]);
    assert.deepEqual(seen(" | From 9:00 on Monday, 13:00 on Friday"), [["replace_slide", costs, ["From 9:00 on Monday, 13:00 on Friday"]]]);
    const jobs = slide("d", "Jobs", [], { layout: "table", table: { headers: ["Who", "Does"], rows: [["Ann", "Lights"], ["Bo", "Doors"]] } });
    const [words] = one(deck[1], ["Costs and jobs | $900 for the roof", ...deckLines(deck[1]).slice(1), ...deckLines(jobs).slice(1)].join("\n"), { before: beforeOf([...deck, jobs]) });
    assert.deepEqual(words.slide.bullets, ["$900 for the roof", "Ann : Lights", "Bo : Doors"]);
    // Twenty rows are no points: they get a slide.
    const tools = DECKS["20 rows"];
    const ops = one(deck[1], `Costs\n${[...deckLines(deck[1]).slice(1), ...deckLines(tools).slice(1)].join("\n")}`, { before: beforeOf([...deck, tools]) });
    assert.deepEqual(ops.map((op) => [op.op, op.slide.table.rows.length]), [["insert_slide", 20]]);
  });

  it("a column more in a long table leaves it on one slide", () => {
    const tools = DECKS["20 rows"];
    const [op, ...more] = one(tools, deckLines(tools).map((line) => (line.startsWith("ROW") ? `${line} | x` : line)).join("\n"));
    assert.deepEqual([op.slide.table.rows.length, op.slide.table.rows[19], more], [20, ["Tool 20", "$20", "x"], []]);
  });

  it("what is said to the person who speaks, after the deck, is not put on its last slide", () => {
    const deck = [slide("a", "The club", ["Meeting of May"], { layout: "title" }), slide("b", "Costs", ["Rope"]), slide("z", "Thanks", ["Bye"])];
    assert.deepEqual(given(deck, (text) => `${text}\n\nSlide 3\n- Thank them slowly`), []);
  });

  it("keep the table, the chart and the notes the model does not speak of, unless they are to go", () => {
    const old = slide("s1", "Hours", ["Open"], { layout: "table", table: hours, notes: "Say it slowly" });
    const [{ slide: kept }] = one(old, "Our hours | Open all week");
    assert.deepEqual([kept.id, kept.layout, kept.table, kept.notes, kept.title], ["s1", "table", hours, "Say it slowly", "Our hours"]);
    const [{ slide: other }] = one(old, "Our hours\nROW: Day | Hour\nROW: Monday | 10:00\nNOTES: new");
    assert.deepEqual([other.table.rows, other.notes], [[["Monday", "10:00"]], "Say it slowly"]);
    const [{ slide: bare }] = one(old, "Hours | Open", { without: true });
    assert.deepEqual([bare.layout, bare.table], ["content", undefined]);
    for (const [text, goes] of [["Remove the chart from the second slide", true], ["Refais-la sans le tableau", true], ["Add a row to the table", false], ["Remove the last row, the hall is closed on that day, and make the first slide shorter than the table", false]]) assert.equal(wantsWithout(text), goes, text);
    const table = slide("t", "Year", [], { layout: "table", table: hours, chart: bar });
    assert.deepEqual(one(table, "Year\nROW: Day | Hour\nROW: Monday | 8:00")[0].slide.chart, bar);
    const goes = (text) => { const { slide: now } = one(table, text, { without: true })[0]; return [now.layout, Boolean(now.table), Boolean(now.chart)]; };
    assert.deepEqual(goes(deckLines(table).slice(0, 3).join("\n")), ["table", true, false]);
    assert.deepEqual(goes(["Year", deckLines(table).at(-1)].join("\n")), ["chart", false, true]);
    assert.deepEqual(one(old, `Hours\n${deckLines(table).at(-1)}`)[0].slide.table, undefined, "a chart in the place of the table");
  });

  it("a slide that is put in goes on, on the next one", () => {
    const text = ["Tools", "ROW: Tool | Cost", ...upTo(20, (n) => `ROW: Tool ${n} | $${n}`)].join("\n");
    const ops = slideEdits(text, new Set(), "en", { after: "s1" });
    assert.deepEqual(ops.map((op) => [op.op, op.slide.table.rows.length]), [["insert_slide", 10], ["insert_slide", 10]]);
    assert.deepEqual([ops[0].afterId, ops[1].afterId], ["s1", ops[0].slide.id]);
    assert.deepEqual(slideEdits("Our hours\nOpen all week\n- Closed in July", new Set(), "en")[0].slide.bullets, ["Open all week", "Closed in July"]);
    // The table of the person, on a slide of its own, is not cut.
    const tools = DECKS["20 rows"];
    const [moved, ...more] = slideEdits(["Tools", ...deckLines(tools).slice(1)].join("\n"), new Set(), "en", { before: beforeOf([tools]), after: "s" });
    assert.deepEqual([moved.slide.table.rows.length, more], [20, []]);
    const copy = slideEdits(deckLines(tools).join("\n"), new Set(), "en", { before: beforeOf([tools]), after: "s" });
    assert.deepEqual(copy.map((op) => [op.slide.bullets.length, op.slide.table?.rows.length]), [[1, 20]], "nor parted from its points");
    // Beside a chart a table has half the width: ten short rows have room there, ten long ones do not.
    const year = DECKS["a table and a chart"];
    const beside = (cell) => slideEdits(["Year | Good", "ROW: Month | Visits", ...upTo(10, (n) => `ROW: ${cell} ${n} | ${n}`), deckLines(year).at(-1)].join("\n"), new Set(), "en", { before: beforeOf([year]), after: "s" });
    const shape = (ops) => ops.map((op) => [op.slide.table?.rows.length ?? 0, Boolean(op.slide.chart)]);
    assert.deepEqual([shape(beside("Day")), shape(beside("Visits of the whole neighbourhood on day"))], [[[10, true]], [[10, false], [0, true]]]);
  });

  it("a deck written anew proposes only what differs", () => {
    const old = [slide("a", "Bees", [], { layout: "title" }), slide("b", "Prices", ["$5"]), slide("c", "Hours", ["9 to 5"], { notes: "n" }), slide("d", "Team", ["Zoé"]), slide("e", "Thanks", ["Bye"])];
    const anew = (list) => deckEdits(old, list).map((op) => [op.op, op.slideId ?? op.afterId, op.slide?.title]);
    const fresh = (title, bullets = ["x"]) => ({ ...slide(`n_${title}`, title, bullets), author: "cocoon" });
    assert.deepEqual(anew(old.map((s) => ({ ...s, id: `n${s.id}`, notes: "" }))), []);
    assert.deepEqual(anew([fresh("Bees", []), fresh("Prices", ["$5"]), fresh("Hours and team", ["9 to 5", "Zoé"]), fresh("Thanks", ["Bye"])]), [["replace_slide", "c", "Hours and team"], ["delete_slide", "d", undefined]]);
    assert.deepEqual(anew([fresh("Bees", []), fresh("Prices", ["$5"]), fresh("Rules"), fresh("Hours", ["9 to 5"]), fresh("Team", ["Zoé"]), fresh("Thanks", ["Bye"]), fresh("Map")]), [["insert_slide", "b", "Rules"], ["insert_slide", "e", "Map"]]);
    const translated = deckEdits(old, ["Abeilles", "Prix", "Heures", "Équipe", "Merci"].map((t, i) => ({ ...old[i], id: `n${i}`, title: t, notes: "" })));
    assert.deepEqual(translated.map((op) => [op.slideId, op.slide.title, op.slide.notes, op.slide.layout]), [["a", "Abeilles", "", "title"], ["b", "Prix", "", "content"], ["c", "Heures", "n", "content"], ["d", "Équipe", "", "content"], ["e", "Merci", "", "content"]]);
  });

  it("a table forgotten in a deck written anew stays with its slide, or it is said that it goes", () => {
    const old = [slide("a", "Bees", ["x"]), slide("b", "Hours", ["y"], { layout: "table", table: hours }), slide("c", "Thanks", ["Bye"])];
    const fresh = (title, more = {}) => ({ ...slide(`n_${title}`, title, ["x"], more), author: "cocoon" });
    const told = (list, without) => { const ops = deckEdits(old, list, without); return [ops.some((op) => op.slide?.table), drawingsGone(old, ops)]; };
    assert.deepEqual(told([fresh("Abeilles"), fresh("Heures"), fresh("Merci")]), [true, []], "slide by slide");
    assert.deepEqual(told([fresh("Hours"), fresh("End")]), [true, []], "the same title");
    assert.deepEqual(told([fresh("All of it"), fresh("Thanks")]), [false, ["Hours"]]);
    assert.deepEqual(told([fresh("Bees"), fresh("Hours"), fresh("Thanks")], true)[0], false, "it was to go");
    assert.deepEqual(told([fresh("Abeilles"), fresh("Heures"), fresh("Merci")], true)[0], false, "it was to go, under another title");
    const other = [slide("a", "Hours", ["y"], { layout: "table", table: hours }), slide("b", "Rules", ["x"]), slide("c", "Thanks", ["Bye"])];
    const fewer = deckEdits(other, [fresh("Our rules"), fresh("Thanks")]);
    assert.deepEqual([fewer.some((op) => op.slide?.table), drawingsGone(other, fewer)], [false, ["Hours"]], "two slides became one: the table is not put under another title");
    assert.deepEqual(told([fresh("When we are open", { layout: "table", table: hours })])[1], [], "on another slide");
  });

  it("tells a request on the whole deck from one on a slide", () => {
    for (const [text, whole] of [
      ["Put it in French, please", true],
      ["Make it 6 slides", true],
      ["Refais toutes les diapos en plus simple", true],
      ["Write the text of every slide in English", true],
      ["Put the whole slide deck in French", true],
      ["Everything on one slide, in French", true],
      ["Put the budget and the dates on the same slide", true],
      ["Add two slides on safety", false],
      ["Put the prices on one slide and leave the rest", false],
      ["Change the date on the second slide", false],
      ["Put slide 4 in French", false],
      ["Take out the last three slides", false],
      ["Mets la troisième diapo en anglais", false],
      ["Les deux dernières diapositives en français", false],
      ["The slide about prices in French", false],
      ["Put the budget slide in French", false],
    ]) assert.equal(wholeDeck(text), whole, text);
    assert.ok(someSlides("Translate this slide to French"));
    assert.ok(!someSlides("Translate these slides to French"));
  });
});
