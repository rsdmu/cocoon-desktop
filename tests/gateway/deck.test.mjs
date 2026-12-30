// The lines a model writes for slides: tables, charts, notes and calculations.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { load } from "./_dist.mjs";

const { DeckReader, asksChart, asksNotes } = await load("gateway/engine/deck.js");
const { holds, partsOf } = await load("gateway/engine/deckRoom.js");
const { countAsked, slideCount } = await load("gateway/engine/deckCount.js");
const { ofGiven, ofItsLine, workedOut } = await load("gateway/engine/deckFigures.js");
const { dollarsIn, numbersIn } = await load("gateway/engine/sheets.js");
const { SAY } = await load("gateway/engine/words.js");

function read(text, { given = "", locale = "en", size = 5, ...options } = {}) {
  const deck = new DeckReader(numbersIn(given), locale, options);
  const slides = [];
  for (let at = 0; at < text.length; at += size) slides.push(...deck.push(text.slice(at, at + size)));
  slides.push(...deck.end());
  return { slides, unsure: deck.unsure, unread: deck.unread, over: deck.over, leftOut: deck.leftOut(), spoken: deck.spoken(slides) };
}

describe("slides as a model writes them", () => {
  it("a title page, points, a table, a chart and what is said", () => {
    const { slides } = read(
      `SLIDE: The bee yard | Meeting of May 4
**SLIDE:** What a visit costs | Prices of 2026
ROW: Group | Price
ROW: School | $12.50
ROW: Family | $30.00
NOTES: The school price
is new this year.
SLIDE 3: Visits by month
CHART: bar | Visits | April = 12 | May = 31 | June = 1,240
- June is the best month
SLIDE: Thank you | See you soon`,
      { given: "April 12, May 31, June 1,240", cover: true },
    );
    assert.deepEqual(slides.map((s) => [s.layout, s.title, s.bullets]), [
      ["title", "The bee yard", ["Meeting of May 4"]],
      ["table", "What a visit costs", ["Prices of 2026"]],
      ["chart", "Visits by month", ["June is the best month"]],
      ["content", "Thank you", ["See you soon"]],
    ]);
    assert.deepEqual(slides[1].table, { headers: ["Group", "Price"], rows: [["School", "$12.50"], ["Family", "$30.00"]] });
    assert.equal(slides[1].notes, "The school price\nis new this year.");
    assert.deepEqual(slides[2].chart, { type: "bar", labels: ["April", "May", "June"], series: [{ name: "Visits", values: [12, 31, 1240] }] });
  });

  it("a table, a chart and notes on the line of the slide are what they are, not points", () => {
    const { slides } = read("SLIDE: Rates | Since May | ROW: Boat | Hour\nROW: Canoe | $18\nROW: Kayak | $22 | NOTES: Life vests are lent.\nSLIDE: Rentals | CHART: bar | Rentals | May = 14 | June = 33", { given: "14 33" });
    assert.deepEqual([slides[0].bullets, slides[0].table, slides[0].notes], [["Since May"], { headers: ["Boat", "Hour"], rows: [["Canoe", "$18"], ["Kayak", "$22"]] }, "Life vests are lent."]);
    assert.deepEqual([slides[1].bullets, slides[1].chart.labels], [[], ["May", "June"]]);
    const all = read("SLIDE: Tarifs | ROW: Embarcation | Avant | Maintenant | Canot = 16 $ = 18 $ | Kayak = 22 $", { locale: "fr" }).slides[0];
    assert.deepEqual([all.bullets, all.table], [[], { headers: ["Embarcation", "Avant", "Maintenant"], rows: [["Canot", "16\u00a0$", "18\u00a0$"], ["Kayak", "22\u00a0$", ""]] }]);
    // What only looks like one of these words stays a point.
    const points = read("SLIDE: Joindre l’école | Ligne : 418 555-0100 | Notes : à l’accueil | Rangée: B | a = b", { locale: "fr" }).slides[0];
    assert.deepEqual(points.bullets, ["Ligne\u00a0: 418\u00a0555-0100", "Notes\u00a0: à l’accueil", "Rangée: B", "a = b"]);
    assert.deepEqual(read("SLIDE: Rule | ROW: Area | x = y | z").slides[0].bullets, ["Area : x = y : z"]);
  });

  it("a table without its corner keeps its columns when a bar ends that row only", () => {
    const { slides } = read("SLIDE: Shifts\nROW: | Mon | Tue |\nROW: 8 h | Ann | Bo\nROW: 9 h | Cy | Di");
    assert.deepEqual(slides[0].table, { headers: ["", "Mon", "Tue"], rows: [["8 h", "Ann", "Bo"], ["9 h", "Cy", "Di"]] });
  });

  it("what is said on a slide after the deck finds its slide by the lines written; « Slide 1 » on a slide is a point", () => {
    const { slides, spoken } = read("SLIDE:\nSLIDE: Bees | Two hives\nSLIDE: Honey | 12 jars\n\nSlide 3\n- Show a jar");
    assert.deepEqual([slides.map((s) => s.title), spoken.map((op) => [op.slide.title, op.slide.notes])], [["Bees", "Honey"], [["Honey", "Show a jar"]]]);
    assert.deepEqual(read("SLIDE: Order\nSlide 1\n- Blue").slides[0].bullets, ["Slide 1", "Blue"]);
    assert.deepEqual(read("SLIDE: Order | Point: blue first | Point : green").slides[0].bullets, ["Blue first", "Point : green"]);
  });

  it("a long table stays beside a chart of its first half, and a title page gives its points a slide of their own", () => {
    const rows = (n, one) => Array.from({ length: n }, (_, i) => one(i + 1)).join("");
    const letter = (n) => String.fromCharCode(64 + n);
    const { slides } = read(`SLIDE: Prices\nROW: Tool | Price${rows(20, (n) => `\nROW: Tool ${letter(n)} | ${100 + n}`)}\nCHART: bar | Price${rows(10, (n) => ` | Tool ${letter(n)} = ${100 + n}`)}`, { given: Array.from({ length: 20 }, (_, i) => 101 + i).join(" "), split: true });
    assert.equal(slides.flatMap((s) => s.table?.rows ?? []).length, 20);
    const cover = read(`SLIDE: The shed | Our tools\nROW: Tools of the shed | Price${rows(20, (n) => `\nROW: Tool ${n} | $${n}`)}`, { cover: true, split: true }).slides;
    assert.deepEqual(cover.map((s) => s.title), ["The shed", "Tools of the shed", "Tools of the shed (continued)"]);
  });

  it("a line that says it is a point is one", () => {
    const { slides } = read("SLIDE: The canoe club | POINT: Since 1987\nPOINT: Two docks | one ramp\nROW: Boat | Hour\nROW: Canoe | $18\nPUCE: Life vests are lent\n\nSLIDE: Joindre le club\nPoint : un seul numéro");
    assert.deepEqual(slides.map((s) => s.bullets), [["Since 1987", "Two docks / one ramp", "Life vests are lent"], ["Point\u00a0: un seul numéro"]]);
    assert.deepEqual(slides[0].table.rows, [["Canoe", "$18"]]);
    assert.deepEqual(read("SLIDE: Joindre le club | Point : un seul numéro").slides[0].bullets, ["Point\u00a0: un seul numéro"]);
    assert.deepEqual(read("SLIDE: The vote | One | POINTS: Four for, one against\nPOINTS: Two thirds must say yes\nPUCES: Rien d’autre").slides[0].bullets, ["One", "Four for, one against", "Two thirds must say yes", "Rien d’autre"]);
    assert.deepEqual(read("SLIDE: The match | POINTS: 42", { given: "42" }).slides[0].bullets, ["POINTS: 42"], "a score");
  });

  it("what stands right under a slide or its chart, or after the values of the chart, belongs to the slide", () => {
    const { slides } = read("SLIDE: Our hives | CHART: bar | Hives | 2024 = 12 | 2025 = 18 | Up by {=(18-12)/12*100}% | Two were given\n| Three beekeepers | One new shed\nBring a hat.\n\nSLIDE: Honey\nSold at the gate.\n```\n\nI kept the last slide short.", { given: "12 18" });
    assert.deepEqual([slides[0].chart.series, slides[0].bullets], [[{ name: "Hives", values: [12, 18] }], ["Three beekeepers", "One new shed", "Bring a hat.", "Up by 50%"]], "four points beside a chart");
    assert.deepEqual(slides[1].bullets, ["Sold at the gate."], "not the last words of the model");
    const after = read("SLIDE: Our hives\nCHART: bar | Hives | 2024 = 12 | 2025 = 18 | Up by {=(18-12)/12*100}%").slides[0];
    assert.deepEqual([after.chart.series[0].name, after.bullets], ["Hives", ["Up by 50%"]]);
    assert.equal(read("SLIDE: Our hives\nCHART: bar | 2024 = 12 | Hives | 2025 = 18").slides[0].chart.series[0].name, "Hives", "a name may stand among the values");
    assert.equal(read("SLIDE: Our hives\nCHART: bar | 2024 = 12 | 2025 = 18 | Hives").slides[0].chart.series[0].name, "Hives", "or after them, when none stands before");
    assert.deepEqual(read("SLIDE: Hives | Two\n## Slide 2\nSLIDE: Honey\n1. Sold here\n2. In jars\n```markdown").slides.map((s) => s.bullets), [["Two"], ["Sold here", "In jars"]]);
  });

  it("a table or a chart right above the next slide is for that slide, when empty lines part the slides", () => {
    const shape = (text) => read(text).slides.map((s) => [s.title, s.table?.rows.length ?? 0, s.chart?.labels.length ?? 0]);
    const rows = "ROW: Boat | Hour\nROW: Canoe | $18";
    const chart = "CHART: bar | Boats | 2024 = 3 | 2025 = 5";
    assert.deepEqual(shape(`SLIDE: A | x\n\nSLIDE: B | y\n\n${rows}\nSLIDE: C | z\n\n${chart}\nSLIDE: D | w`), [["A", 0, 0], ["B", 0, 0], ["C", 1, 0], ["D", 0, 2]]);
    assert.deepEqual(shape(`SLIDE: A | x\n\nSLIDE: B | y\n\n${rows}\n\nSLIDE: C | z`), [["A", 0, 0], ["B", 1, 0], ["C", 0, 0]], "an empty line on both sides");
    assert.deepEqual(shape(`SLIDE: A | x\n\nSLIDE: B | y\n\n${chart}\nSLIDE: C | z`), [["A", 0, 0], ["B", 0, 0], ["C", 0, 2]], "and from the one above it goes");
    assert.deepEqual(shape(`Here they are.\n\nSLIDE: A | x\n\n${rows}\nSLIDE: B | y`), [["A", 1, 0], ["B", 0, 0]], "the first slide always comes after something");
    assert.deepEqual(shape(`SLIDE: A | x\n\n${rows}\nSLIDE: B | y\n\n${chart}\nSLIDE: C | z`), [["A", 1, 0], ["B", 0, 2], ["C", 0, 0]], "no empty line between slides");
    assert.deepEqual(shape(`SLIDE: A | x\n\nSLIDE: B | y\n${rows}\nSLIDE: C | z`), [["A", 0, 0], ["B", 1, 0], ["C", 0, 0]], "right under its own slide");
    assert.deepEqual(shape(`SLIDE: A | x\n\nSLIDE: B | y\n${chart}\n\nPOINT: one more\n${rows}\nSLIDE: C | z`), [["A", 0, 0], ["B", 1, 0], ["C", 0, 0]], "the slide went on");
  });

  it("a table of words on one line, a second one under it, and a remark at its end", () => {
    const slide = (rows) => read(`SLIDE: The fair\n${rows}`).slides[0];
    const jobs = slide("ROW: Who | Brings what | When they come | Ann | Two apple pies | Before the doors open | Bo | A big kettle | As soon as he can | Cleo | Paper cups | After the first show");
    assert.deepEqual([jobs.table.headers, jobs.table.rows.length, jobs.table.rows[2]], [["Who", "Brings what", "When they come"], 3, ["Cleo", "Paper cups", "After the first show"]]);
    assert.deepEqual(slide("ROW: Age | Fee | Note | Adult | $8 | | Child | $3 | | Baby | None |").table.rows, [["Adult", "$8", ""], ["Child", "$3", ""], ["Baby", "None", ""]]);
    assert.deepEqual(slide("ROW: Row | Plant | B to F | Tomato | G to K | Potato | L to P | Onions").table.rows, [["B to F", "Tomato"], ["G to K", "Potato"], ["L to P", "Onions"]]);
    assert.deepEqual(slide("ROW: Boat | Price | Raft | $900 | Tern | None | Gull | $750 | Skua | $620").table.rows[1], ["Tern", "None"]);
    assert.deepEqual(slide("ROW: Month | Gifts | Note | May | 40 | The slowest of them all by far this year | June | 55 | | July | 61 | Fair").table.rows[1], ["June", "55", ""]);
    assert.equal(slide("ROW: 2023 | 310 | 2024 | 295 | 2025 | 280").table, undefined, "a year is no title");
    const mixed = slide("ROW: Subject | What we do | Rain | The whole fair moves to the school gym | Parking behind the church only | Dogs | Not in the tent | Everybody helps to fold the chairs at four");
    assert.equal(mixed.table, undefined, "the columns do not hold");
    assert.equal(slide("ROW: Subject | What we do | Rain | 3 tents stand ready in the yard of the school | Dogs stay outside with their owners | No | Cars | Behind the church, never on the grass | Children go home with the person who brought them | 9 pm | Food | Free | Lost things are kept at the office for one month | Yes").table, undefined, "a figure, then words, in one column");
    assert.deepEqual(slide("ROW: Your street is | You carry | Elm to Oak | Chairs | Pine to Fir | Plates | Ash to Yew | Cups").table.rows, [["Elm to Oak", "Chairs"], ["Pine to Fir", "Plates"], ["Ash to Yew", "Cups"]]);
    assert.equal(slide("ROW: Your row is | You leave by | B to F | Kitchen | G to K | Garden | L to P | Terrace").table.rows.length, 3, "words of one length, but not of one number");
    const two = slide("ROW: Who | Brings | Ann | Two apple pies | Bo | A big kettle | Cleo | Some paper cups\nROW: Day | Open from | Saturday | nine to five | Sunday | ten to four");
    assert.deepEqual([two.table.rows.length, two.bullets], [3, ["Saturday : nine to five", "Sunday : ten to four"]]);
    assert.equal(slide("ROW: Who | Brings | Ann | Two apple pies | Bo | A big kettle\nROW: Cleo | Some paper cups | early | in blue").table.rows.length, 1, "the second line is no table");
    assert.equal(slide("ROW: Item | Qty | Price | Sum\nROW: Tea | 2\nROW: All | 1 | $6").table.headers.length, 4);
    assert.deepEqual(slide("ROW: Canoes\nROW: Two boats | for ten people").bullets, ["Canoes", "Two boats : for ten people"]);
    const named = slide("ROW: Canoes | |\nROW: Boat | Price\nROW: Raft | $90\nROW: Tern | $75");
    assert.deepEqual([named.table.headers, named.bullets], [["Boat", "Price"], ["Canoes"]]);
    assert.deepEqual(slide("ROW: Tent | Price\nROW: Small | $40 | One night only here\nROW: Large | $75 | Two nights only here").table.rows[1], ["Large", "$75", "Two nights only here"]);
    const last = (cell) => slide(`ROW: Tent | Price\nROW: Small | $40\nROW: Large | $75 | ${cell}`);
    assert.deepEqual([last("Prices are for two days.").table.headers.length, last("Prices are for two days.").bullets], [2, ["Prices are for two days."]]);
    for (const cell of ["$60 without the floor", "New"]) assert.equal(last(cell).table.headers.length, 3, cell);
  });

  it("what comes from dollars is in dollars, and a share is out of a hundred", () => {
    const words = "$40 a seat, $300 for the tent, 12 seats, 60 people, 60 $ each";
    const said = (point, locale = "en") => {
      const deck = new DeckReader(numbersIn(words), locale, { cover: true, dollars: dollarsIn(words) });
      return [...deck.push(`SLIDE: ${locale === "fr" ? "La fête du village" : "The fair"} | ${point} | Bring $5\n`), ...deck.end()][0].bullets[0];
    };
    assert.deepEqual(["Seats bring {=40*12} a day", "All of it: {=40*12+300}", "{=300/12} a seat", "{=300/8} a table", "It costs {=40*12} dollars", "It costs ${=40*12}"].map((p) => said(p)), ["Seats bring $480 a day", "All of it: $780", "$25 a seat", "$37.50 a table", "It costs 480 dollars", "It costs $480"]);
    assert.equal(said("Total : {=40*12*5}", "fr").replace(/\s/g, " "), "Total : 2 400 $");
    assert.deepEqual(["{=300/40} seats pay the tent", "{=60*2} shoes", "{=600/40} seats", "{=40*2}% off", "{=40*12+60} in all", "{=40*300} of nothing", "{=(40+300)*2} at most", "{=12+60} chairs"].map((p) => said(p)), ["7.5 seats pay the tent", "120 shoes", "15 seats", "80% off", "540 in all", "12,000 of nothing", "680 at most", "72 chairs"]);
    assert.deepEqual(["Up by {=60/48-1}*100%", "Up by {=60/48-1}%", "{=12/60} % came", "{=12/60*100}% came", "Up by {=2+3}%"].map((p) => said(p)), ["Up by 25%", "Up by 25%", "20 % came", "20% came", "Up by 5%"]);
  });

  it("what has no room on its slide gets the next one, unless the person said how many", () => {
    const text = "SLIDE: Our camp | Since 1987 | On the lake\n\nCHART: bar | Campers | 2024 = 31 | 2025 = 44\n\nROW: Week | Theme\nROW: First | Boats\nROW: Second | Stars\n\nROW: Group | Age | Fee\nROW: Otters | 7 | $90\nROW: Loons | 9 | $95\n\n"
      + "SLIDE: Rules | Life vests on | No phones | Lights out at ten | Tell us about allergies | Never swim alone | Stay on the trail\nROW: Bell | Meaning\nROW: One | Lunch\nROW: Two | Meeting\nROW: Three | Fire\nROW: Four | Bed\nROW: Five | Rain\nNOTES: Read them aloud.\nSLIDE: Bye | Thanks\n";
    const seen = (options) => read(text, { given: "31 44", cover: true, ...options }).slides.map((s) => [s.title, s.layout, s.bullets.length, s.table?.headers.join() ?? s.chart?.labels.join() ?? ""]);
    assert.deepEqual(seen({ split: true }), [
      ["Our camp", "title", 2, ""], ["First, Second", "table", 0, "Week,Theme"], ["Campers", "chart", 0, "2024,2025"], ["Otters, Loons", "table", 0, "Group,Age,Fee"],
      ["Rules", "content", 6, ""], ["Rules (continued)", "table", 0, "Bell,Meaning"], ["Bye", "content", 1, ""],
    ]);
    assert.deepEqual(read(text, { split: true, notes: true }).slides.map((s) => s.notes).filter(Boolean), ["Read them aloud."], "the notes stay with the points");
    assert.deepEqual(seen({}).map((s) => s.slice(0, 3)), [["Our camp", "table", 2], ["Rules", "table", 5], ["Bye", "content", 1]]);
    assert.equal(new Set(read(text, { split: true }).slides.map((s) => s.id)).size, 6);
    const short = read("SLIDE: Horaire du quai | Un | Deux | Trois | Quatre | Cinq\nROW: Jour | Heure\nROW: Lundi | 9 h\n\nROW: Bateau | Prix\nROW: Canot | 16 $\n", { locale: "en", split: true }).slides;
    assert.deepEqual(short.map((s) => [s.title, s.bullets.length, s.layout]), [["Horaire du quai", 5, "table"], ["Horaire du quai (suite)", 0, "table"]], "five points and a short table have room");
    assert.deepEqual(seen({ split: true, chart: true }).length, 7, "a chart that was asked for takes the place of no table");
    const long = read("SLIDE: Our camp | One | Two | Three\nROW: Who | What\nROW: The people who come on the first day | Tents\nROW: The people who come on the last day | Brooms", { cover: true, split: true }).slides;
    assert.deepEqual(long.map((s) => s.title), ["Our camp", "Our camp (continued)"], "a name that is too long");
    const lines = read("SLIDE: The fair\nROW: Who | Brings | Ann | Two apple pies | Bo | A big kettle | Cleo | Some paper cups\nROW: Day | Open from | Saturday | nine to five | Sunday | ten to four", { split: true }).slides;
    assert.deepEqual(lines.map((s) => [s.table.headers.join(), s.table.rows.length, s.bullets.length]), [["Who,Brings", 3, 0], ["Day,Open from", 2, 0]], "two tables, a line each");
    const drawn = read("SLIDE: Hives | a | b | c | d | e\nCHART: bar | Hives | 2024 = 12 | 2025 = 18", { given: "12 18", split: true }).slides;
    assert.deepEqual(drawn.map((s) => [s.layout, s.bullets.length]), [["content", 5], ["chart", 0]]);
  });

  it("a long table goes on, on the next slide; without one more, what is left out is known", () => {
    const rows = Array.from({ length: 20 }, (_, i) => `ROW: Tool ${i + 1} | $${i + 1}`).join("\n");
    const text = `SLIDE: Our tools\nROW: Tool | Price\n${rows}`;
    const sizes = (slides) => slides.map((s) => [s.title, s.table.headers.join(), s.table.rows.length, s.table.rows[0][0]]);
    assert.deepEqual(sizes(read(text, { split: true }).slides), [["Our tools", "Tool,Price", 10, "Tool 1"], ["Our tools (continued)", "Tool,Price", 10, "Tool 11"]]);
    const { slides, over } = read(text);
    assert.deepEqual([sizes(slides), sizes(over.map((o) => o.slide)), over[0].after === slides[0].id], [[["Our tools", "Tool,Price", 13, "Tool 1"]], [["Our tools (continued)", "Tool,Price", 7, "Tool 14"]], true]);
    assert.equal(over[0].rest, slides[0].id);
    const lent = "Lent for one week at a time, to be brought back dry and clean, and paid for when it is lost or broken by the person who took it";
    const tall = (count, before = "") => read(`SLIDE: Our tools${before}\nROW: Tool | Rule\n${Array.from({ length: count }, (_, i) => `ROW: Tool ${i + 1} | ${lent}`).join("\n")}`, { split: true }).slides.map((s) => [s.bullets.length, s.table?.rows.length ?? 0]);
    assert.deepEqual([tall(8), tall(9)], [[[0, 8]], [[0, 5], [0, 4]]], "rows of two lines take the place of more");
    assert.deepEqual([tall(6, " | One | Two"), tall(7, " | One | Two")], [[[2, 6]], [[2, 0], [0, 7]]], "and the points above take theirs");
    const wordy = read(`SLIDE: The tools of the shed and their prices | One | Two | Three\nROW: Tool | Price\n${rows.split("\n").slice(0, 13).join("\n")}`, { split: true }).slides;
    assert.deepEqual(wordy.map((s) => s.table?.rows.length ?? 0), [7, 6], "« (continued) » would take the title to a second line: two slides, not three");
    const mixed = read(`SLIDE: Our tools\nROW: Tool | Rule\n${Array.from({ length: 19 }, (_, i) => `ROW: Tool ${i + 1} | ${i < 2 ? `${lent}, ${lent}, ${lent}` : "None"}`).join("\n")}`, { split: true }).slides;
    assert.deepEqual(mixed.map((s) => s.table.rows.length), [6, 13], "about as long as one another, unless that takes one slide more");
    const huge = read(`SLIDE: Our tools\nROW: Tool | Rule\nROW: Rope | ${Array(12).fill(lent).join(", ")}`, { split: true }).slides;
    assert.deepEqual(huge.map((s) => s.layout), ["table"], "a row taller than a slide has one, and no empty slide before it");
    const named = read(`SLIDE: The shed\nROW: Tools of the shed | Price\n${rows}`, { split: true, cover: true }).slides;
    assert.deepEqual(named.map((s) => s.title), ["The shed", "Tools of the shed (continued)"]);
    // A slide after the title page is named after its rows, unless that name takes the height of one of them.
    const byRows = (count) => read(`SLIDE: The shed | Our tools\nROW: Tool | Price\n${Array.from({ length: count }, (_, i) => `ROW: A${i + 1} | $${i}`).join("\n")}`, { split: true, cover: true }).slides.map((s) => [s.title, s.table?.rows.length]);
    assert.deepEqual([byRows(3)[1], byRows(11)[1], byRows(12)[1]], [["A1, A2, A3", 3], ["A1, A2, A3, A4, A5, A6, A7, A8, A9, A10, A11", 11], ["The shed (continued)", 12]]);
    const points = `SLIDE: Rules | ${Array.from({ length: 11 }, (_, i) => `Rule ${i + 1}`).join(" | ")}`;
    assert.deepEqual(read(points, { split: true }).slides.map((s) => [s.title, s.bullets.length]), [["Rules", 6], ["Rules (continued)", 5]]);
    assert.deepEqual([read(points).slides[0].bullets.length, read(points).over[0].slide.bullets], [8, ["Rule 9", "Rule 10", "Rule 11"]]);
    const months = `SLIDE: Days\nCHART: line | Visits | ${Array.from({ length: 31 }, (_, i) => `${i + 1} = ${i}`).join(" | ")}`;
    assert.equal(read(months).slides[0].chart.labels.length, 31);
  });

  it("a table has the rows that are drawn on its slide, under points, beside a chart, and under a long title", () => {
    const most = (cell, count, chart, title = "Our tools") => {
      const rows = Array.from({ length: 30 }, () => [cell, cell]);
      const points = Array(count).fill("One line");
      return rows.findIndex((_, i) => !holds({ headers: rows[0], rows: rows.slice(0, i + 1) }, { title, points, chart })) + 1;
    };
    // Measured where a slide is drawn, on a telephone: the row of titles counts.
    const [one, two, half] = ["Rope", "A rope of ten metres, to be brought back dry and clean, and coiled as it was found", "A rope of ten metres, to be brought back dry"];
    const each = (cell, chart) => [0, 1, 2, 3].map((count) => most(cell, count, chart));
    assert.deepEqual([each(one, false), each(two, false)], [[14, 12, 11, 10], [9, 7, 7, 6]]);
    assert.deepEqual([each(one, true), each(half, true)], [[14, 11, 10, 9], [9, 7, 6, 5]]);
    const long = "What each of our tools costs for one week in 2026";
    assert.deepEqual([most(one, 0, false, long), most(one, 2, false, long)], [12, 10]);
    const table = { headers: ["Tool"], rows: Array.from({ length: 24 }, (_, i) => [`Tool ${i}`]) };
    const sizes = (titles) => partsOf(table, false, titles).map((part) => part.rows.length);
    assert.deepEqual([sizes(["Tools", "Tools (continued)"]), sizes(["Tools", long]), sizes([long, "Tools"])], [[13, 11], [13, 11], [11, 13]]);
  });

  it("a second table or a chart without a slide of its own is not lost either", () => {
    const text = "SLIDE: Camp\nROW: Week | Theme\nROW: First | Boats\nROW: Second | Stars\n\nROW: Group | Age | Fee\nROW: Otters | 7 | $90\nROW: Loons | 9 | $95\nCHART: bar | Campers | 2024 = 31 | 2025 = 44";
    const { slides, over } = read(text, { given: "31 44" });
    assert.deepEqual(slides.map((s) => s.table.headers.join()), ["Week,Theme"]);
    assert.deepEqual(over.map(({ slide }) => slide.table?.headers.join() ?? slide.chart.labels.join()), ["2024,2025", "Group,Age,Fee"]);
    assert.deepEqual(over.map(({ after }) => after), [slides[0].id, over[0].slide.id], "one after the other");
    const asked = read(text, { given: "31 44", chart: true });
    assert.deepEqual([asked.slides[0].layout, asked.over.map((o) => o.slide.layout)], ["chart", ["table", "table"]], "the chart was asked for");
  });

  it("a chart on the line of the slide is one without the word, and a pie does not hold its own total", () => {
    const chart = (text) => read(`SLIDE: The boats | ${text}`, { given: "18 22 40" }).slides[0];
    const { bullets, chart: drawn } = chart("Since May | pie | Canoe = 18 | Raft = 22 | Total = 40");
    assert.deepEqual([bullets, drawn], [["Since May"], { type: "pie", labels: ["Canoe", "Raft"], series: [{ name: "The boats", values: [18, 22] }] }]);
    assert.deepEqual(chart("bar | Fee | Canoe = 18 | All = 40").chart.labels, ["Canoe", "All"]);
    assert.deepEqual(chart("Bar | Open late | Tea = 2").bullets, ["Bar", "Open late", "Tea = 2"], "one value is no chart");
    assert.deepEqual(read("SLIDE: Fees\nCHART: bar | Fee | Canoe = 18 | Total = 40").slides[0].chart.labels, ["Canoe", "Total"]);
  });

  it("a second table on one line is one, after an empty line", () => {
    const text = "SLIDE: The dock\n\nROW: Boat | Fee | Seats | ROW: Canoe | $18 | 2 | ROW: Raft | $22 | 4\n\nROW: Day | Hours | ROW: Monday | 9 to 1 | ROW: Friday | 5 to 8";
    assert.deepEqual(read(text, { split: true }).slides.map((s) => s.table.rows.length), [2, 2]);
  });

  it("what is written for the person who speaks, slide by slide after the deck, is no point", () => {
    const deck = "SLIDE: The dock\n\nSLIDE: Fees | Canoe $18\n\nSLIDE: Hours | From 9 to 5\n\nNotes for you\n\n";
    const { slides, spoken } = read(`${deck}Slide 2\n- Say the price twice.\n- Then wait.\n\nSlide 3:\nLook at the clock.\n\nSlide 1\nBreathe.`);
    assert.deepEqual(slides.map((s) => s.bullets.length), [0, 1, 1]);
    assert.deepEqual(spoken.map((op) => [op.slide.title, op.slide.notes]), [["The dock", "Breathe."], ["Fees", "Say the price twice.\nThen wait."], ["Hours", "Look at the clock."]]);
    const more = read("SLIDE: The dock\n\nSLIDE: Fees | Canoe $18\n\nSlide 4\n- The hours\n- From 9 to 5").slides;
    assert.deepEqual(more.at(-1).bullets, ["Canoe $18", "The hours", "From 9 to 5"], "a slide that is not there yet has no notes");
    assert.deepEqual(read("SLIDE: Two ways | One\n\nSlide 1\n\nSLIDE: More | Two").slides.map((s) => s.bullets), [["One"], ["Two"]]);
  });

  it("the line of a table that its chart leaves out is known, a total is not", () => {
    const text = (chart) => `SLIDE: Costs\nROW: Item | Cost\nROW: Rope | $5\nROW: Paint | $9\nROW: Nails | $2\nROW: Brushes | free\nROW: Total | $16\nSLIDE: In a chart\nCHART: bar | Cost | ${chart}`;
    assert.deepEqual(read(text("Rope = 5 | Paint = 9"), { split: true }).leftOut, ["Cost (Nails)"]);
    assert.deepEqual(read(text("Rope = 5 | Paint = 9 | Nails = 2"), { split: true }).leftOut, []);
    assert.deepEqual(read(text("May = 5 | June = 9"), { split: true }).leftOut, [], "another table");
  });

  it("an empty cell keeps its place, the bars around a row are no cells", () => {
    const table = (rows) => { const { headers, rows: all } = read(`SLIDE: Week\n${rows}`, { split: true }).slides[0].table; return [headers, ...all].map((row) => row.join(";")); };
    const week = [";Mon;Tue", "8 h;Ann;", "9 h;;Bo"];
    assert.deepEqual(table("ROW:  | Mon | Tue\nROW: 8 h | Ann | \nROW: 9 h |  | Bo"), week);
    assert.deepEqual(table("|  | Mon | Tue |\n|---|---|---|\n| 8 h | Ann |  |\n| 9 h |  | Bo |"), week);
    assert.deepEqual(table("ROW: |  | Mon | Tue |\nROW: 8 h | Ann | \nROW: 9 h |  | Bo"), week, "bars around the titles only");
    assert.deepEqual(table("ROW: | Mon | Tue\nROW: 8 h | Ann\nROW: 9 h |  | Bo"), week, "a cell that is not written at all");
    assert.deepEqual(table("ROW: Day | Who | \nROW: Mon | Ann | \nROW: Tue | Bo | "), ["Day;Who", "Mon;Ann", "Tue;Bo"], "a bar at every end");
    assert.deepEqual(table("ROW: Day | Who\nROW: Mon | Ann |\nROW: Tue | Bo"), ["Day;Who", "Mon;Ann", "Tue;Bo"], "a bar at one end");
    assert.deepEqual(table("ROW: Day | Who | Sign here\nROW: Mon | Ann | \nROW: Tue | Bo | "), ["Day;Who;Sign here", "Mon;Ann;", "Tue;Bo;"], "a column to fill in");
    assert.deepEqual(table("ROW:  | Mon | Tue | Wed | Thu | Fri | Sat | Sun\nROW: 8 h | a | b | c | d | e | f | g"), [";Mon;Tue;Wed;Thu;Fri;Sat;Sun", "8 h;a;b;c;d;e;f;g"]);
    assert.deepEqual(table("ROW: Day | Who\nROW: Mon | Ann\nROW: Tue | Bo | 3 | 4 | 5 | 6 | 7 | 8 | 9").at(-1), "Tue;Bo;3;4;5;6 / 7 / 8 / 9", "one row too long");
  });

  it("an empty line inside a table does not part it", () => {
    const tables = (rows) => read(`SLIDE: Stock of the shop\n${rows}`, { split: true }).slides.map((s) => s.table.rows.length);
    assert.deepEqual(tables("ROW: Item | Qty\n\nROW: Tea | 2\nROW: Milk | 4"), [2], "titles alone");
    assert.deepEqual(tables("ROW: Item | Qty\nROW: Tea | 2\n\nROW: 3 pots | 4\nROW: Milk | 5"), [3], "a figure is no title");
    assert.deepEqual(tables("ROW: Item | Shelf\nROW: Tea | Top\n\nROW: Milk | Low\nROW: Rice | Low"), [3], "words like those above");
    assert.deepEqual(tables("ROW: Item | Shelf\nROW: Tea | Top\n\nROW: Milk | Low"), [2], "one row more");
    assert.deepEqual(tables("ROW: Item | Shelf\nROW: Tea | Top\n\nROW: Milk | Low | New"), [2], "one row, a cell too many");
    assert.deepEqual(tables("ROW: Item | Qty\n\nROW: Tea | None\nROW: Milk | 4"), [2], "titles alone, then words");
    assert.deepEqual(tables("ROW: Item | Shelf\nROW: Tea | Top\n\nROW: Item | Qty\nROW: Tea | 2"), [1, 1], "titles over figures");
    assert.deepEqual(tables("ROW: Item | Shelf\nROW: Tea | Top\n\nROW: Who | Day | Place\nROW: Ann | Monday | Dock"), [1, 1], "other columns");
  });

  it("the number of a part is no amount, and an arrow between equal figures is one only after a calculation", () => {
    const { table, bullets } = read("SLIDE: Parts | Ratio 3 → 3\nROW: Part | Weight\nROW: 10025 | 1250.5\nROW: 88.5 | 900").slides[0];
    assert.deepEqual([bullets, table.rows.map((r) => r[0])], [["Ratio 3 → 3"], ["10025", "88.5"]]);
  });

  it("the figures of a column are written alike, in the language of the slide", () => {
    const rows = (text, locale) => read(text, { locale }).slides[0].table.rows.map((r) => r.slice(1).map((c) => c.replace(/[\u00a0\u202f]/g, " ")));
    const list = "ROW: Équipe | Coureurs | Ramassé ($) | Année\nROW: Les Loutres | 12 | 3127 | 2024\nROW: Les Huards | 9 | 2468.5 | 2025\nROW: Les Geais | 7 | — | 2025";
    assert.deepEqual(rows(`SLIDE: Les équipes de la course\n${list}`, "en"), [["12", "3 127,00", "2024"], ["9", "2 468,50", "2025"], ["7", "—", "2025"]]);
    assert.deepEqual(rows("SLIDE: The teams of the race\nROW: Team | Raised ($) | Km | People\nROW: Otters | 3127 | 4.5 | 12500\nROW: Loons | 940 | 12 | 900", "fr"), [["3,127", "4.5", "12,500"], ["940", "12.0", "900"]]);
    assert.deepEqual(rows("SLIDE: The teams\nROW: Team | Raised\nROW: Otters | 3127.5\nROW: Loons | about 900", "en"), [["3127.5"], ["about 900"]], "a column with words stays");
    const said = read("SLIDE: Les coûts de la fête | Total : {=1200+800} $ | Reste {=2000*1.5}", { locale: "en" }).slides[0].bullets.map((b) => b.replace(/[\u00a0\u202f]/g, " "));
    assert.deepEqual(said, ["Total : 2 000 $", "Reste 3 000"], "a French deck asked for in English");
    assert.equal(workedOut("${=1200+800}", "fr"), "$2,000");
    assert.deepEqual(["$38148 given", "$38148.5 given", "38148 $ remis", "38148,50 $ remis", "$1,200 and 12 000 $", "$950", "call 5551234", "1999 to 2 000 $"].map((t) => workedOut(t, "en").replace(/[\u00a0\u202f]/g, " ")),
      ["$38,148 given", "$38,148.50 given", "38 148 $ remis", "38 148,50 $ remis", "$1,200 and 12 000 $", "$950", "call 5551234", "1999 to 2 000 $"]);
    assert.deepEqual(rows("SLIDE: The teams\nROW: Team | Visits | Order no | Since | Seats\nROW: Otters | 1263 | 41012 | 1998 | 1950\nROW: Loons | 905 | 41013 | 2004 | 2010", "en"), [["1,263", "41012", "1998", "1950"], ["905", "41013", "2004", "2010"]]);
  });

  it("two charts and no SLIDE between them get a slide each, when one more is allowed", () => {
    const text = "SLIDE: The bee yard | Meeting of May 4\nCHART: bar | hives per yard | North = 12 | South = 31\nROW: Yard | Keeper\nROW: North | Ines\nROW: South | Omar\nCHART: line | jars sold | May = 40 | June = 65\nSLIDE: Next | Paint the hives";
    const given = "12 31 40 65";
    const { slides } = read(text, { given, cover: true, split: true });
    assert.deepEqual(slides.map((s) => [s.title, s.layout]), [["The bee yard", "title"], ["North, South", "table"], ["Hives per yard", "chart"], ["Jars sold", "chart"], ["Next", "content"]]);
    for (const said of [text, text.replace(/\nROW.*/g, "")]) assert.equal(read(said, { given, cover: true }).slides.length, 2, "the number of slides was said");
  });
  it("a result of given figures is known from there on, and in dollars when they are", () => {
    const text = (wage) => `SLIDE: The year | Fees {=30*85} $ | Left: {=2550-${wage}} $\nSLIDE: The fund\nCHART: bar | Fund | Now = 4000 | After = {=4000-${2550 - wage}}`;
    assert.deepEqual(read(text(900), { given: "30 members, 85 $, wages 900 $, fund 4000 $" }).unsure, []);
    assert.deepEqual(read(text(977), { given: "30 members, 85 $, wages 900 $, fund 4000 $" }).unsure, ["After = 2,427"], "one made up is not");
    const words = "We earn $5000 and pay back $250 a month";
    const paid = (sum) => read(`SLIDE: The loan\nROW: What | How much\nROW: A year | {=250*12}\nROW: Earned | {=5000/${sum}} times\nROW: Visits | {=12*4}\nROW: Two years | {=48*2}`, { given: words, dollars: dollarsIn(words) }).slides[0].table.rows.map((r) => r[1]);
    assert.deepEqual(paid("3000"), ["$3,000", "1.67 times", "48", "96"]);
  });
  it("where a table stands is said to nobody, and what a row or a chart is may be said", () => {
    const { slides } = read("SLIDE: Pay | ROW below.\nROW: Who | When\nROW: Omar | Friday\nSLIDE: Paye | LIGNES ci-dessous | Vendredi\nSLIDE: Seats | Row below the band | CHART of the bay | ROWS A to D | ROWS above the gate");
    assert.deepEqual(slides.map((s) => s.bullets), [[], ["Vendredi"], ["Row below the band", "CHART of the bay", "ROWS A to D", "ROWS above the gate"]]);
    assert.deepEqual(read("SLIDE: Pay | CHART below shows the pay of each | GRAPHIQUE ci-dessous donne la paie | CHART below shows 3 of 9 boats").slides[0].bullets, ["CHART below shows 3 of 9 boats"]);
  });
  it("amounts have their cents, and one figure is not said twice", () => {
    const shown = (text, locale) => workedOut(text, locale).replace(/[\u00a0\u202f]/g, " ");
    assert.deepEqual(["Reste 890,5 $", "Reste 890,50 $", "12,5 % des 8 $", "2,5 millions $"].map((t) => shown(t, "fr")), ["Reste 890,50 $", "Reste 890,50 $", "12,5 % des 8 $", "2,5 millions $"]);
    assert.deepEqual(["$7.5 each", "$1,207.5.", "$1.5 million", "$2.5M", "$3.25", "7.5 kg"].map((t) => shown(t, "en")), ["$7.50 each", "$1,207.50.", "$1.5 million", "$2.5M", "$3.25", "7.5 kg"]);
    assert.deepEqual(["{=62.5}% → {=5/8*100}%", "12 → 14", "2 → 2 days", "4 jars → {=2+2} jars"].map((t) => shown(t, "en")), ["62.5%", "12 → 14", "2 → 2 days", "4 jars"]);
  });
  it("a number of slides that was said is kept", () => {
    assert.deepEqual(["5 slides please", "bring it down to six slides", "Fais 8 diapos", "at most 7 slides"].map(countAsked), [true, true, true, true]);
    assert.deepEqual(["about 8 slides", "environ 8 diapos", "some slides", "a deck on slide 3"].map(countAsked), [false, false, false, false]);
  });

  it("a paragraph alone on a slide becomes its points", () => {
    const bullets = (points) => read(`SLIDE: The vote | ${points}`).slides[0].bullets;
    assert.deepEqual(bullets("The fee goes up to $90. Children stay free of charge. We vote by a show of hands."), ["The fee goes up to $90", "Children stay free of charge", "We vote by a show of hands"]);
    for (const same of ["The fee goes up to $90. Children stay free.", "Mr. Hall speaks first. Then Mrs. Roy does. We vote after that."]) assert.deepEqual(bullets(same), [same]);
    assert.equal(bullets("One | Two | The fee goes up now. Children stay free then. We all vote today.").length, 3);
  });

  it("the calculation behind a number that was said is not said again", () => {
    for (const [text, shown] of [
      ["We need 9 more people {=4+5}", "We need 9 more people"],
      ["We need 9 more people ({=4+5}).", "We need 9 more people."],
      ["We need 8 more people {=4+5}", "We need 8 more people 9"],
      ["For 9 boats: {=4+5}", "For 9 boats: 9"],
      ["9 of us, {=4+5} hats", "9 of us, 9 hats"],
      ["9 people | in all {=4+5}", "9 people | in all 9"],
    ]) assert.equal(workedOut(text, "en"), shown, text);
  });

  it("a chart may show a total or a gap of what was given", () => {
    const rows = "SLIDE: In\nROW: From | Amount\nROW: Stall | $140\nROW: Raffle | $62.50\nROW: Total | $202.50\n\nSLIDE: Left\nCHART: bar | Dollars | In = 202.5 | Out = 90 | Left = 112.5";
    assert.deepEqual(read(rows, { given: "140 62.50 90" }).unsure, []);
    assert.deepEqual(read(rows, { given: "140 90" }).unsure, ["In = 202.5", "Left = 112.5"], "a row that nobody gave makes no total");
    assert.deepEqual(read(rows.replace("112.5", "115"), { given: "140 62.50 90" }).unsure, ["Left = 115"]);
    const pie = (rest, given = "45 of 60") => read(`SLIDE: Answers\nCHART: pie | Families | Yes = 45 | Other = ${rest}`, { given }).unsure;
    assert.deepEqual([pie(15), pie(20), pie(15, "45"), pie("15 | Rest = 10")], [[], ["Other = 20"], ["Other = 15"], ["Other = 15", "Rest = 10"]]);
    assert.deepEqual(read("SLIDE: Answers\nCHART: bar | Families | Yes = 45 | No = 22 | All = 67", { given: "45 22" }).unsure, []);
  });

  it("a remark in the last row of a table is said under it, a row with an empty amount stays", () => {
    const table = (last) => read(`SLIDE: Boats\nROW: Boat | Hour | Day\nROW: Canoe | $18 | $60\n${last}`).slides[0];
    const remark = table("ROW: Children under twelve wear a vest | | —\nROW: Dogs are welcome on board");
    assert.deepEqual([remark.bullets, remark.table.rows], [["Children under twelve wear a vest", "Dogs are welcome on board"], [["Canoe", "$18", "$60"]]]);
    for (const row of ["Pedal boat | |", "Big canoe for ten people | | $140"]) {
      const kept = table(`ROW: ${row}`);
      assert.deepEqual([kept.bullets, kept.table.rows.length], [[], 2], row);
    }
    const middle = table("ROW: What we rent in winter too | |\nROW: Skis | $9 | $25");
    assert.deepEqual([middle.bullets, middle.table.rows.length], [[], 3]);
    // Rows of one cell are no table: they are points, in their order.
    assert.deepEqual(read("SLIDE: Boats\nROW: Canoes\nROW: Kayaks\nROW: Two boats for ten people\nROW: Vests are lent for free").slides[0].bullets, ["Canoes", "Kayaks", "Two boats for ten people", "Vests are lent for free"]);
    // A table keeps one row at least.
    assert.equal(read("SLIDE: Boats\nROW: Boat | Hour\nROW: Nothing to rent this week | ").slides[0].table.rows.length, 1);
  });

  it("the number of slides that was asked for is said as a rule", () => {
    for (const [text, rule] of [
      ["Make 9 slides on the bees", "Exactly 9 SLIDE lines, the title slide included."],
      ["A three-slide talk on honey", "Exactly 3 SLIDE lines, the title slide included."],
      ["Slides on honey, no more than 6 slides", "At most 6 SLIDE lines, the title slide included."],
      ["Slides on honey (4 slides or fewer)", "At most 4 SLIDE lines, the title slide included."],
      ["Up to ten slides on honey", "At most 10 SLIDE lines, the title slide included."],
      ["About 9 slides on the bees", undefined],
      ["Make 5 to 7 slides on the bees", undefined],
      ["10 slides on the bees, with 2 slides on honey", undefined],
      ["Four slides on the bees and a title page", undefined],
      ["Slides for the 12 hives", undefined],
      ["The history of 40 slides", undefined],
      ["Make 5-9 slides on the bees", undefined],
      ["Make 1 slide on the bees", undefined],
    ]) assert.equal(slideCount(text, "en")[0], rule, text);
    for (const [text, rule] of [
      ["Fais quatre diapos sur les ruches", "Exactement 4 lignes SLIDE, la page de titre comprise."],
      ["Des diapos sur le miel, 9 diapositives au plus", "Au plus 9 lignes SLIDE, la page de titre comprise."],
      ["Jusqu’à 3 diapos sur le miel", "Au plus 3 lignes SLIDE, la page de titre comprise."],
      ["Environ 9 diapos sur le miel", undefined],
      ["5 ou 6 diapos sur le miel", undefined],
      ["Cinq diapos sur le miel, avec une page de titre", undefined],
    ]) assert.equal(slideCount(text, "fr")[0], rule, text);
  });

  it("the chart that was asked for goes before the table of its slide, once", () => {
    const one = (title) => `SLIDE: ${title}\nROW: Month | Boats | Remark\nROW: May | 14 | Rain on 9 days\nROW: June | 33 | Sun\nCHART: bar | Boats | May = 14 | June = 33\n`;
    const drawn = (chart) => read(one("Spring") + one("Again"), { given: "14 33", chart }).slides.map((s) => s.layout);
    assert.deepEqual([drawn(true), drawn(false)], [["chart", "table"], ["table", "table"]]);
    for (const [text, asked] of [
      ["Four slides on the season with a chart", true],
      ["Des diapos avec deux graphiques", true],
      ["Show the visits as a graph, no table", true],
      ["Slides on the season, no charts please", false],
      ["Des diapos sans graphique", false],
      ["Put our org chart on a slide", false],
      ["Slides on the photographs of the club", false],
    ]) assert.equal(asksChart(text), asked, text);
  });

  it("a table in Markdown is a table, uneven rows are evened, and one row is none", () => {
    const { slides } = read("SLIDE: Rules\n| Item | Days | Proof |\n|---|---|---|\n| Coat | 30 |\n\nSLIDE: Alone | a point\nROW: Only | titles");
    assert.deepEqual(slides[0].table, { headers: ["Item", "Days", "Proof"], rows: [["Coat", "30", ""]] });
    assert.deepEqual([slides[1].layout, slides[1].table], ["content", undefined]);
  });

  it("a table is whole however its rows are marked", () => {
    const table = { headers: ["Boat", "Hour", "Day"], rows: [["Canoe", "$18", "$60"], ["Kayak", "$22", "$75"], ["Raft", "—", "$90"]] };
    for (const rows of [
      "ROW: Boat | Hour | Day\nROW: Canoe | $18 | $60\nROW: Kayak | $22 | $75\nROW: Raft | — | $90",
      "ROW: Boat | Hour | Day\nCanoe | $18 | $60\nKayak | $22 | $75\n\nRaft | — | $90",
      "ROW: Boat | Hour | Day | Canoe | $18 | $60 | Kayak | $22 | $75 | Raft | — | $90",
      "ROW: Boat | Hour | Day | Canoe | $18 | $60\nROW: Kayak | $22 | $75\nROW: Raft | — | $90",
      "ROW: Boat | Hour | Day\nROW: Canoe | $18 | $60 | Kayak | $22 | $75 | Raft | — | $90",
    ]) {
      const [slide, next] = read(`SLIDE: Rates | Since May\n${rows}\n\nSLIDE: Next | a point`).slides;
      assert.deepEqual([slide.table, slide.bullets, next.title], [table, ["Since May"], "Next"], rows);
    }
    // Words alone do not say how many columns there are, except the usual ones; and a short row is a short row.
    assert.equal(read("SLIDE: S\nROW: Baker | Treat | Ann | Cakes | Bo | Tea").slides[0].table, undefined);
    assert.deepEqual(read("SLIDE: S\nROW: Who | What | Ann | Cakes | Bo | Tea").slides[0].table, { headers: ["Who", "What"], rows: [["Ann", "Cakes"], ["Bo", "Tea"]] });
    assert.equal(read("SLIDE: S\nROW: Who | What | Ann | Cakes | Bo").slides[0].table, undefined, "a cell is missing somewhere");
    assert.deepEqual(read("SLIDE: S\nROW: Élément | Règle | Début | dès le 4 mars | Tarif | 2 $ par heure après 17 h | Premier jour du mois | gratuit | Jour de vent | aucun frais").slides[0].table.rows.map((r) => r.length), [2, 2, 2, 2]);
    assert.deepEqual(read("SLIDE: S\nROW: Item | Rope | Paint\nROW: Owner | Ann | Bo").slides[0].table, { headers: ["Item", "Rope", "Paint"], rows: [["Owner", "Ann", "Bo"]] });
    assert.deepEqual(read("SLIDE: S\nROW: Item | Rope | Paint | Tape").slides[0].bullets, ["Item : Rope : Paint : Tape"]);
    const four = ["Item", "Detail", "Old price", "New price"];
    assert.deepEqual(read(`SLIDE: S\nROW: ${four.join(" | ")} | Rope | long | $5 | $6 | Paint | blue | $9 | $8`).slides[0].table, { headers: four, rows: [["Rope", "long", "$5", "$6"], ["Paint", "blue", "$9", "$8"]] });
    assert.equal(read(`SLIDE: S\nROW: ${four.join(" | ")}`).slides[0]?.table, undefined, "titles and no row");
    assert.deepEqual(read("SLIDE: S\nROW: Élément | Détail | Coût du quai | 300 $ | Aide reçue | 200 $ | Reste | 100 $ | Travaux | en mai | Pendant ce temps | le quai Nord reste ouvert").slides[0].table.rows.map((r) => r.length), [2, 2, 2, 2, 2]);
    assert.deepEqual(read("SLIDE: S\nROW: Item | Qty | Price | Sum\nROW: Tea | 2 | $3 | $6\nROW: Total | $6").slides[0].table.rows, [["Tea", "2", "$3", "$6"], ["Total", "$6", "", ""]]);
    assert.deepEqual(read("SLIDE: S\nROW: Year | Visits\nROW: 2023 | 310\nROW: 2024 | 295\n- Fewer | than before").slides[0].table.rows.length, 2);
  });

  it("what the table or the chart says already is not a point too", () => {
    const table = "ROW: Boat | Fee\nROW: Canoe | $18\nROW: Kayak | $22";
    assert.deepEqual(read(`SLIDE: Fees | Boat | fee: | Kayak | Canoe fees go up in May\n${table}`).slides[0].bullets, ["Canoe fees go up in May"]);
    const chart = (points) => read(`SLIDE: Fees | ${points}\nCHART: bar | Paid | Canoe = 18 | Raft = 22`).slides[0];
    assert.deepEqual([chart("Canoe | Raft with a sail").bullets, chart("Canoe | Raft with a sail").chart.labels], [[], ["Canoe", "Raft with a sail"]]);
    assert.deepEqual([chart("Raft with 2 sails | Canoe").bullets, chart("Raft with a sail").bullets], [["Raft with 2 sails"], ["Raft with a sail"]], "a figure, or no point that is said again");
    assert.deepEqual(chart("Canoe | Raft with a sail that every member may take").bullets, ["Raft with a sail that every member may take"], "a whole sentence is a point");
  });
  it("a chart that shows only what its table holds goes, unless it was asked for", () => {
    const text = "SLIDE: Fees\nROW: Boat | Fee | Seats\nROW: Canoe | $18 | 2\nROW: Kayak | $22 | 1\nCHART: bar | Fee | Canoe = 18 | Kayak = 22";
    const kinds = (options) => read(text, { split: true, ...options }).slides.map((s) => [Boolean(s.table), Boolean(s.chart)]);
    assert.deepEqual([kinds({}), kinds({ chart: true })], [[[true, false]], [[true, false], [false, true]]]);
  });
  it("a slide made for a table has the name of the table", () => {
    const names = (head) => read(`SLIDE: The dock | one | two | three\n\nROW: ${head} | Cost\nROW: Rope | $5\nROW: Paint | $9`, { split: true, cover: true }).slides.map((s) => s.title);
    assert.deepEqual([names("Costs of the repair"), names("Repair item"), names("prix du quai ($)"), names("What each of the repairs of the dock will cost the club this year")], [["The dock", "Costs of the repair"], ["The dock", "Rope, Paint"], ["The dock", "Prix du quai"], ["The dock", "Rope, Paint"]]);
  });
  it("numbers are written in the language of the slide, and a comma inside one parts no name", () => {
    assert.deepEqual(read("SLIDE: Les frais de la marina pour cet été | 2 468.50 $ reçus, 12.5 % de plus | La version 2.10 du plan | 1,234.50 $", { locale: "fr" }).slides[0].bullets, ["2\u00a0468,50\u00a0$ reçus, 12,5\u00a0% de plus", "La version 2.10 du plan", "1,234.50\u00a0$"]);
    assert.deepEqual(read("SLIDE: The fees of the marina this summer | $2,468.50 received, 12.5% more").slides[0].bullets, ["$2,468.50 received, 12.5% more"]);
    assert.equal(read("SLIDE: S\nCHART: pie | cost of the dock, $60,000 | Loan = 45 | Own = 15").slides[0].chart.series[0].name, "cost of the dock, $60,000");
  });
  it("an amount or an hour is not cut at the end of a line", () => {
    const { slides } = read("SLIDE: Le budget : 11 400 $ | De 7 h 30 à 9 h, 24,4 % des familles | « On revient ? » | 12 bénévoles, le 4 mai | Au 7 hangars\nROW: Poste | Coût total !\nROW: Le quai | 1 250 000 $", { locale: "fr" });
    assert.deepEqual([slides[0].title, slides[0].bullets], ["Le budget\u00a0: 11\u00a0400\u00a0$", ["De 7\u00a0h\u00a030 à 9\u00a0h, 24,4\u00a0% des familles", "«\u00a0On revient\u00a0?\u00a0»", "12 bénévoles, le 4 mai", "Au 7 hangars"]]);
    assert.deepEqual(slides[0].table, { headers: ["Poste", "Coût total\u00a0!"], rows: [["Le quai", "1\u00a0250\u00a0000\u00a0$"]] });
    const english = read("SLIDE: The hours of the dock | Open from 9 a.m. to 5 PM | We have 9 amazing boats | 3 000 people, 5 % : yes").slides[0].bullets;
    assert.deepEqual(english, ["Open from 9\u00a0a.m. to 5\u00a0PM", "We have 9 amazing boats", "3 000 people, 5 % : yes"]);
    const long = (split) => read(`SLIDE: Les prix du quai\nROW: Outil | Prix\n${Array.from({ length: 20 }, (_, i) => `ROW: Outil ${i + 1} | ${i + 1} $`).join("\n")}`, { locale: "fr", split });
    const last = ({ slides: some, over }) => [...some, ...over.map((one) => one.slide)].map((one) => one.table.rows.at(-1)[1]);
    assert.deepEqual([last(long(true)), last(long(false)).at(-1)], [["10\u00a0$", "20\u00a0$"], "20\u00a0$"], "nor on the slides that go on");
  });
  it("notes are kept only for who asks what to say", () => {
    const text = "SLIDE: Rates | Since May\nNOTES: Smile at them.\nROW: Boat | Hour\nROW: Canoe | $18";
    assert.deepEqual([true, false].map((notes) => read(text, { notes }).slides[0].notes), ["Smile at them.", ""]);
    for (const yes of ["Make 5 slides with speaker notes", "slides, and what I should say on each one", "add notes for each slide", "Fais 4 diapos avec des notes de présentation", "avec ce que je dois dire à chaque diapo", "des diapos et des notes pour chaque diapo"]) assert.equal(asksNotes(yes), true, yes);
    for (const no of ["Make slides from my notes", "turn these notes into 6 slides", "Fais des diapos avec mes notes", "Prépare une présentation à partir des notes de Paul", "slides that say what changes"]) assert.equal(asksNotes(no), false, no);
  });

  it("a result written twice is said once, and the right one", () => {
    for (const [locale, typed, shown] of [
      ["en", "Total {=140+35} = $175", "Total $175"],
      ["en", "{=140+36} = $175", "$176"],
      ["fr", "{=212*85} 18 020 $ | {=20-50} −30 $", "18 020 $ | -30 $"],
      ["en", "{=33/44*100} = 75% of us", "75% of us"],
      ["fr", "{={(31+34)/86*100}} % des familles", "75,6 % des familles"],
      ["en", "{=3*4} 2 L bottles", "12 2 L bottles"],
    ]) assert.equal(workedOut(typed, locale).replace(/[\u00a0\u202f]/g, " "), shown, typed);
  });

  it("code works out what stands in braces, and writes it as people do", () => {
    for (const [locale, typed, shown] of [
      ["en", "{=17/68*100}% said yes", "25% said yes"],
      ["en", "{= 122/214*100 }%", "57%"],
      ["fr", "{=122/214*100} %", "57 %"],
      ["en", "${=12.5*3} in all", "$37.50 in all"],
      ["en", "${=1,200+300}", "$1,500"],
      ["fr", "{=1 845,50+620} $", "2 465,50 $"],
      ["en", "{=2+}", "2+"],
      ["en", "{=A1*2}", "A1*2"],
      ["en", "Open {weekends}", "Open {weekends}"],
    ]) assert.equal(workedOut(typed, locale).replace(/[\u00a0\u202f]/g, " "), shown, typed);
  });

  it("a value nobody gave is told, a share or a calculation of given numbers is not", () => {
    const given = "Yes 96, maybe 41, no 77, of 214. Members 310.";
    for (const [chart, unsure] of [
      ["bar | People | Yes = 96 | No = 77", []],
      ["bar | % of answers | Yes = 45 | Maybe = 19 | No = 36%", []],
      ["bar | % of answers | Yes = {=96/214*100} | No = {=77/214*100}", []],
      ["bar | People | Yes = 96 | No = 80", ["No = 80"]],
      ["bar | People | Yes = {=96*17} | No = 77", ["Yes = 1,632"]],
    ]) assert.deepEqual(read(`SLIDE: Survey\nCHART: ${chart}`, { given }).unsure, unsure, chart);
  });

  it("a calculation is made of what was given, and of the numbers everybody has", () => {
    const given = numbersIn("310 members at 45 $, tax 15 %");
    for (const [formula, is] of [["310*45", true], ["310*45*12", true], ["310*45/17", true], ["310*45*1.15", true], ["310*45*1.2", false], ["310*45/160", false], ["310*17", false], ["13950", false]]) assert.equal(ofGiven(formula, given), is, formula);
  });

  it("a year of a known month, and what comes from the line of the same name, need no warning", () => {
    const year = (last) => `SLIDE: Bus\nROW: Offer | A month\nROW: Nord | {=30*4}\nROW: Rive | {=25*5}\nSLIDE: A year\nCHART: bar | Dollars | Nord = 1440 | Rive = ${last}`;
    const given = "Nord: 30 $ a trip, 4 trips. Rive: 25 $, 5 trips, and a card at 18 $ once.";
    assert.deepEqual([1500, 1518, 1541].map((last) => read(year(last), { given }).unsure), [[], [], ["Rive = 1,541"]]);
    assert.deepEqual(read("SLIDE: A year\nCHART: bar | Dollars | Nord = 1452 | Rive = 1530", { given: "120, 125, 12, 30" }).unsure.length, 2, "no month among them, so no year and more");
    const net = (fair) => read(`SLIDE: Left\nCHART: bar | Net | Fair = ${fair} | Raffle = 75`, { given: "300 120 95 20", words: "Fair | May | 300 | 120\nRaffle | June | 95 | 20" }).unsure;
    assert.deepEqual([net(180), net(280)], [[], ["Fair = 280"]], "280 is 300 less the 20 of another line");
    const line = (label, value, words) => ofItsLine(label, value, words);
    assert.deepEqual([line("Fair", 180, "Fair, 12 tickets at 15"), line("Fair", 27, "Fair, 12 tickets at 15"), line("Fair", 3, "Fair, 12 tickets at 15"), line("Fair", 40, "Fair, 12 tickets at 15")], [true, true, true, false]);
    assert.deepEqual([line("Fair", 75, "Fair 300 120\nRaffle 95 20"), line("in", 180, "Bingo 300 120")], [false, false], "not of another line, nor of two letters in a word");
  });

  it("several series, French words and amounts", () => {
    const { slides } = read("DIAPO: Ventes\nGRAPHIQUE: ligne | Repas; Sirop | 4 avril = 1 515,50 $; 210 | 11 avril = 980,25 $; 1 287,50\nNOTES: À dire.", { locale: "fr" });
    assert.deepEqual(slides[0].chart, { type: "line", labels: ["4 avril", "11 avril"], series: [{ name: "Repas", values: [1515.5, 980.25] }, { name: "Sirop", values: [210, 1287.5] }] });
    assert.equal(read("SLIDE: S\nCHART: bar | A, B | x = 1, 2 | y = 3, 4").slides[0].chart.series.length, 2);
  });

  it("answers that add to more than a whole are bars, not a pie", () => {
    const type = (values) => read(`SLIDE: S\nCHART: pie | % of people | ${values}`).slides[0].chart.type;
    assert.equal(type("Books = 80 | Films = 41 | Rooms = 18"), "bar");
    assert.equal(type("Yes = 64 | No = 36"), "pie");
    assert.equal(read("SLIDE: S\nCHART: pie | Dollars | Oven = 28500 | Hood = 5500").slides[0].chart.type, "pie");
  });

  it("a slide draws a table or a chart, and never loses figures by it", () => {
    const both = (rows) => read(`SLIDE: S\nROW: Month | Visits\n${rows}\nCHART: bar | Visits | May = 31 | June = 40`).slides[0];
    assert.equal(both("ROW: May | 31\nROW: June | 40").layout, "chart");
    assert.equal(both("ROW: May | 31\nROW: June | 40\nROW: Price | $12").layout, "table");
    assert.equal(read("SLIDE: S | a point\nCHART: bar | Visits | May = many").slides[0].layout, "content");
  });
});

describe("points of a chart that hold no number", () => {
  it("are named, and an amount with its currency is a number", () => {
    const { slides, unread } = read("SLIDE: S\nCHART: bar | Hours | Jan = 12 | Feb = about 15 | Mar = 50 € | Apr = 2 000 $ CAD", { given: "12 50 2000" });
    assert.deepEqual(slides[0].chart.labels, ["Jan", "Mar", "Apr"]);
    assert.deepEqual(slides[0].chart.series[0].values, [12, 50, 2000]);
    assert.deepEqual(unread, ["Feb (about 15)"]);
    assert.match(SAY.notOnChart("en", unread[0]), /^Not on the chart.*: Feb \(about 15\)\.$/);
    assert.match(SAY.notOnChart("fr", unread[0]), /^Absent du graphique.*: Feb \(about 15\)\.$/);
  });
});
