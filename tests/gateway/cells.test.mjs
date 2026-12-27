import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { load } from "./_dist.mjs";

const { applyDocOps } = await import("@cocoon/shared");
const { mended, sheetActs } = await load("gateway/engine/sheetActs.js");
const { SheetWork } = await load("gateway/engine/sheetWork.js");
const { numbersIn } = await load("gateway/engine/sheets.js");

const book = (rows) => [{ id: "s1", name: "Orders", charts: [], rows: rows.map((r) => r.map((value) => ({ value }))) }];
function painted(sheets, lines, second) {
  const work = new SheetWork(sheets, sheets[0], numbersIn("10"), "en");
  const acts = sheetActs(lines);
  work.run(second ? mended(acts, sheetActs(second)) : acts);
  const wrong = work.settle();
  const edits = work.edits();
  return { work, wrong, edits, sheets: applyDocOps({ kind: "sheet", sheets }, edits.map((e) => e.op)).sheets };
}
const look = (sheets) => sheets[0].rows.map((r) => r.map((c) => c.fill?.[0] ?? "-").join(""));

describe("the colour of a cell", () => {
  const rows = [["Order", "Status", "Amount"], ["B7", "Sent", 10], ["A2", "Late", 20], ["C1", "Lost", 5], ["A1", "Late", 30], ["Total", null, 65]];
  it("goes to the rows that answer the condition, chosen by code, and changes nothing else", () => {
    const { sheets, edits, work } = painted(book(rows), 'COLOUR A2:C6 red WHERE =B2="Late"\nCOLORER C2:C6 : vert SI =C2<10\nCOLOUR A1:C1 yellow\nCOLOUR A2:C6 purple');
    assert.deepEqual(look(sheets), ["yyy", "---", "rrr", "--g", "rrr", "---"]);
    assert.deepEqual(sheets[0].rows.map((r) => r.map((c) => c.value)), rows);
    assert.deepEqual(edits.map((e) => e.op.cells.length), [6, 1, 3]);
    assert.deepEqual(work.coloured(), [{ fill: "red", rows: [3, 5] }, { fill: "green", rows: [4] }, { fill: "yellow", rows: [1] }]);
  });
  it("can go, and stays with its row when rows are sorted", () => {
    const { sheets } = painted(book(rows), 'COLOUR A2:C6 red WHERE =B2="Late"');
    assert.deepEqual(look(painted(sheets, "COLOUR A3:C3 none").sheets), ["---", "---", "---", "---", "rrr", "---"]);
    const both = painted(book(rows), 'COLOUR A2:C6 red WHERE =B2="Late"\nSORT A2:C5 BY A');
    assert.deepEqual([look(both.sheets), both.work.coloured()[0].rows], [["---", "rrr", "rrr", "---", "---", "---"], [2, 3]]);
  });
  it("a condition that does not work out colours nothing and is asked again; one that no row answers is said", () => {
    const once = painted(book(rows), "COLOUR A2:C6 red WHERE =NOPE(B2)");
    assert.deepEqual([once.edits.length, once.work.refused, once.wrong[0].formula], [0, 1, "=NOPE(B2)"]);
    assert.deepEqual(look(painted(book(rows), "COLOUR A2:C6 red WHERE =NOPE(B2)", 'COLOUR A2:C6 red WHERE =B2="Lost"').sheets), ["---", "---", "---", "rrr", "---", "---"]);
    const none = painted(book(rows), "COLOUR A2:C6 red WHERE =C2>500");
    assert.deepEqual([none.edits.length, none.work.refused, none.work.coloured()], [0, 0, [{ fill: "red", rows: [] }]]);
  });
});

describe("a cell Cocoon changes", () => {
  it("keeps the look it had: format, bold and colour", () => {
    const sheet = { id: "s", name: "Loyers", charts: [], rows: [[{ value: "Loyer" }], [{ value: 895, format: "currency", bold: true, fill: "red" }], [{ value: 920 }]] };
    const work = new SheetWork([sheet], sheet, numbersIn("905 et 15"), "fr");
    work.run(sheetActs("CELL A2: 905\nCELL A3: =A2+15"));
    const cells = work.edits().flatMap((e) => e.op.cells).map(({ cell: { author, value, formula, ...look } }) => [value, look]);
    assert.deepEqual(cells, [[905, { format: "currency", bold: true, fill: "red" }], [920, { format: "currency" }]]);
  });
});
