import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { load } from "./_dist.mjs";

const { sheetActs } = await load("gateway/engine/sheetActs.js");
const { SheetWork } = await load("gateway/engine/sheetWork.js");
const { numbersIn } = await load("gateway/engine/sheets.js");

describe("a cell Cocoon changes", () => {
  it("keeps the look it had: format, bold and colour", () => {
    const sheet = { id: "s", name: "Loyers", charts: [], rows: [[{ value: "Loyer" }], [{ value: 895, format: "currency", bold: true, fill: "red" }], [{ value: 920 }]] };
    const work = new SheetWork([sheet], sheet, numbersIn("905 et 15"), "fr");
    work.run(sheetActs("CELL A2: 905\nCELL A3: =A2+15"));
    const cells = work.edits().flatMap((e) => e.op.cells).map(({ cell: { author, value, formula, ...look } }) => [value, look]);
    assert.deepEqual(cells, [[905, { format: "currency", bold: true, fill: "red" }], [920, { format: "currency" }]]);
  });
});
