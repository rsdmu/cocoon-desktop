// Rows that move keep their figures, a total by name counts every row, and a long column is quick.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { takesLess } from "./_clock.mjs";
import { load } from "./_dist.mjs";

const { sheetActs } = await load("gateway/engine/sheetActs.js");
const { SheetWork } = await load("gateway/engine/sheetWork.js");
const { figures, numbersIn } = await load("gateway/engine/sheets.js");
const { sheetFromTable } = await load("gateway/engine/sheetTable.js");
const { SAY } = await load("gateway/engine/words.js");
const { applyDocOps, areasRead, moveRow, recalculate } = await import("@cocoon/shared");

const tab = (id, name, rows) => ({ id, name, charts: [], rows: rows.map((row) => row.map((v) => (typeof v === "string" && v.startsWith("=") ? { value: null, formula: v } : { value: v }))) });
const book = (rows, ...others) => recalculate([tab("s1", "List", rows), ...others]);
function after(sheets, lines) {
  const work = new SheetWork(sheets, sheets[0], numbersIn(figures(sheets)), "en");
  work.run(sheetActs(lines));
  const wrong = work.settle();
  const { sheets: out } = applyDocOps({ kind: "sheet", sheets }, work.edits().map((e) => e.op));
  return { work, wrong, out, values: out.map((s) => s.rows.map((r) => r.map((c) => c.error ?? c.value))), formulas: out[0].rows.map((r) => r.map((c) => c.formula ?? null)) };
}
const column = (rows, col) => rows.slice(1).map((row) => row[col] ?? null);

describe("rows in another order", () => {
  it("are left as they are when a formula reads another of them, and the cell is named", () => {
    const till = book([["Day", "Sold", "Spent", "Cash"], ["2026-02-02", 40, 0, "=B2-C2"], ["2026-02-03", 0, 25, "=D2+B3-C3"], ["2026-02-04", 60, 0, "=D3+B4-C4"]]);
    const { work, values, wrong } = after(till, "SORT A2:D4 BY A DESC\nTOTAL B");
    assert.deepEqual(work.unsorted, ["D3"]);
    assert.deepEqual(column(values[0], 3).slice(0, 3), [40, 15, 75]);
    assert.equal(values[0][4][1], 100, "the rest of the work is done");
    assert.deepEqual([wrong.length, work.refused], [0, 0]);
    assert.match(SAY.notSorted("en", "D3"), /did not sort: the formula in D3/);
    assert.match(SAY.notSorted("fr", "D3"), /pas trié : la formule de D3/);
    for (const rows of [
      [["Year", "Members", "Growth"], [2024, 50, null], [2025, 60, "=B3/B2-1"], [2026, 90, "=B4/B3-1"]],
      [["Month", "Paid", "So far"], ["May", 10, "=SUM($B$2:B2)"], ["June", 20, "=SUM($B$2:B3)"], ["July", 5, "=SUM($B$2:B4)"]],
    ]) assert.equal(after(book(rows), "SORT A2:C4 BY A DESC").work.unsorted.length, 1);
  });
  it("are left as they are too when a cell beside them stands between the two", () => {
    const list = book([["Name", "Hours", "Pay", null, "Bonus"], ["Zoe", 5, "=B2*10+E2", null, "=B2*2"], ["Al", 15, "=B3*10+E3", null, "=B3*2"]]);
    const { work, values, out } = after(list, "SORT A2:C3 BY A\nCOLOUR A2:A3 RED WHERE =B2>10");
    assert.deepEqual(out[0].rows.map((row) => row[0].fill ?? null), [null, null, "red"], "the row that is there, not the one of the order that was not made");
    assert.deepEqual([work.unsorted, values[0].slice(1)], [["C3"], [["Zoe", 5, 60, null, 10], ["Al", 15, 180, null, 30]]]);
  });
  it("what was asked of the first rows of that order is not done either", () => {
    const till = book([["Day", "Sold", "Cash"], [1, 40, "=B2"], [2, 10, "=C2+B3"], [3, 60, "=C3+B4"]]);
    const { work, out } = after(till, "SORT A2:C4 BY B DESC\nCOLOUR A2:C2 GREEN\nCOLOUR A2:C4 RED WHERE =B2>50");
    assert.equal(work.refused, 1);
    assert.deepEqual(out[0].rows.map((row) => row[0].fill ?? null), [null, null, null, "red"]);
  });
  it("move with what they read of themselves, of the whole table and of a cell beside it", () => {
    const { work, values, formulas } = after(book([["Name", "Hours", "Share", "Pay", null, "Rate"], ["Zoe", 5, "=B2/SUM($B$2:$B$4)", "=B2*$F$2", null, 20], ["Al", 15, "=B3/SUM($B$2:$B$4)", "=$B3*F2"], ["Kim", 30, "=B4/SUM($B$2:$B$4)", "=B4*F2"]]), "SORT A2:D4 BY A");
    assert.deepEqual(work.unsorted, []);
    assert.deepEqual(values[0].slice(1).map((row) => row.slice(0, 4)), [["Al", 15, 0.3, 300], ["Kim", 30, 0.6, 600], ["Zoe", 5, 0.1, 100]]);
    assert.equal(formulas[3][3], "=B4*$F$2");
  });
  it("a cell outside that reads one of them is told, and a sum of them all is not", () => {
    const list = book([["Name", "Score"], ["Zoe", 5], ["Al", 15], ["Total", "=SUM(B2:B3)"], [], ["Zoe has", "=B2"]], tab("s2", "Notes", [["=List!B3"], ["=SUM(List!B:B)"]]));
    const { work, values } = after(list, "SORT A2:B3 BY A");
    assert.deepEqual(work.moved, ["B6", "Notes!A1"]);
    assert.deepEqual(column(values[0], 0).slice(0, 3), ["Al", "Zoe", "Total"]);
  });
  it("rows that count themselves start again at one", () => {
    const { values } = after(book([["No", "Name"], ["=ROW()-1", "Zoe"], ["=ROW()-1", "Al"]]), "SORT A2:B3 BY B");
    assert.deepEqual(values[0].slice(1), [[1, "Al"], [2, "Zoe"]]);
  });
  it("a column of this answer that does not work everywhere is put right before it moves", () => {
    const { values, formulas, work } = after(book([["Name", "A", "B"], ["Zoe", 5, 0], ["Al", 15, 3], ["Kim", 30, 2], ["Lee", 8, 2]]), "CELL D1: Ratio\nFILL D2:D5: =B2/C2\nSORT A2:D5 BY D DESC");
    assert.deepEqual(values[0].slice(1).map((row) => [row[0], row[3]]), [["Kim", 15], ["Al", 5], ["Lee", 4], ["Zoe", ""]]);
    assert.equal(formulas[4][3], '=IFERROR(B5/C5,"")');
    assert.deepEqual(work.unread(), ["D5 (#DIV/0!)"]);
  });
  it("a formula taken out after a sort leaves the figure of the row that stands there now", () => {
    const { values } = after(book([["Name", "Cost", "Note"], ["Zoe", 5, "late"], ["Al", 15, "paid"], ["Kim", 30, "new"]]), "SORT A2:C4 BY A\nCELL C2: =NOPE(1)");
    assert.deepEqual(values[0].slice(1), [["Al", 15, "paid"], ["Kim", 30, "new"], ["Zoe", 5, "late"]]);
  });
});

describe("a total for each name", () => {
  it("counts names that a spreadsheet reads as signs", () => {
    const { values, work } = after(book([["Price", "Sold"], ["<10", 4], ["10-20", 6], ["<10", 3], ["B*", 1], ["BC", 2], ["?", 5]]), "TOTAL B BY A");
    assert.deepEqual(values[0].slice(1).map((row) => row.slice(3)).filter((row) => row[0]), [["<10", 7], ["10-20", 6], ["B*", 1], ["BC", 2], ["?", 5]]);
    assert.equal(work.refused, 0);
  });
  it("keeps the plain formula for plain names", () => {
    assert.match(after(book([["Team", "Sold"], ["Red", 4], ["Blue", 6], ["Red", 3]]), "TOTAL B BY A").formulas[1][4], /^=SUMIF\(/);
  });
  it("is taken out when it does not add up to the column", () => {
    const { values, work } = after(book([["Room", "Sold"], ["<5", 4], [7, 6], ["7", 3]]), "TOTAL B BY A");
    assert.equal(work.refused, 1);
    assert.deepEqual(values[0].map((row) => row.slice(2).filter((v) => v !== null)), [[], [], [], []]);
  });
});

describe("a long sheet", () => {
  it("is filled, sorted and coloured without holding the rest up", async () => {
    const long = book([["Item", "Qty", "Price"], ...Array.from({ length: 5000 }, (_, i) => [`Item ${(i * 7919) % 5000}`, (i % 13) + 1, ((i * 37) % 1000) / 10])]);
    await takesLess(4000, () => after(long, "FILL D2:D5001: =B2*C2\nSORT A2:D5001 BY D DESC\nCOLOUR A2:D5001 GREEN WHERE =D2>500"));
  });
});

describe("a new table", () => {
  const made = (text, given) => sheetFromTable(text, "T", new Set(given), "en");
  const table = (amount, price = "Price") => `| Item | Quantity | ${price} | Amount |\n|---|---|---|---|\n| Rope | 3 | 20 | ${amount} |\n| Tape | 4 | 5 | ${amount} |\n| Total | | | |`;
  it("reads the titles of its columns without brackets", () => {
    for (const [amount, price] of [["=Quantity*Price"], ["=quantity * unit price", "Unit price ($)"], ["=[Quantity]*Price"], ["=Quantity*Price", "Price (CAD)"]]) {
      const { sheet, wrong } = made(table(amount, price), [3, 20, 4, 5]);
      assert.deepEqual([wrong.length, ...sheet.rows.slice(1).map((row) => row[3].value)], [0, 60, 20, 80], amount);
    }
    const { sheet } = made("| Poste | Montant |\n|---|---|\n| Loyer | 900 |\n| Sous-total | =SUM(Montant) |\n| Rabais | =Sous-total*10% |", [900, 10]);
    assert.deepEqual(sheet.rows.slice(2).map((row) => row[1].value), [900, 90]);
  });
  it("adds up no prices when it does not know what multiplies them", () => {
    const { sheet, wrong } = made(table("=Qty*Cost"), [3, 20, 4, 5]);
    assert.ok(wrong.length >= 2);
    assert.deepEqual(sheet.rows[3].map((c) => c.value), ["Total", 7, null, null]);
  });
});

describe("the references of a formula", () => {
  it("follow a row, and only what is its own", () => {
    assert.equal(moveRow('=$B$3*C3+SUM(B3:C3)-H3+Other!B3&"B3"', "List", 2, 6, { from: 0, to: 3 }), '=$B$7*C7+SUM(B7:C7)-H3+Other!B3&"B3"');
    assert.equal(moveRow("=SUM(B2:B9)+B2", "List", 2, 6, { from: 0, to: 3 }), "=SUM(B2:B9)+B2");
    assert.deepEqual(areasRead("=A1+Other!B2:C3", "List").map(({ sheet, range }) => [sheet, range.startRow, range.endRow]), [["List", 0, 0], ["Other", 1, 2]]);
  });
});

describe("a column of amounts where some are words", () => {
  it("is ordered by the amounts that they hold, and the cells without one go last and are told", () => {
    const list = () => book([["Item", "Amount"], ["a", 900], ["x", "later"], ["b", "1 000 €"], ["c", "$50"], ["d", 70], ["e", null]]);
    for (const [order, names] of [["", ["c", "d", "a", "b", "x", "e"]], [" DESC", ["b", "a", "d", "c", "x", "e"]]]) {
      const { work, values } = after(list(), `SORT A2:B7 BY B${order}`);
      assert.deepEqual(column(values[0], 0), names);
      assert.equal(values[0][names.indexOf("b") + 1][1], "1 000 €", "the cell stays as it was");
      assert.deepEqual([...work.last], [`B${names.indexOf("x") + 2} (later)`]);
    }
    // Numbers of apartments are no amounts.
    const doors = after(book([["Who", "Door"], ["a", 3], ["b", "2B"], ["c", 2], ["d", 12]]), "SORT A2:B5 BY B");
    assert.deepEqual([column(doors.values[0], 0), doors.work.last.size], [["c", "b", "a", "d"], 0]);
    assert.match(SAY.putLast("en", "B6 (later)"), /Put last.*: B6 \(later\)\./);
    assert.match(SAY.putLast("fr", "B6 (later)"), /Mis à la fin.*: B6 \(later\)\./);
  });
});
