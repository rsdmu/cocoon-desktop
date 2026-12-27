import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { load } from "./_dist.mjs";

const { sheetActs } = await load("gateway/engine/sheetActs.js");
const { asksColour } = await load("gateway/engine/intent.js");
const { SheetWork } = await load("gateway/engine/sheetWork.js");
const { figures, numbersIn } = await load("gateway/engine/sheets.js");
const { totalsFor } = await load("gateway/engine/sheetTotals.js");
const { unreadIn } = await load("gateway/engine/sheetRows.js");
const { sheetFromTable } = await load("gateway/engine/sheetTable.js");
const { applyDocOps } = await import("@cocoon/shared");

const cell = (value) => (value && typeof value === "object" ? value : { value });
const book = (...rows) => [{ id: "s1", name: "Shop", charts: [], rows: rows.map((r) => r.map(cell)) }];
/** The sheets once every proposal is accepted, and what the person is told. */
function after(sheets, lines) {
  const work = new SheetWork(sheets, sheets[0], numbersIn(figures(sheets)), "en");
  work.run(sheetActs(lines));
  work.settle();
  const unread = work.unread();
  const { sheets: now } = applyDocOps({ kind: "sheet", sheets }, work.edits().map((e) => e.op));
  return { now, unread, refused: work.refused, copies: work.copies, extents: work.extents, values: now.map((s) => s.rows.map((r) => r.map((c) => c.value))) };
}
const column = (sheet, c) => sheet.rows.map((r) => r[c]?.value ?? null);

describe("a small table right beside a long one", () => {
  const trips = (...beside) => book(["Day", "Boat", "Fee"], ...["Gull", "Tern", "Gull", "Skua", "Gull", "Tern", "Loon", "Gull", "Tern"].map((boat, i) => [i + 1, boat, 5]), ...beside);
  const count = 'CELL D1: Boat\nCELL E1: Trips\nCELL D2: Loon\nCELL D3: Tern\nCELL D4: Gull\nFILL E2:E4: =COUNTIF($B$2:$B$10,D2)\n';
  it("is sorted alone, and its total stands right under it", () => {
    const once = after(trips(), `${count}TOTAL E\nSORT D2:E4 BY E DESC`);
    assert.deepEqual([column(once.now[0], 3).slice(0, 6), column(once.now[0], 4).slice(0, 6)], [["Boat", "Gull", "Tern", "Loon", "Total", null], ["Trips", 4, 3, 1, 8, null]]);
    assert.deepEqual([column(once.now[0], 0), once.extents], [["Day", 1, 2, 3, 4, 5, 6, 7, 8, 9], ["D2:E4"]]);
  });
  it("is not taken for one when it is a part of the table", () => {
    const names = (r) => r.values[0].slice(1).map((row) => row[0]);
    const whole = [["Name", "Paid", "Fee"], ["Theo", 1, 5], ["Bea", 2, 6], ["Cy", 3, 7]];
    const taxed = after(book(...whole, [null, "Tax", 2], [null, "Fees", 1], [null, "Total", 21]), "SORT A2:B4 BY A");
    assert.deepEqual(taxed.values[0].slice(1, 4), [["Bea", 2, 6], ["Cy", 3, 7], ["Theo", 1, 5]], "the amounts under it do not part a table");
    assert.deepEqual(names(after(trips(), "SORT B2:C4 BY B")).slice(0, 3), [1, 3, 2], "the first rows of a longer table move whole");
    assert.deepEqual(names(after(trips(), "SORT B2:B4 BY B")).slice(0, 3), [1, 3, 2], "one column is no table");
    const paid = book(["Name", "Fee", "Due"], ...["Theo", "Bea", "Cy", "Dee", "Eli", "Flo", "Gus", "Hal"].map((n) => [n, 5, 5]));
    const added = after(paid, "CELL D1: Paid\nCELL E1: Left\nFILL D2:D9: =B2\nFILL E2:E9: =C2-D2\nTOTAL D:E");
    assert.deepEqual(added.values[0][9], [null, null, "Total", 40, 0], "new columns as long as the table have their total under it");
    const some = trips().map((s) => ({ ...s, rows: s.rows.map((r, i) => [...r, cell(["Tip", 3, 1, 2][i] ?? null), cell(["Extra", 1, 1, 1][i] ?? null)]) }));
    assert.deepEqual(after(some, "TOTAL D:E").values[0][10], [null, null, "Total", 6, 3], "columns that are not full yet were there before");
    assert.deepEqual(names(after(some.map((s) => ({ ...s, rows: s.rows.map((r) => r.slice(0, 4)) })), "SORT D2:D4 BY D")).slice(0, 3), [2, 3, 1], "and one of them is sorted with its rows");
  });
});

describe("the rows that belong together", () => {
  it("a colour, a bold name and a format move with their row", () => {
    const { now } = after(book(["Name", "State"], [{ value: "Theo", fill: "green" }, { value: "open", fill: "green" }], [{ value: "Bea", bold: true }, "open"], ["Cy", { value: null, fill: "yellow" }]), "SORT A2:B4 BY A");
    assert.deepEqual(now[0].rows.slice(1).map((r) => [r[0].value, r[0].fill, Boolean(r[0].bold), r[1].fill]), [["Bea", undefined, true, undefined], ["Cy", undefined, false, "yellow"], ["Theo", "green", false, "green"]]);
  });
  it("sorting one table leaves the one beside it, and widens a range that cuts its own", () => {
    const rows = [["Client", "City", null, "Zone", "Fee"], ["Oak", "Laval", null, "North", 5], ["Elm", "Gaspé", null, "South", 9], ["Ash", "Alma", null, "East", 7]];
    const { values: [v] } = after(book(...rows), "SORT A2:A4 BY A");
    assert.deepEqual(v.map((r) => r.slice(0, 2)), [["Client", "City"], ["Ash", "Alma"], ["Elm", "Gaspé"], ["Oak", "Laval"]]);
    assert.deepEqual(v.map((r) => r.slice(3)), rows.map((r) => r.slice(3)));
    assert.equal(after(book(...rows), "SORT A2:B4 BY E").refused, 1, "a key of the other table");
  });
  it("a table under another one is not mixed with it", () => {
    const rows = [["Client", "Due"], ["Oak", 30], ["Elm", 10], [], ["Zone", "Fee"], ["North", 5], ["East", 2]];
    assert.deepEqual(column(after(book(...rows), "SORT A2:B40 BY B").now[0], 0), ["Client", "Elm", "Oak", null, "Zone", "North", "East"]);
    assert.deepEqual(column(after(book(...rows), "FILL C2:C40: =B2*2").now[0], 2), [null, 60, 20, null, null, null, null]);
  });
  it("a client whose name starts like a total is a client; a total is a total whatever its words", () => {
    const rows = [["Client", "State", "Due"], ["Total Fitness", "Late", 40], ["Birch", "Paid", 10], ["Totaux Boutique", "Late", 25]];
    const { values } = after(book(...rows), 'COPY A1:C4 TO Late WHERE =B2="Late" SORT BY A\nSORT A2:C4 BY C');
    assert.deepEqual(values[1].map((r) => r[0]), ["Client", "Total Fitness", "Totaux Boutique"]);
    assert.deepEqual(column({ rows: values[0].map((r) => r.map(cell)) }, 0), ["Client", "Birch", "Totaux Boutique", "Total Fitness"]);
    for (const label of ["Total", "Total:", "TOTAL (before tax)", "Sous-total", "Total des ventes"]) {
      const { values: [v] } = after(book(["Item", "Due"], ["Oak", 30], ["Elm", 10], [label, 40]), "SORT A2:B4 BY A");
      assert.deepEqual(v.map((r) => r[0]), ["Item", "Elm", "Oak", label]);
    }
  });
  it("a new table with such a client adds everybody up", () => {
    const { sheet } = sheetFromTable("| Client | Due |\n|---|---|\n| Oak | 30 |\n| Total Fitness | 40 |\n| Elm | 10 |\n| Total | =SUM(B) |", "S", numbersIn("30 40 10"), "en");
    assert.equal(sheet.rows[4][1].value, 80);
    assert.equal(sheet.rows[2][0].bold, undefined);
  });
  it("a condition with « $ » is read row by row, and one that no row changes is refused", () => {
    const rows = [["Client", "State", "Due", null, 20], ["Oak", "Late", 30], ["Elm", "Paid", 10], ["Ash", "Late", 5]];
    const names = (where) => after(book(...rows), `COPY A1:C4 TO Pick WHERE ${where}`).values[1]?.slice(1).map((r) => r[0]);
    assert.deepEqual(names('=$B$2="Late"'), ["Oak", "Ash"]);
    assert.deepEqual(names("=C2>$E$1"), ["Oak"], "an amount beside the table keeps its place");
    assert.deepEqual(names("=$E$1<C2"), ["Oak"]);
    assert.equal(names("=$E$1>5"), undefined);
  });
  it("an amount in words is told with its place, and one that is not there yet is not", () => {
    const rows = [["Item", "Cost", "Qty"], ["Lamp", 6, 2], ["Rug", "around 25", 1], ["Vase", null, 3], ["Desk", 8, 1], ["Sofa", 9, 1], ["Chair", 4, 2]];
    const { unread, now } = after(book(...rows), "FILL D2:D7: =B2*C2\nTOTAL D");
    assert.deepEqual(unread, ["B3 (around 25)"]);
    assert.deepEqual(column(now[0], 3).map((v) => v || null), [null, 12, null, null, 8, 9, 8, 37]);
    assert.deepEqual(after(book(...rows), "TOTAL B").unread, ["B3 (around 25)"]);
    assert.deepEqual(after(book(["Item", "Cost"], ["Rug", "about 7"], ["Lamp", 6], ["Desk", 8]), "TOTAL B").unread, ["B2 (about 7)"]);
    assert.deepEqual(after(book(["Item", "2025 cost"], ["Lamp", 6], ["Desk", 8]), "TOTAL B").unread, [], "a title with a year is a title");
    const shifts = book(["Boat", "Out", "Back", "Fee"], ["Gull", "08:00", "10:30", 4], ["Tern", "09:00", null, 4], ["Skua", "09:15", "11:00", 4], ["Loon", "noon", "13:00", 4], ["Ibis", "10:00", "11:00", 4]);
    const both = after(shifts, 'FILL E2:F6: =IF(C2="","",(C2-B2)*24)\nFILL F2:F6: =IF(C2="","",(C2-B2)*24)*D2');
    assert.deepEqual(both.now[0].rows.slice(1).map((r) => [r[4].value, r[5].value]), [[2.5, 10], ["", ""], [1.75, 7], ["", ""], [1, 4]], "the second line keeps its own formula where a row lacks an hour");
    assert.deepEqual(both.unread, ["B5 (noon)"], "an hour is read, a word is not");
    const days = after(book(["Boat", "Out", "Back"], ["Gull", "2031-05-02", "2031-05-04"], ["Tern", "2031-05-03", "soon"], ["Skua", "2031-05-03", "2031-05-06"]), "FILL D2:D4: =C2-B2");
    assert.deepEqual([column(days.now[0], 3).slice(1), days.unread], [[2, "", 3], ["C3 (soon)"]]);
    assert.deepEqual(after(book(["Item", "A", "B"], ["Lamp", 6, 2], ["Desk", 8, 0], ["Rug", 9, 3]), "FILL D2:D4: =B2/C2").unread, ["D3 (#DIV/0!)"]);
    const gains = after(book(["Boat", "Was", "Now"], ["Gull", 10, 14], ["Tern", 10, null], ["Skua", 10, 11]), 'CELL D1: Gain\nFILL D2:D4: =IF(C2="","",C2/B2-1)\nCOPY A1:D4 TO Up WHERE =D2>20%\nCOPY A1:D4 TO Not WHERE =NOT(D2>=20%)');
    assert.deepEqual(gains.now.slice(1).map((s) => column(s, 0)), [["Boat", "Gull"], ["Boat", "Tern", "Skua"]], "what shows nothing yet is not more than a number");
    const [sheet] = book(...rows);
    assert.deepEqual(totalsFor(sheet, "SUM", "en").flatMap((e) => e.op.cells).flatMap((c) => unreadIn(sheet, c.cell.formula ?? "", false)), ["B3 (around 25)"], "totals without a model");
  });
  it("words are not larger than a number: the row is told, not chosen", () => {
    const { values, unread } = after(book(["Client", "Due"], ["Oak", 30], ["Elm", "maybe 5"], ["Ash", 5]), "COPY A1:B4 TO Big WHERE =B2>15");
    assert.deepEqual(values[1].map((r) => r[0]), ["Client", "Oak"]);
    assert.deepEqual(unread, ["B3 (maybe 5)"]);
  });
  it("one look for a column: a subtraction is never a share, a division is one on every row or on none", () => {
    const rows = [["Item", "Cost", "Price"], ["Lamp", 1.125, 2.5], ["Rug", 1.333, 3], ["Vase", 3, 4]];
    const looks = (lines) => after(book(...rows), lines).now[0].rows.slice(1).map((r) => r[3].format);
    assert.deepEqual(looks("CELL D1: Margin\nFILL D2:D4: =C2-B2"), ["number", "number", "number"]);
    assert.deepEqual(looks("CELL D1: Margin\nFILL D2:D4: =(C2-B2)/C2"), ["percent", "percent", "percent"]);
    assert.deepEqual(looks("CELL D1: Margin\nFILL D2:D4: =C2/(B2-1)"), ["number", "number", "number"]);
  });
  it("a formula of the person keeps its look when its row moves", () => {
    const { now } = after(book(["Item", "Ratio"], ["Rug", { value: 1 / 3, formula: "=1/3" }], ["Lamp", { value: 1 / 7, formula: "=1/7" }]), "SORT A2:B3 BY A");
    assert.deepEqual(now[0].rows.slice(1).map((r) => [r[0].value, r[1].format]), [["Lamp", undefined], ["Rug", undefined]]);
  });
  it("a column stops at the end of its table: nothing is written beside a note", () => {
    for (const gap of [[], [[]]]) {
      const { now } = after(book(["Item", "Cost"], ["Lamp", 6], ["Rug", 30], ...gap, ["Delivery is not in these costs"]), "FILL C2:C40: =B2*2");
      assert.deepEqual(column(now[0], 2).filter((v) => v !== null), [12, 60]);
    }
    const note = "Delivery is not in these costs";
    assert.deepEqual(column(after(book(["Item", "Cost"], ["Rug", 30], ["Lamp", 6], [], [note]), "SORT A2:B40 BY A").now[0], 0), ["Item", "Lamp", "Rug", null, note]);
    const names = after(book(["Name"], ["Ann"], ["Bo"], ["Cy"]), "FILL B2:B40: to call").now[0];
    assert.deepEqual(column(names, 1), [null, "to call", "to call", "to call"], "a list of one column is a table");
  });
  it("a column whose range starts on the titles still gives each row its own figure", () => {
    const rows = [["Item", "Cost"], ["Bowl", 3], ["Jug", 11], ["Cup", 2]];
    const made = (line, sheet = rows) => column(after(book(...sheet), line).now[0], 2);
    for (const formula of ["=B2*2", "=$B2*2", "=$B$2*2", "=B1*2", "=IF(B2=\"\",\"\",B2*2)"]) assert.deepEqual(made(`FILL C1:C4: ${formula}`), [null, 6, 22, 4], formula);
    assert.deepEqual(made("FILL C3:C6: =B5*2", [["Shop costs"], [], ...rows]), [null, null, null, 6, 22, 4], "under a name and an empty line");
    assert.deepEqual(made("FILL C3:C4: =B2*2"), [null, null, 6, 22], "the row above, asked for on a row of data, stays the row above");
    assert.deepEqual(column(after(book(["Item", "Cost", null, "Rate"], ["Bowl", 3, null, 5], ["Jug", 11]), "FILL C1:C3: =B2*$D$2").now[0], 2), [null, 15, 55]);
  });
  it("a column written far from the table it reads finds it, from the titles too", () => {
    const rows = [["Item", "Cost"], ["Bowl", 3], ["Jug", 11]];
    for (const line of ["FILL F1:F3: =B2*2", "FILL F2:F3: =B2*2"]) assert.deepEqual(column(after(book(...rows), line).now[0], 5), [null, 6, 22], line);
  });
  it("titles over words alone stay in place under the name of the table, and what was sorted is said", () => {
    const guests = [["Wedding"], [], ["Guest", "Dish"], ["Zoe", "fish"], ["Ali", "rice"]];
    const { values: [v], extents } = after(book(...guests), "SORT A3:B5 BY A");
    assert.deepEqual(v.map((r) => r[0]), ["Wedding", undefined, "Guest", "Ali", "Zoe"]);
    assert.deepEqual(extents, ["A4:B5"]);
    assert.deepEqual(after(book(...guests), "SORT A4:B5 BY A").extents, [], "the model left the titles out itself");
    assert.deepEqual(after(book(...guests), 'COPY A3:B5 TO Fish WHERE =B4="fish"').values[1], [["Guest", "Dish"], ["Zoe", "fish"]]);
    const spaced = after(book(["Guest", "Dish"], [], ["Zoe", "fish"], ["Ali", "rice"]), 'SORT A3:B4 BY A\nCOPY A3:B4 TO Fish WHERE =B3="fish"');
    assert.deepEqual(spaced.values[0].map((r) => r[0]), ["Guest", undefined, "Ali", "Zoe"], "titles, an empty line, then the guests");
    assert.deepEqual(spaced.values[1], [["Guest", "Dish"], ["Zoe", "fish"]]);
  });
  it("a sort that leaves something beside or under it says what it sorted, a plain one says nothing", () => {
    const area = (rows, line) => after(book(...rows), line).extents;
    assert.deepEqual(area([["Child", null, "Fee"], ["Uma", null, 9], ["Lou", null, 4]], "SORT A2:A3 BY A"), ["A2:A3"]);
    assert.deepEqual(area([["Child", "Fee"], ["Uma", 9], ["Lou", 4], ["Eve", 7]], "SORT A2:B3 BY A"), ["A2:B3"]);
    assert.deepEqual(area([["Child", "Town"], ["Uma", "Laval"], [], ["Lou", "Alma"]], "SORT A2:B4 BY A"), ["A2:B4"]);
    assert.deepEqual(area([["Child", "Town"], ["Uma", "Laval"], ["Lou", "Alma"]], "SORT A1:B3 BY A"), ["A2:B3"], "titles in words alone, taken for data by the model");
    for (const plain of [[["Child", "Fee"], ["Uma", 9], ["Lou", 4], ["Total", 13]], [["Child", "Town"], ["Uma", "Laval"], ["Lou", "Alma"]]]) assert.deepEqual(area(plain, "SORT A2:B4 BY A"), []);
  });
  it("a new tab is said to be a copy", () => {
    assert.deepEqual(after(book(["Client", "Due"], ["Oak", 30], ["Elm", 10]), "COPY A1:B3 TO Large WHERE =B2>20").copies, ["Large"]);
  });
  it("a colour is an act only when a colour is asked for", () => {
    for (const yes of ["Highlight the unpaid ones", "mark overdue invoices in red", "Can you colour the rows that are done?", "mets les retards en rouge", "Surligne les montants de plus de 100", "make the empty cells yellow"]) assert.equal(asksColour(yes), true, yes);
    for (const no of ["raise the green chair to 40", "ajoute deux caisses de vin blanc et rouge à 18", "Add a column for the colour of each car", "sort by colour", "remplace la peinture verte par la bleue"]) assert.equal(asksColour(no), false, no);
  });
});
