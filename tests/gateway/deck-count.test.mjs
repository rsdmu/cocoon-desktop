// A deck of the number of slides that was asked for: two short slides become one, a chart gets its own.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { load } from "./_dist.mjs";

const { countAsked, countWanted, saysOver, towards } = await load("gateway/engine/deckCount.js");
const { applyDocOps } = await import("@cocoon/shared");

const slide = (id, bullets = 2, more = {}) => ({ id, layout: "content", title: `About ${id}`, bullets: Array.from({ length: bullets }, (_, i) => `${id} ${i + 1}`), notes: "", author: "cocoon", ...more });
const chart = { type: "bar", labels: ["May", "June"], series: [{ name: "Monthly visits", values: [3, 4] }] };
const table = { headers: ["Cost of the trip", "Amount"], rows: [["Bus", "$40"], ["Lunch", "$9"]] };
/** The deck after as many steps as it takes. */
function fit(slides, count, over = []) {
  let now = slides;
  for (let ops = towards(now, count, over); ops.length; ops = towards(now, count, over)) now = applyDocOps({ kind: "slides", slides: now }, ops).slides;
  return now;
}
const titles = (slides) => slides.map((s) => s.title);

describe("the number of slides that was asked for", () => {
  it("is read when it is one number, and not about", () => {
    const asked = ["Make 5 slides on bees", "six slides at most", "Fais 8 diapos au plus", "about 5 slides", "5 slides, or 6 slides", "1 slide", "4 slides plus a title"].map(countWanted);
    assert.deepEqual(asked, [{ slides: 5, most: false }, { slides: 6, most: true }, { slides: 8, most: true }, null, null, null, null]);
  });
  it("between two numbers, there is room for one more", () => {
    for (const text of ["between 4 and 6 slides", "4 to 6 slides", "4-6 slides", "entre quatre et six diapos", "five or six slides"]) assert.deepEqual([countWanted(text), countAsked(text)], [null, false], text);
    assert.deepEqual(["A deck of 12-15 minutes, 6 slides", "Slides for Ann and me, 6 slides"].map((text) => countWanted(text)?.slides), [6, 6]);
  });
  it("too few: what had no room comes first, and what still has none is said", () => {
    const more = (id, after, own) => ({ after, slide: slide(id, 0, { title: `${id} (continued)`, ...own }) });
    const over = [more("p", "b", { table }), more("q", "p", { chart }), more("r", "gone", { bullets: ["x", "y"] })];
    let now = [slide("a"), slide("b"), slide("c")];
    for (let ops = towards(now, { slides: 4, most: true }, over); ops.length; ops = towards(now, { slides: 4, most: true }, over)) now = applyDocOps({ kind: "slides", slides: now }, ops).slides;
    assert.deepEqual(now.map((s) => s.id), ["a", "b", "p", "c"]);
    assert.equal(saysOver(over.map((one) => one.slide), "en"), "q (a chart); r (2 points)");
    assert.equal(saysOver([more("p", "b", { table: { ...table, rows: [["Bus", "$4"]] } }).slide], "fr"), "p (un tableau de 1 ligne)");
    assert.equal(towards(now, { slides: 6, most: true }, over).length, 1);
    assert.deepEqual(over.map((o) => o.slide.id), ["r"], "a slide that is not there has nothing after it");
  });
  it("what is not there is said once for a table or points that went over several slides", () => {
    const [bus, day] = [{ title: "Prices (continued)", table }, { title: "Prices", table: { headers: ["Day"], rows: [["Monday"]] } }].map((own) => slide("x", 0, own));
    assert.equal(saysOver([bus, bus, day], "en"), "Prices (a table of 4 rows); Prices (a table of 1 row)");
    assert.equal(saysOver([bus, bus, day], "en", [{ ...bus, title: "Prices" }]), "Prices (4 more rows); Prices (a table of 1 row)");
    assert.equal(saysOver([slide("a", 6, { title: "Rules" }), slide("b", 1, { title: "Rules (continued)" })], "en"), "Rules (7 points)");
    assert.equal(saysOver(Array.from({ length: 7 }, (_, i) => slide(`s${i}`, 1)), "fr").split("; ").at(-1), "et 1 autre");
    assert.equal(saysOver([slide("c", 0, { chart }), slide("d", 0, { title: "About c", chart })], "en"), "About c (a chart); About c (a chart)");
  });
  it("a few points without room come after all the rest, and go back on their slide when its chart has left it", () => {
    const over = [{ after: "b", slide: slide("p", 1) }];
    const deck = [slide("a"), slide("b", 4, { layout: "chart", chart }), slide("c", 6)];
    let now = deck;
    const count = { slides: 4, most: false };
    for (let ops = towards(now, count, over); ops.length; ops = towards(now, count, over)) now = applyDocOps({ kind: "slides", slides: now }, ops).slides;
    assert.deepEqual(now.map((s) => [s.title, s.bullets.length, s.layout]), [["About a", 2, "content"], ["About b", 5, "content"], ["Monthly visits", 0, "chart"], ["About c", 6, "content"]]);
    assert.equal(over.length, 0);
    const words = [{ after: "c", slide: slide("p", 3) }];
    assert.deepEqual(towards([slide("a"), slide("c", 6)], { slides: 3, most: true }, words).map((op) => op.op), ["insert_slide"], "too many for the slide");
    const full = [{ after: "b", slide: slide("p", 1) }];
    assert.deepEqual([towards(deck, { slides: 3, most: true }, full), full.length], [[], 1], "no room at all");
    const [next] = towards(deck, { slides: 4, most: true }, [...full, { after: "b", slide: slide("t", 0, { layout: "table", table }) }]);
    assert.equal(next.slide.id, "t", "a table before a few points");
    const sides = [slide("a"), slide("b", 1, { layout: "two_columns", bulletsRight: ["x"] })];
    assert.deepEqual(towards(sides, { slides: 2, most: true }, full), [], "two columns take no more");
  });
  it("what came after points that are back on their slide comes after it", () => {
    const over = [{ after: "a", slide: slide("p", 1) }, { after: "p", slide: slide("q", 1) }];
    const now = fit([slide("a", 3), slide("c")], { slides: 2, most: true }, over);
    assert.deepEqual([now.map((s) => s.bullets), over], [[["a 1", "a 2", "a 3", "p 1", "q 1"], ["c 1", "c 2"]], []]);
  });
  it("rows that go on have a slide of their own after all the rest: they can stay with the others", () => {
    const deck = [slide("a"), slide("b", 0, { layout: "table", table }), slide("c", 8)];
    const over = () => [{ after: "b", slide: slide("r", 0, { layout: "table", table }), rest: "b" }, { after: "c", slide: slide("p", 3) }];
    assert.deepEqual([4, 5].map((slides) => fit(deck, { slides, most: true }, over()).map((s) => s.id)), [["a", "b", "c", "p"], ["a", "b", "r", "c", "p"]]);
  });
  it("too many: the two shortest that follow each other stand side by side", () => {
    const deck = [slide("a", 1), slide("b", 4), slide("c", 3), slide("d", 2), slide("e", 5)];
    const [, , both, ...rest] = fit(deck, { slides: 4, most: true });
    assert.deepEqual([both.id, both.title, both.layout, both.bullets, both.bulletsRight], ["c", "About c / About d", "two_columns", ["c 1", "c 2", "c 3"], ["d 1", "d 2"]]);
    assert.deepEqual(rest.map((s) => s.id), ["e"]);
    assert.deepEqual(titles(fit(deck, { slides: 3, most: false })), ["About a", "About b", "About c / About d", "About e"], "what is joined is not joined again");
    const spoken = fit([slide("a"), slide("b", 2, { notes: "Say b." }), slide("c", 2, { notes: "Say c." })], { slides: 2, most: true });
    assert.equal(spoken[1].notes, "Say b.\nSay c.");
  });
  it("too many, and nothing to join without loss: they stay", () => {
    const stays = (deck) => assert.deepEqual(fit(deck, { slides: deck.length - 1, most: true }), deck);
    stays([slide("a"), slide("b", 2, { layout: "chart", chart }), slide("c"), slide("d", 2, { layout: "table", table })]);
    stays([slide("a"), slide("b", 6), slide("c")]);
    stays([slide("a"), slide("b", 0), slide("c")]);
    stays([slide("a"), slide("b", 2, { title: "A long title that says a good deal of it" }), slide("c", 2, { title: "Another one that is about as long" })]);
  });
  it("too few: a chart, or a table with a name, gets its own slide", () => {
    const deck = [slide("a"), slide("b", 2, { layout: "table", table }), slide("c", 3, { layout: "chart", chart })];
    const four = fit(deck, { slides: 4, most: false });
    assert.deepEqual(four.map((s) => [s.title, s.layout, s.bullets.length, Boolean(s.table), Boolean(s.chart)]), [
      ["About a", "content", 2, false, false], ["About b", "table", 2, true, false], ["About c", "content", 3, false, false], ["Monthly visits", "chart", 0, false, true],
    ]);
    assert.deepEqual(titles(fit(deck, { slides: 6, most: false })), ["About a", "About b", "Cost of the trip", "About c", "Monthly visits"]);
    assert.deepEqual(fit(deck, { slides: 4, most: true }), deck, "« at most » is no lack");
  });
  it("too few, and nothing with a name of its own: they stay", () => {
    const stays = (one) => assert.deepEqual(fit([slide("a"), one], { slides: 3, most: false }), [slide("a"), one]);
    stays(slide("b", 1, { layout: "chart", chart }));
    stays(slide("b", 2, { title: "Monthly visits", layout: "chart", chart }));
    stays(slide("b", 2, { layout: "chart", chart: { ...chart, series: [{ name: "Visits", values: [3, 4] }] } }));
    stays(slide("b", 2, { layout: "chart", chart: { ...chart, series: [{ name: "Series 1", values: [3, 4] }] } }));
    stays(slide("b", 2, { layout: "chart", chart: { ...chart, series: [...chart.series, { name: "Monthly sales", values: [5, 6] }] } }));
    stays(slide("b", 2, { layout: "table", table: { ...table, headers: ["Item", "Amount"] } }));
    const cover = [slide("a", 2, { layout: "chart", chart }), slide("b")];
    assert.deepEqual(fit(cover, { slides: 3, most: false }), cover, "the title page stays whole");
  });
});
