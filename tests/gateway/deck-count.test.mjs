// A deck of the number of slides that was asked for: two short slides become one, a chart gets its own.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { load } from "./_dist.mjs";

const { countWanted, towards } = await load("gateway/engine/deckCount.js");
const { applyDocOps } = await import("@cocoon/shared");

const slide = (id, bullets = 2, more = {}) => ({ id, layout: "content", title: `About ${id}`, bullets: Array.from({ length: bullets }, (_, i) => `${id} ${i + 1}`), notes: "", author: "cocoon", ...more });
const chart = { type: "bar", labels: ["May", "June"], series: [{ name: "Monthly visits", values: [3, 4] }] };
const table = { headers: ["Cost of the trip", "Amount"], rows: [["Bus", "$40"], ["Lunch", "$9"]] };
/** The deck after as many steps as it takes. */
function fit(slides, count) {
  let now = slides;
  for (let ops = towards(now, count); ops.length; ops = towards(now, count)) now = applyDocOps({ kind: "slides", slides: now }, ops).slides;
  return now;
}
const titles = (slides) => slides.map((s) => s.title);

describe("the number of slides that was asked for", () => {
  it("is read when it is one number, and not about", () => {
    const asked = ["Make 5 slides on bees", "six slides at most", "Fais 8 diapos au plus", "about 5 slides", "5 slides, or 6 slides", "1 slide", "4 slides plus a title"].map(countWanted);
    assert.deepEqual(asked, [{ slides: 5, most: false }, { slides: 6, most: true }, { slides: 8, most: true }, null, null, null, null]);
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
    stays(slide("b", 2, { layout: "chart", chart: { ...chart, series: [{ name: "Visits", values: [3, 4] }] } }));
    stays(slide("b", 2, { layout: "chart", chart: { ...chart, series: [{ name: "Series 1", values: [3, 4] }] } }));
    stays(slide("b", 2, { layout: "chart", chart: { ...chart, series: [...chart.series, { name: "Monthly sales", values: [5, 6] }] } }));
    stays(slide("b", 2, { layout: "table", table: { ...table, headers: ["Item", "Amount"] } }));
    const cover = [slide("a", 2, { layout: "chart", chart }), slide("b")];
    assert.deepEqual(fit(cover, { slides: 3, most: false }), cover, "the title page stays whole");
  });
});
