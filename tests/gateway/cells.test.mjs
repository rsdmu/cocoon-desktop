import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { load } from "./_dist.mjs";

const { cellEdits, numbersIn } = await load("gateway/engine/sheets.js");

describe("a cell Cocoon changes", () => {
  it("keeps the look it had: format, bold and colour", () => {
    const sheet = { id: "s", name: "Loyers", charts: [], rows: [[{ value: "Loyer" }], [{ value: 895, format: "currency", bold: true, fill: "red" }], [{ value: 920 }]] };
    const { edits } = cellEdits([sheet], sheet, [{ act: "cell", ref: "A2", value: "905" }, { act: "cell", ref: "A3", value: "=A2+15" }], numbersIn("905 et 15"), "fr");
    const cells = edits.flatMap((e) => e.op.cells).map(({ cell: { author, value, formula, ...look } }) => [value, look]);
    assert.deepEqual(cells, [[905, { format: "currency", bold: true, fill: "red" }], [920, { format: "currency" }]]);
  });
});
