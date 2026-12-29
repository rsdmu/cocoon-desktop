import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { load } from "./_dist.mjs";

const { sheetActs } = await load("gateway/engine/sheetActs.js");
const { SheetWork } = await load("gateway/engine/sheetWork.js");
const { figures, numbersIn } = await load("gateway/engine/sheets.js");
const { totalsFor } = await load("gateway/engine/sheetTotals.js");
const { sheetFromTable } = await load("gateway/engine/sheetTable.js");
const { applyDocOps, recalculate } = await import("@cocoon/shared");

/** How many lines were not done, and how many changes are proposed. */
function work(rows, lines) {
  const sheets = recalculate([{ id: "s1", name: "Kennel", charts: [], rows: rows.map((r) => r.map((value) => (String(value).startsWith("=") ? { value: null, formula: value } : { value }))) }]);
  const one = new SheetWork(sheets, sheets[0], numbersIn(figures(sheets)), "en");
  one.run(sheetActs(lines));
  return { refused: one.refused, edits: one.edits().length };
}

/** The sheet once the lines are done and accepted. */
function after(rows, lines) {
  const sheets = recalculate([{ id: "s1", name: "Kennel", charts: [], rows: rows.map((r) => r.map((value) => (String(value).startsWith("=") ? { value: null, formula: value } : { value }))) }]);
  const work = new SheetWork(sheets, sheets[0], numbersIn(figures(sheets)), "en");
  work.run(sheetActs(lines));
  const wrong = work.settle();
  return { wrong, unread: work.unread(), rows: applyDocOps({ kind: "sheet", sheets }, work.edits().map((e) => e.op)).sheets[0].rows };
}
const column = (rows, c, what = "value") => rows.map((r) => r[c]?.[what]);
const dogs = (bath = [40, 50, 60, 70]) => [["Dog", "Stay", "Puppy"], ["Rex", bath[0], "yes"], ["Pip", bath[1], "no"], ["Moe", bath[2], "yes"], ["Zoe", bath[3], "yes"]];
const LESS = '\nCELL D1: Off\nCELL E1: Due\nFILL D2:D5: =IF(C2="yes",B2*10%,"")';

describe("a sum where one part has nothing to add", () => {
  it("counts the other parts, and its total counts every row", () => {
    const { rows, wrong } = after(dogs(), `${LESS}\nFILL E2:E5: =B2-D2\nTOTAL E`);
    assert.deepEqual(column(rows, 4), ["Due", 36, 50, 54, 63, 203]);
    assert.equal(rows[2][4].formula, "=SUM(B3)-SUM(D3)");
    assert.deepEqual(wrong, []);
    assert.deepEqual(column(after(dogs(), `${LESS}\nFILL E2:E5: =B2+D2`).rows, 4, "formula").slice(1, 3), ["=SUM(B2,D2)", "=SUM(B3,D3)"]);
  });
  it("at the first and the last row too", () => {
    const some = dogs().map((r, i) => (i ? [r[0], r[1], i === 1 || i === 4 ? "no" : "yes"] : r));
    const { rows } = after(some, `${LESS}\nFILL E2:E5: =B2-D2\nTOTAL E`);
    assert.deepEqual([rows[5][4].formula, rows[5][4].value], ["=SUM(E2:E5)", 209]);
  });
  it("a row without its figure still shows nothing, and is filled in later", () => {
    const { rows } = after(dogs([40, 50, null, 70]), `CELL D1: Fee\nCELL E1: Off\nCELL F1: Due\nFILL D2:D5: =IF(B2="","",B2*2)\nFILL E2:E5: =IF(C2="yes",D2*10%,"")\nFILL F2:F5: =D2+E2`);
    assert.deepEqual(column(rows, 5), ["Due", 88, 100, "", 154]);
    assert.equal(rows[3][5].formula, '=IF(D4="","",SUM(D4,E4))');
  });
  it("an empty answer among words is an answer", () => {
    const some = dogs().map((r, i) => (i === 2 ? [r[0], r[1], null] : r));
    assert.deepEqual(column(after(some, `${LESS}\nFILL E2:E5: =B2-D2`).rows, 4), ["Due", 36, 50, 54, 63]);
  });
  it("words instead of a figure are no nothing: the row is left out, and told", () => {
    const { rows, unread } = after(dogs([40, "ask Omar", 60, 70]), `${LESS.replace("B2*10%", "4")}\nFILL E2:E5: =B2-D2`);
    assert.deepEqual(column(rows, 4), ["Due", 36, "", 56, 66]);
    assert.deepEqual(unread, ["B3 (ask Omar)"]);
  });
  it("sums that work stay as they were written", () => {
    assert.deepEqual(column(after(dogs(), "CELL D1: Walk\nFILL D2:D5: 5\nFILL E2:E5: =B2+D2").rows, 4, "formula").slice(1), ["=B2+D2", "=B3+D3", "=B4+D4", "=B5+D5"]);
  });
});

describe("what is taken away is taken away once", () => {
  const make = (rows, given = "") => sheetFromTable(`| Item | Amount |\n|---|---|\n${rows}`, "Sheet", numbersIn(given), "en");
  const amounts = (made) => made.sheet.rows.slice(1).map((r) => r[1].value);
  it("in a new sheet", () => {
    const made = make("| Work | 200 |\n| Friend's rebate | =-B2*10% |\n| Left | =B2-B3 |\n| Half | =(B2-B3)/2 |", "200");
    assert.deepEqual(amounts(made), [200, -20, 180, 90]);
  });
  it("in a sheet that is there", () => {
    assert.equal(after([["Work", 200], ["Rebate", "=-B1*10%"], ["Left", null]], "CELL B3: =B1-B2").rows[2][1].value, 180);
  });
  it("a rebate without a sign, a sum of two, or a debt that became an amount is subtracted", () => {
    assert.deepEqual(amounts(make("| Work | 200 |\n| Rebate | =B2*10% |\n| Left | =B2-B3 |", "200")), [200, 20, 180]);
    assert.deepEqual(amounts(make("| In | 200 |\n| Out | 50 |\n| Change | =-B2+B3 |\n| Left | =B2-B4 |", "200 50")), [200, 50, -150, 350]);
    assert.deepEqual(amounts(make("| Balance | -30 |\n| Owed | =-B2 |\n| Cash | 100 |\n| Left | =B4-B3 |", "30 100")), [-30, 30, 100, 70]);
  });
});

describe("a new sheet and its second look", () => {
  const quote = (rows, given) => sheetFromTable(`| Item | Qty | Price | Amount |\n|---|---|---|---|\n${rows}`, "Sheet", numbersIn(given), "en");
  it("a quantity that is asked for again stays in its amount", () => {
    const made = quote("| Sitters | 15 | 20 | =B*C |\n| Leash, all in | | 45 | =B*C |", "3 sitters, 5 days, 20 a day, leash 45");
    assert.deepEqual(made.empty.map((e) => e.ref), ["B2"]);
    assert.deepEqual(made.sheet.rows.slice(1).map((r) => r[3].formula), ['=IF(B2="","",B2*C2)', "=C3"]);
  });
});

describe("a sum for each name", () => {
  const sales = [["Day", "Stall", "Cones", "Cups"], ["Mon", "Pier", 4, 1], ["Tue", "Park", 6, null], ["Thu", null, 7, 3], ["Wed", "pier", 5, 2], ["Total", null, "=SUM(C2:C5)", null]];
  const beside = (rows) => rows.map((r) => r.slice(5).map((c) => c.value));
  it("stands in a small table beside, with one line for each and one for the rows without a name", () => {
    const { rows, wrong } = after(sales, "TOTAL C, D BY B");
    assert.deepEqual(beside(rows).slice(0, 4), [["Stall", "Cones", "Cups"], ["Pier", 9, 3], ["Park", 6, 0], ["(blank)", 7, 3]]);
    assert.deepEqual([rows[1][6].formula, rows[3][7].formula, rows[1][4]?.value ?? null, wrong], ["=SUMIF($B$2:$B$5,$F2,C$2:C$5)", '=SUMIF($B$2:$B$5,"",D$2:D$5)', null, []]);
    assert.equal(rows[0][5].bold, true);
    assert.deepEqual(rows[5].map((c) => c.value).slice(0, 4), ["Total", null, 22, null], "the total of the table stays");
  });
  it("comes with the sort before it, and is said in the ways a model has", () => {
    const { rows } = after(sales, "SORT A2:D5 BY B TOTAL D BY B2:B5");
    assert.deepEqual(beside(rows).slice(0, 3), [["Stall", "Cups"], ["Park", 0], ["Pier", 3]]);
    assert.deepEqual(sheetActs("TOTAL C PAR B\nTOTAL C, D BY column B\nTOTAL C\nTOTAL BY").map((a) => [a.columns, a.by]), [[[2], 1], [[2, 3], 1], [[2], null], [[76], null]]);
  });
  it("two names are one when a spreadsheet takes them for one", () => {
    const rows = [["Owner", "Fee"], ["Rene", 4], ["RENE", 5], ["René", 6], [null, null], ["Omar", 1]];
    assert.deepEqual(after(rows, "TOTAL B BY A").rows.map((r) => r.slice(3).map((c) => c.value)).slice(0, 4), [["Owner", "Fee"], ["Rene", 9], ["René", 6], ["Omar", 1]]);
  });
  it("adds no line for nothing, no column for the names, and no titles where there are none", () => {
    const small = (rows, line) => after(rows, line).rows.map((r) => r.slice(rows[0].length + 1).map((c) => c.value)).filter((r) => r.length);
    assert.deepEqual(small([["Day", "Stall", "Cones"], ["Mon", "Pier", 4], ["Tue", null, null]], "TOTAL C BY B"), [["Stall", "Cones"], ["Pier", 4]]);
    assert.deepEqual(small([["Year", "Fee"], [2030, 4], [2030, 5], [2031, 6]], "TOTAL A, B BY A"), [["Year", "Fee"], [2030, 9], [2031, 6]]);
    assert.deepEqual(small([["Rex", 4], ["Pip", 5], ["Rex", 6]], "TOTAL B BY A"), [["Rex", 10], ["Pip", 5]]);
  });
  it("looks like the columns it comes from, and speaks French", () => {
    const day = (value) => ({ value, format: "date" });
    const sheet = { id: "s1", name: "K", charts: [], rows: [[{ value: "Jour" }, { value: "Prix" }], [day("2031-01-02"), { value: 4, format: "currency" }], [{ value: null }, { value: 5, format: "currency" }]] };
    const one = new SheetWork([sheet], sheet, new Set(), "fr");
    one.run(sheetActs("TOTAL B BY A"));
    const [, first, second] = one.result()[0].rows;
    assert.deepEqual([first[3].format, first[4].format, first[4].value, second[3].value, second[4].value], ["date", "currency", 4, "(vide)", 5]);
  });
  it("is no table when there is nothing to add, no name, or a subtotal that would be added too", () => {
    const refused = (text, rows = sales) => work(rows, text).refused;
    assert.deepEqual([refused("TOTAL A BY B"), refused("TOTAL C BY E"), refused("TOTAL C BY B")], [1, 1, 0]);
    const parts = (name) => [["Day", "Stall", "Cones"], ["Mon", "Pier", 4], ["Subtotal", null, "=SUM(C2:C2)"], ["Tue", name, 6], ["Wed", "Park", 5]];
    assert.deepEqual([refused("TOTAL C BY B", parts(null)), refused("TOTAL C BY B", parts("Bay"))], [1, 0]);
    const named = parts(null).map((r) => (r[0] === "Subtotal" ? [null, "Subtotal", r[2]] : r));
    assert.equal(refused("TOTAL C BY B", named), 0, "a subtotal that says so in that column");
    const names = (n) => [["Dog", "Fee"], ...Array.from({ length: n }, (_, i) => [`Dog ${i}`, 1])];
    assert.deepEqual([refused("TOTAL B BY A", names(61)), refused("TOTAL B BY A", names(60))], [1, 0]);
  });
});

describe("a total that is there", () => {
  it("is not written again, and is no fault", () => {
    const rows = [["Dog", "Fee"], ["Rex", 4], ["Pip", 5], ["Total", "=SUM(B2:B3)"]];
    assert.deepEqual(work(rows, "TOTAL B2:B3"), { refused: 0, edits: 0 });
    assert.equal(work(rows, "TOTAL A").refused, 1);
  });
  it("is not the title « Total » of a column", () => {
    const { rows } = after([["Dog", "Walks", "Total"], ["Rex", 4, 40], ["Pip", 5, 50]], "TOTAL B, C");
    assert.deepEqual(rows[3].map((c) => c.value), ["Total", 9, 90]);
    const sheet = (rows) => ({ id: "s1", name: "K", charts: [], rows: rows.map((r) => r.map((value) => ({ value }))) });
    const places = (rows) => totalsFor(sheet(rows), "SUM", "en").flatMap(({ op }) => op.cells.map((c) => [c.row, c.col, c.cell.value]));
    assert.deepEqual(places([["Dog", "Total"], ["Rex", 40], ["Pip", 50], ["Total", null]]), [[3, 1, 90]], "the line for it is there, and empty");
    assert.deepEqual(places([["Dog", "Town", "Note", "Fee", "Walks"], ["Rex", "Hull", "old", 4, 1], ["Pip", "Bath", "shy", 5, 2], ["Total", "both", "so far", 9, null]]), [[3, 4, 3]], "with words in it");
    const named = after([["Kennel fees"], ["Dog", "Walks", "Total"], ["Rex", 4, 40], ["Pip", 5, 50]], "TOTAL B, C");
    assert.deepEqual(named.rows[4].map((c) => c.value), ["Total", 9, 90]);
  });
});

it("the total of a new tab may stand on the line that makes it, and its two tests may each have their sign", () => {
  const sheets = [{ id: "s1", name: "K", charts: [], rows: dogs().map((r) => r.map((value) => ({ value }))) }];
  const one = new SheetWork(sheets, sheets[0], new Set([45]), "en");
  one.run(sheetActs('COPY A1:C5 TO Puppies WHERE =C2="yes" AND =B2>45 SORT BY B TOTAL B'));
  assert.deepEqual(one.result().at(-1).rows.map((r) => [r[0].value, r[1].value]), [["Dog", "Stay"], ["Moe", 60], ["Zoe", 70], ["Total", 130]]);
});

it("a total has its name once in its row", () => {
  const rows = [["Day", "Dock", "Boats"], ["Mon", "East", 4], ["Tue", "West", 6]];
  assert.deepEqual(after(rows, "CELL A4: Total boats\nTOTAL C").rows[3].map((c) => c.value), ["Total boats", null, 10]);
  assert.deepEqual(after(rows, "TOTAL C").rows[3].map((c) => c.value), [null, "Total", 10]);
});

it("words under the last number of a column are in the sum's range, and are told as not counted", () => {
  const sheet = (rows) => ({ id: "s1", name: "K", charts: [], rows: rows.map((r) => r.map((value) => ({ value }))) });
  const sums = (rows) => totalsFor(sheet(rows), "SUM", "en").flatMap(({ op }) => op.cells.flatMap((c) => c.cell.formula ?? []));
  const bills = [["Item", "Amount"], ["Rent", 1200], ["Gas", 300], ["Water", "environ 80"]];
  assert.deepEqual(sums(bills), ["=SUM(B2:B4)"]);
  assert.deepEqual(after(bills, "TOTAL B").unread, ["B4 (environ 80)"]);
  assert.deepEqual(sums([...bills, ["Total", null]]), ["=SUM(B2:B4)"]);
  assert.deepEqual(sums([["Item", "Amount"], ["Rent", 1200], ["Gas", 300], ["Total", 1500], ["Paid by", "Ana"]]), []);
});
