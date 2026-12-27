import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { load } from "./_dist.mjs";

const { mended, sheetActs, writtenAgain } = await load("gateway/engine/sheetActs.js");
const { SheetWork } = await load("gateway/engine/sheetWork.js");
const { dollarsIn, figures, known, numbersIn } = await load("gateway/engine/sheets.js");
const { sheetFromTable } = await load("gateway/engine/sheetTable.js");
const { forEachRow, joined } = await load("gateway/engine/sheetRows.js");
const { applyDocOps } = await import("@cocoon/shared");

const book = (rows) => [{ id: "s1", name: "Boats", charts: [], rows: rows.map((r) => r.map((value) => (typeof value === "string" && value.startsWith("=") ? { value: 0, formula: value } : { value }))) }];
/** What the sheet holds after one try, or after a second one that corrects it. */
function after(rows, first, { second, given = "", locale = "en" } = {}) {
  const sheets = book(rows);
  const attempt = (acts, told = []) => {
    const work = new SheetWork(sheets, sheets[0], numbersIn(`${figures(sheets)}\n${given}`), locale, new Set(told));
    work.run(acts);
    return { work, wrong: work.settle() };
  };
  let made = attempt(sheetActs(first));
  if (second) {
    const [told, again] = [made.wrong.map((w) => w.ref), sheetActs(second)];
    made = attempt(mended(sheetActs(first), again, told), writtenAgain(told, again));
  }
  const content = applyDocOps({ kind: "sheet", sheets }, made.work.edits().map((e) => e.op));
  return { wrong: made.wrong, refused: made.work.refused, sheets: content.sheets, values: content.sheets.map((s) => s.rows.map((r) => r.map((c) => c.error ?? c.value))) };
}
const column = (values, c) => values.map((r) => r[c]);
const boats = () => [["Boat", "Owner", "Days", "Fee"], ["Gull", "Ines", 3, 12], ["Tern", "Omar", 5, 10], ["Skua", "Ines", null, null], ["Loon", "Paul", 2, 9]];

describe("the forms a line can have", () => {
  it("an address and a formula are enough, but not when they repeat what was told", () => {
    const acts = sheetActs("E2: =C2*D2\n- `E3:E5: =C3*D3`\nE4: =NOPE(C4) → #NAME?\nE5: the fee");
    assert.deepEqual(acts.map((a) => [a.act, a.at.startRow, a.at.endRow]), [["cell", 1, 1], ["fill", 2, 4]]);
  });
  it("a range of columns is added up, under the rows it names", () => {
    assert.deepEqual(sheetActs("TOTAL C:E\nTOTAL C2:D4\nTOTAL B, D").map((a) => [a.columns, a.end]), [[[2, 3, 4], null], [[2, 3], 3], [[1, 3], null]]);
    const two = [["Boat", "Days", null, "Owner", "Boats"], ["Gull", 3, null, "Ines", 2], ["Tern", 5, null, "Omar", 1], ["Skua", 4], ["Loon", 2]];
    for (const line of ["TOTAL E2:E3", "TOTAL E"]) {
      const { values } = after(two, `${line}\nTOTAL B`);
      assert.deepEqual([values[0][3][4], values[0][3][3], values[0][5][1]], [3, "Total", 14], line);
    }
    assert.deepEqual(column(after(boats(), "TOTAL D2:D3").values[0], 3), ["Fee", 12, 10, null, 9, 31], "a total is not written in a line of data");
  });
  it("lines for one row each stay on their row; one alone goes down", () => {
    const rows = [["Boat", "Fee"], ["Gull", 12], ["Tern", 10], ["Total", "=SUM(B2:B3)"], ["Tax", "=B4*5%"], [], ["Paid in June"]];
    const two = after(rows, "FILL B4: =SUM(B2:B3)*2\nFILL B5: =B4*10%").values[0];
    assert.deepEqual([two[3][1], two[4][1], two[6][1]], [44, 4.4, undefined]);
    const list = [["Boat", "Fee"], ["Gull", 12], ["Tern", 10], ["Tax", null], ["Deposit", null], ["Key", 7]];
    assert.deepEqual(column(after(list, "FILL B4: =B2*5%\nFILL B5: =B3*2").values[0], 1), ["Fee", 12, 10, 0.6, 20, 7]);
    const one = after(rows, "FILL B4: =SUM(B2:B3)*2").values[0];
    assert.deepEqual([one[3][1], one[6][1]], [44, undefined], "a total row is one cell");
    assert.deepEqual(column(after(boats(), "CELL E1: Due\nFILL E2: =C2*D2").values[0], 4), ["Due", 36, 50, 0, 18]);
  });
  it("without a formula, the first row goes down", () => {
    const { values, refused } = after(boats(), "CELL E2: =C2*D2\nCELL F2: =E2+1\nFILL E2:F5");
    assert.deepEqual(values[0].slice(1).map((r) => [r[4], r[5]]), [[36, 37], [50, 51], [0, 1], [18, 19]]);
    assert.equal(refused, 0);
    assert.equal(after(boats(), "FILL B2:B5").refused, 1, "words do not go down");
  });
  it("a remark is not written in the sheet, words in brackets are", () => {
    assert.deepEqual(sheetActs("CELL E1: (no new column is needed)\nCELL F1: (aucune colonne à ajouter)\nCELL G1: (northern dock)\nCELL H1: Not paid").map((a) => a.value), ["(northern dock)", "Not paid"]);
  });
});

describe("a second try", () => {
  it("corrects a line in its place, so that the total after it is right", () => {
    const first = "CELL E1: Due\nFILL E2:E5: =WHOLE(C2)*D2\nTOTAL E";
    assert.equal(after(boats(), first).refused, 5);
    for (const second of ["FILL E2:E5: =INT(C2)*D2", "E2: =INT(C2)*D2\nE3: =INT(C3)*D3\nE4: =INT(C4)*D4\nE5: =INT(C5)*D5"]) {
      const { values, refused } = after(boats(), first, { second });
      assert.deepEqual([column(values[0], 4), refused], [["Due", 36, 50, 0, 18, 104], 0], second);
    }
  });
  it("puts what is new where it is written, and leaves the other lines alone", () => {
    const order = (second) => mended(sheetActs("CELL A9: x\nTOTAL C\nTOTAL D"), sheetActs(second)).map((a) => a.value ?? a.columns);
    assert.deepEqual(order("CELL A9: z\nTOTAL D\nCELL A8: y"), ["z", [2], [3], "y"]);
    assert.deepEqual(order("CELL A8: y\nTOTAL D"), ["x", [2], "y", [3]]);
  });
  it("a figure that goes to the right column leaves the wrong one, before the rows move", () => {
    const { values, refused } = after(boats(), "CELL B4: 9\nSORT A2:D5 BY A", { given: "Skua pays 9", second: "CELL D4: 9\nSORT A2:D5 BY A" });
    assert.deepEqual([values[0].map((r) => [r[0], r[1], r[3]]), refused], [[["Boat", "Owner", "Fee"], ["Gull", "Ines", 12], ["Loon", "Paul", 9], ["Skua", "Ines", 9], ["Tern", "Omar", 10]], 0]);
    assert.equal(after(boats(), "CELL B4: 9\nCELL C4: 8", { given: "9 and 8", second: "CELL C4: 9" }).refused, 0);
    assert.equal(after(boats(), "CELL B4: 9", { given: "9 and 8", second: "CELL D4: 8" }).refused, 1, "another figure is another thing");
    assert.equal(after(boats(), "CELL B4: 9", { given: "9", second: "CELL D3: 9" }).refused, 1, "so is another row");
    assert.deepEqual(after(boats(), "CELL C4: 9\nCELL E4: =NOPE(D4)", { given: "9", second: "CELL D4: 9\nCELL E4: =D4*2" }).values[0][3], ["Skua", "Ines", 9, 9, 18], "nobody spoke of this one");
  });
  it("a cell counted twice in one sum is told", () => {
    const told = (formula) => after(boats(), `CELL E1: ${formula}`).wrong.map((w) => w.error);
    assert.deepEqual(["=D4+SUM(D2:D4)", "=SUM(C2:D4)+D4", "=D4+SUM(D2:D4)-C2"].map(told), Array(3).fill(["D4 is counted twice in this sum"]));
    for (const good of ["=D2+SUM(D3:D5)", "=SUM(D2:D5)-D3", "=D2*2+D2", "=D2+C2+D3"]) assert.deepEqual(told(good), [], good);
  });
  it("a number over words is asked again: the column was not the right one", () => {
    const once = after(boats(), "CELL B3: 11", { given: "Tern pays 11" });
    assert.deepEqual([once.values[0][2][1], once.refused, once.wrong[0].ref], ["Omar", 1, "B3"]);
    assert.match(once.wrong[0].error, /Omar/);
    assert.equal(after(boats(), "CELL B3: 11", { given: "Tern pays 11", second: "CELL D3: 11" }).values[0][2][3], 11);
    assert.equal(after(boats(), "CELL B3: 11", { given: "11", second: "CELL B3: 11" }).values[0][2][1], 11, "said twice, it is meant");
    const spoken = boats();
    spoken[3][3] = "about 8";
    assert.equal(after(spoken, "CELL D4: 8").values[0][3][3], 8, "words in a column of numbers can become a number");
  });
  it("a number nobody gave is told with the reason", () => {
    assert.deepEqual(after(boats(), "CELL C4: 77").wrong.map((w) => [w.ref, /77/.test(w.error)]), [["C4", true]]);
    assert.match(after(boats(), "CELL C4: 77", { locale: "fr" }).wrong[0].error, /personne/);
  });
});

describe("a new tab", () => {
  it("reads « and » and « or » between two conditions", () => {
    for (const where of ['=B2="Ines" AND C2=""', 'B2="Ines" ET C2=""', '=AND(B2="Ines",C2="")']) assert.deepEqual(column(after(boats(), `COPY A1:D5 TO Mine WHERE ${where}`).values[1], 0), ["Boat", "Skua"], where);
    assert.deepEqual(column(after(boats(), 'COPY A1:D5 TO Mine WHERE =B2="Paul" OR B2="Ines" AND C2>2').values[1], 0), ["Boat", "Gull", "Loon"]);
    assert.equal(joined('A2="bread and butter"'), 'A2="bread and butter"');
    assert.equal(joined('IF(A2=1 AND B2=2,1,0)=1'), 'IF(A2=1 AND B2=2,1,0)=1');
  });
  it("when it cannot be made, its total does not go in the first list, and the condition is asked again", () => {
    const lines = 'COPY A1:D5 TO Mine WHERE =OWNER(B2)="Ines"\nTOTAL D';
    const once = after(boats(), lines);
    assert.deepEqual([once.values.length, once.values[0], once.refused], [1, boats(), 2]);
    assert.match(once.wrong[0].ref, /^COPY A1:D5 TO Mine/);
    const { values } = after(boats(), lines, { second: 'COPY A1:D5 TO Mine WHERE =B2="Ines"' });
    assert.deepEqual([values[0], values[1].at(-1)], [boats(), [null, null, "Total", 12]]);
  });
});

describe("figures and addresses", () => {
  it("the ends of a range stay where they are when a formula is given to every row", () => {
    const table = { from: 0, to: 3 };
    assert.equal(forEachRow("=RANK(C2,$C$2:$C$5)", [1, 2, 3, 4], table), "=RANK(C2,$C$2:$C$5)");
    assert.equal(forEachRow("=C2*$D$2", [1, 2], table), "=C2*$D2");
  });
  it("a sum goes to the last line of data, also when its amount is not there yet", () => {
    const { sheets } = after([["Boat", "Fee"], ["Gull", 12], ["Tern", 10], ["Skua", null]].map((r, i) => (i ? [r[0], "Bay", r[1]] : ["Boat", "Dock", "Fee"])), "TOTAL C");
    assert.equal(sheets[0].rows[4][2].formula, "=SUM(C2:C4)");
  });
  it("knows a figure by its sign, a share, a day, and what the sheet already says", () => {
    const given = numbersIn("500 paid, 2 docks");
    const ok = (value) => known(typeof value === "number" ? { value } : { value: null, formula: value }, given);
    assert.deepEqual([-500, 499, "=C2-500", "=B8/16", "=B8*16", "=B8/160", "=DATE(2031,5,17)", "=DATE(2031,5,17)+88"].map(ok), [true, false, true, true, false, false, true, false]);
    const said = numbersIn(figures(book([["Boat", "Boxes"], ["Gull", "=40/25"], ["For 65 people", "2031-08-19"]])));
    assert.deepEqual([25, 65, 40, 2, 19].map((n) => said.has(n)), [true, true, true, false, false], "no address, no date");
  });
});

describe("the table of a new sheet, as a model counts it", () => {
  const make = (text, given, locale = "en") => sheetFromTable(text, "Sheet", numbersIn(given), locale);
  const cells = (made) => made.sheet.rows.map((r) => r.map((c) => c.formula ?? c.value));
  const regatta = (rows) => `| Item | Qty | Price | Amount |\n|---|---|---|---|\n${rows}`;
  it("rows counted without the total above them are counted again", () => {
    const made = make(regatta("| Entries | 30 | 20 | =B2*C2 |\n| **Total in** | | | =SUM(D2:D2) |\n| Buoys | 6 | 11 | =B3*C3 |\n| Flags | 4 | 8 | =B4*C4 |\n| **Total out** | | | =SUM(D3:D4) |\n| Left | | | =D2-D5 |"), "30 20 6 11 4 8");
    assert.deepEqual(cells(made).slice(3).map((r) => r[3]), ["=B4*C4", "=B5*C5", "=SUM(D4:D5)", "=D3-D6"]);
    assert.equal(made.sheet.rows.at(-1)[3].value, 502);
  });
  it("a part with a title above it, too", () => {
    const made = make(regatta("| Entries | 30 | 20 | =B2*C2 |\n| **Costs** | | | |\n| Buoys | 6 | 11 | =B3*C3 |\n| Flags | 4 | 8 | =B4*C4 |\n| Net | | | =D2-D3-D4 |"), "30 20 6 11 4 8");
    assert.deepEqual(cells(made).slice(3).map((r) => r[3]), ["=B4*C4", "=B5*C5", "=D2-D4-D5"]);
  });
  it("a line that reads another one on purpose stays as it is", () => {
    const same = (rows, given) => assert.deepEqual(cells(make(regatta(rows), given)).slice(1).map((r) => r[3]), rows.split("\n").map((l) => l.split("|")[4].trim()), rows);
    same("| Ines | 3 | 5 | =B3*C3 |\n| Omar | 4 | 6 | =B3*C3 |\n| Paul | 2 | 7 | =B4*C4 |", "3 5 4 6 2 7");
    same("| Ines | 3 | 5 | =B2*C2 |\n| Subtotal | | | =SUM(D2:D2) |\n| Late | 4 | 6 | =B2*C2 |", "3 5 4 6");
  });
  it("one line under a total is counted again only when what it reads is empty", () => {
    const last = (rows) => cells(make(regatta(rows), "3 5 4 6 7 8 2")).slice(1).map((r) => r[3]);
    assert.equal(last("| Ines | 3 | 5 | =B2*C2 |\n| Subtotal | | | =SUM(D2:D2) |\n| Late | 4 | 6 | =B3*C3 |").at(-1), "=B4*C4");
    assert.equal(last("| Ines | 3 | 5 | =B2*C2 |\n| Subtotal | 3 | 5 | =SUM(D2:D2) |\n| Late | 4 | 6 | =B3*C3 |").at(-1), "=B3*C3");
    assert.deepEqual(last("| Ines | 3 | 5 | =B2*C2 |\n| Subtotal | | | =SUM(D2:D2) |\n| Late | 4 | 6 | =B3*C3 |\n| Early | 7 | 8 | =B3*C3 |").slice(2), ["=B3*C3", "=B3*C3"], "not the same count");
    assert.deepEqual(last("| Ines | 3 | 5 | =B2*C2 |\n| Subtotal | | | =SUM(D2:D2) |\n| Late | 4 | 6 | =B2*C2 |\n| Early | 7 | 8 | =B3*C3 |").slice(2), ["=B2*C2", "=B3*C3"], "two off, one total");
    assert.deepEqual(last("| Start | | | 5 |\n| **Later** | | | |\n| May | 2 | | =B3*D3 |\n| June | 2 | | =B4*D4 |").slice(2), ["=B3*D3", "=B4*D4"], "what grows from the line before");
  });
  it("a line about the client or the date, or a result in between, is one that the model did not count", () => {
    const made = make(regatta("| Host | Ms Vane, 4 Quay Road | | |\n| Entries | 30 | 20 | =B2*C2 |\n| Flags | 4 | 8 | =B3*C3 |\n| Total | | | =SUM(D2:D3) |"), "30 20 4 8");
    assert.deepEqual(cells(made).slice(2).map((r) => r[3]), ["=B3*C3", "=B4*C4", "=SUM(D3:D4)"]);
    const off = make(regatta("| Entries | 30 | 20 | =B2*C2 |\n| Total in | | | =SUM(D2:D2) |\n| Less 10% | | | =D3*10% |\n| Kept after that | | | =D3-D4 |\n| Buoys | 6 | 11 | =B5*C5 |\n| Flags | 4 | 8 | =B6*C6 |\n| Spent | | | =SUM(D5:D6) |"), "30 20 6 11 4 8 10%");
    assert.deepEqual(cells(off).slice(2).map((r) => r[3]), ["=SUM(D2:D2)", "=D3*10%", "=D3-D4", "=B6*C6", "=B7*C7", "=SUM(D6:D7)"]);
    const priced = make(regatta("| Entries | 30 | 20 | =B2*C2 |\n| Tent | 1 | | |\n| Buoys | 6 | 11 | =B3*C3 |\n| Flags | 4 | 8 | =B4*C4 |"), "30 20 6 11 4 8");
    assert.deepEqual(cells(priced).slice(3).map((r) => r[3]), ["=B3*C3", "=B4*C4"], "a line with a figure of its own was counted");
  });
  it("a minus before every line stays only before what is taken away", () => {
    const amounts = (rows) => make(`| Item | Amount |\n|---|---|\n${rows}`, "300 10% 5% 25%").sheet.rows.slice(1).map((r) => r[1].value);
    assert.deepEqual(amounts("| Work | 300 |\n| Discount | =-[Work]*10% |\n| After discount | =-[Work]-[Discount] |\n| Tax | =-[After discount]*5% |\n| Total | =-[After discount]+[Tax] |\n| Deposit | =-[Total]*25% |\n| Balance | =-[Total]-[Deposit] |"), [300, -30, 270, 13.5, 283.5, -70.875, 212.625]);
    assert.deepEqual(amounts("| Work | 300 |\n| Loss | =-[Work]*10% |\n| Total | =[Work]+[Loss] |"), [300, -30, 270], "one minus was meant");
    assert.deepEqual(amounts("| Work | 300 |\n| Loss | =-[Work]*10% |\n| Gift | =-[Work]*5% |\n| Total | =[Work]+[Loss]+[Gift] |"), [300, -30, -15, 255], "so were two");
  });
  it("one empty cell too many before the last one is taken out", () => {
    const made = make("| Name | Mon | Tue | Sum |\n|---|---|---|---|\n| Ines | | | | =SUM(B2:C2) |\n| Omar | 1 | | | |", "1");
    assert.deepEqual(cells(made).slice(1), [["Ines", null, null, "=SUM(B2:C2)"], ["Omar", 1, null, null]]);
    assert.equal(make("| Name | Mon |\n|---|---|\n| Ines | 1 | 2 |", "1 2").sheet.rows[1].length, 3, "a cell with something in it is kept");
  });
  it("one of a thing is no invention, one dollar is", () => {
    const made = make(regatta("| Tent | 1 | 80 | =B*C |\n| Rope | 1 | 1 | =B*C |"), "a tent at 80, a rope");
    assert.deepEqual([made.sheet.rows[1][1].value, made.empty.map((e) => e.ref)], [1, ["C3"]]);
  });
  it("a result of the sheet written as a figure becomes its cell", () => {
    const made = make("| Name | Paid | Share |\n|---|---|---|\n| Ines | 120 | =270/3 |\n| Omar | 150 | =271/3 |\n| Total | =SUM(B2:B3) | |", "120 and 150");
    assert.deepEqual([made.sheet.rows[1][2].formula, made.sheet.rows[1][2].value], ["=$B$4/3", 90]);
    assert.deepEqual(made.empty.map((e) => e.ref), ["C3"], "271 is nowhere");
    assert.equal(make("| Name | Paid | Share |\n|---|---|---|\n| Ines | =100+170 | =270/3 |\n| Omar | | |\n| Total | =SUM(B2:B3) | |", "100 and 170").sheet.rows[1][2].formula, "=$B$4/3", "the total, not a cell with the same value");
  });
  it("a date written as a calculation is a date", () => {
    const made = make("| Week | Start |\n|---|---|\n| 1 | =DATE(2031,2,3) |", "from February 3, 2031");
    assert.deepEqual(made.sheet.rows[1][1], { value: "2031-02-03", format: "date", author: "cocoon" });
  });
  it("a sum by name reads the whole column on every row", () => {
    const sums = (line) => column(after([["Boat", "Fee"], ["Gull", 5], ["Tern", 7], ["Gull", 9]], line).values[0], 2).slice(1);
    assert.deepEqual(sums("FILL C2:C4: =SUMIF($A$2:$A$4,A2,B2)"), [14, 7, 14]);
    assert.deepEqual(sums("FILL C2:C4: =AVERAGEIF(A$2:A$4, A2, $B2)"), [7, 7, 7]);
    assert.deepEqual(sums("FILL C2:C4: =SUMIF($A$2:$A$4,A2,$B$2:$B$4)"), [14, 7, 14]);
  });
  it("what was given in dollars is in dollars, and what comes from it too", () => {
    const words = "14 hours at $52, 3 tents at 1 250,50 $, 45 pegs at $45, 2 flags at 7 $, a bill of $1,300";
    assert.deepEqual([...dollarsIn(words)], [52, 1250.5, 7, 1300]);
    const made = sheetFromTable(regatta("| Work | 14 | 52 | =B*C |\n| Tents | 3 | 1250.50 | =B*C |\n| Pegs | 45 | 45 | |\n| Total | | | =SUM(D) |"), "Sheet", numbersIn(words), "en", dollarsIn(words));
    assert.deepEqual(made.sheet.rows.slice(1).map((r) => r.map((c) => c.format ?? null)), [[null, null, "currency", "currency"], [null, null, "currency", "currency"], [null, null, null, null], [null, null, null, "currency"]]);
  });
  it("a part of one among numbers is a number, a day or a page is not", () => {
    const made = make("| Name | Days | Due |\n|---|---|---|\n| Ines | 1 | =B2*60 |\n| Omar | 1/3 | =B3*60 |\n| Paul | 1 1/2 | =B4*60 |", "1 day at 60");
    assert.deepEqual(made.sheet.rows.slice(1).map((r) => r[2].value), [60, 20, 90]);
    assert.deepEqual([made.empty, made.wrong], [[], []]);
    assert.equal(make("| Name | Days |\n|---|---|\n| Ines | =6/3 |\n| Omar | 1/4 |", "").sheet.rows[2][1].value, 0.25);
    const words = (column) => cells(make(`| Name | What |\n|---|---|\n${column.map((one) => `| Ines | ${one} |`).join("\n")}`, "5")).slice(1).map((r) => r[1]);
    for (const column of [["1/3", "2/3"], ["5", "1/3", "late"], ["1/0", "5"]]) assert.deepEqual(words(column).map(String), column);
  });
  it("the title over what is for the person alone is not a remark", () => {
    const said = (title) => make(`${regatta("| Tent | 2 | 80 | =B*C |")}\n\n---\n${title}\n* **Rope** is not counted.\n- Ask the club.`, "2 80").said;
    for (const title of ["**For you alone:**", "**For you alone**:", "- **For you alone:**", "For you alone:", "**For you alone**", "For you alone\n"]) assert.deepEqual(said(title), ["Rope is not counted.", "Ask the club."], title);
    assert.deepEqual(said("Gate not counted\nPegs not counted.\n- Ask Omar").slice(0, 3), ["Gate not counted", "Pegs not counted.", "Ask Omar"], "a short remark is one");
  });
  it("what is for the person who asked is not written for the readers", () => {
    const text = `${regatta("| Tent | 2 | 80 | =B*C |")}\n\nConditions:\n- Pay within 30 days.\n\n---\n- The $15 rope is not counted: no quantity.\n- The gate costs 999.`;
    const made = make(text, "2 tents at 80, rope 15, 30 days");
    assert.deepEqual(made.sheet.rows.slice(2).map((r) => r[0]?.value), [undefined, "Pay within 30 days."]);
    assert.deepEqual(made.said, ["The $15 rope is not counted: no quantity."]);
  });
});
