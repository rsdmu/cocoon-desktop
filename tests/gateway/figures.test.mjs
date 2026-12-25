// What a table adds up to: worked out by code over every row, never by the model.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { load } from "./_dist.mjs";

const { figuresOf } = await load("gateway/engine/figures.js");
const { numberSources } = await load("gateway/engine/context.js");

const cell = (value) => ({ value, author: "source" });
const sheet = (rows, name = "Visits") => ({ id: "s", name, charts: [], rows: rows.map((row) => row.map((v) => (v && typeof v === "object" ? { author: "source", ...v } : cell(v)))) });
const base = { sourcePath: "/ok/v.csv", fileName: "v.csv" };
const figures = (rows, locale = "en") => figuresOf([sheet(rows)], base, locale).map((p) => p.text.split("\n").slice(1))[0] ?? [];

describe("the figures of a table", () => {
  it("adds, averages and names the highest and the lowest, without the rows of totals", () => {
    const rows = [["Garden", "Bees", "Honey ($)"], ["North", 120, 40.5], ["South", 80, 10.25], ["Hill", 100, 40.5], ["Total", 300, 91.25]];
    const [passage] = figuresOf([sheet(rows)], base, "en");
    assert.equal(passage.text, "Worked out from all 3 rows of Visits:\nBees: total 300; average 100; highest 120 (North); lowest 80 (South)\nHoney ($): total 91.25; average 30.42; highest 40.5 (North, Hill); lowest 10.25 (South)");
    assert.equal(passage.citation.location, "Visits, all rows, worked out by Cocoon");
    assert.match(figuresOf([sheet(rows)], base, "fr")[0].text, /^Calculé sur les 3 lignes de Visits :\nBees: total 300; moyenne 100; le plus haut 120 \(North\)/);
  });

  it("does not add prices, percentages, numbers of rooms or years", () => {
    const lines = figures([["Tour", "Unit price", "Full", "Room", "Year"], ["A", 5, { value: 0.5, format: "percent" }, 12, 2020], ["B", 6, { value: 0.7, format: "percent" }, 40, 2024], ["C", 7, { value: 0.6, format: "percent" }, 7, 2021]]);
    assert.deepEqual(lines, ["Unit price: average 6; highest 7 (C); lowest 5 (A)", "Full: average 60%; highest 70% (B); lowest 50% (A)"]);
  });

  it("adds by group when words come back, however they are written, and says what is missing", () => {
    const lines = figures([["Day", "Guide", "People"], ["May 1", "Zoé", 10], ["May 2", "Ali", 5], ["May 3", "zoé", null], ["May 4", "Ali", 7]]);
    assert.deepEqual(lines, ["People: total 22; average 7.33; highest 10 (May 1); lowest 5 (May 2); 1 row without a number", "Guide — Zoé: 2 rows, People 10; Ali: 2 rows, People 12"]);
  });

  it("says nothing of what is no table", () => {
    assert.deepEqual(figures([["Notes"], ["Buy nails"], ["Call Zoé"]]), []);
    assert.deepEqual(figures([[1, 2], [3, 4], [5, 6], [7, 8]]), []);
    assert.deepEqual(figures([["Name", "Phone"], ["A", 5550101], ["B", 5550177], ["C", 5550123]]), []);
    assert.deepEqual(figuresOf([sheet([])], base, "en"), []);
  });

  it("stay in sight when the table is too long for the model", () => {
    const rows = [["Garden", "Bees"], ...Array.from({ length: 900 }, (_, i) => [`Garden ${i}`, 10 + (i % 7)])];
    const passages = [...figuresOf([sheet(rows)], base, "en"), ...rows.map((row) => ({ text: row.join(" | "), citation: base }))];
    const { prompt, cut } = numberSources([{ name: "v.csv", passages }], "Garden 512", 600);
    assert.match(prompt, /\[1\] Worked out from all 900 rows/);
    assert.equal(cut.length, 1);
  });
});
