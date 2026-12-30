import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { load } from "./_dist.mjs";

const { mended, sheetActs } = await load("gateway/engine/sheetActs.js");
const { SheetWork, edgesOf } = await load("gateway/engine/sheetWork.js");
const { figures, numbersIn } = await load("gateway/engine/sheets.js");
const { sheetFromTable } = await load("gateway/engine/sheetTable.js");
const { wantsTotals } = await load("gateway/engine/intent.js");
const { applyDocOps } = await import("@cocoon/shared");

const book = (rows, name = "Orders") => [{ id: "s1", name, charts: [], rows: rows.map((r) => r.map((value) => ({ value }))) }];
/** What the sheet holds once every proposal is accepted. */
function after(sheets, lines, { given = "", locale = "en" } = {}) {
  const work = new SheetWork(sheets, sheets[0], numbersIn(`${figures(sheets)}\n${given}`), locale);
  work.run(sheetActs(lines));
  const wrong = work.settle();
  const edits = work.edits();
  const { content } = { content: applyDocOps({ kind: "sheet", sheets }, edits.map((e) => e.op)) };
  return { wrong, edits, refused: work.refused, sheets: content.sheets, values: content.sheets.map((s) => s.rows.map((r) => r.map((c) => c.error ?? c.value))) };
}

const shop = () => book([["Item", "Cost", "Price"], ["Lamp", 6, 14], ["Rug", 30, 40], ["Vase", 9, null], ["Clock", 8, 20]]);

describe("the lines a model writes for a sheet", () => {
  it("are read with small differences of form, and nothing else is", () => {
    const acts = sheetActs("Here are the changes:\n- **CELL D1:** Profit\nFILL D2:D5: =C2-B2\nFILL $D$2 TO D5 =C2-B2\n`SORT A2:C5 BY C DESC, A`\nTOTAL B, C\nTOTAL: Late!B and C\nCOPY A1:C5 TO « Late » WHERE =C2>15 SORTED BY A\nCopy the table to the letter.\nTotal costs are high.\nSort it by name");
    assert.deepEqual(acts.map((a) => a.act), ["cell", "fill", "fill", "sort", "total", "total", "copy"]);
    assert.deepEqual(acts[1].at, acts[2].at);
    assert.deepEqual(acts[3].keys, [{ col: 2, down: true }, { col: 0, down: false }]);
    assert.deepEqual([acts[5].sheet, acts[5].columns], ["Late", [1, 2]]);
    assert.deepEqual([acts[6].name, acts[6].where, acts[6].keys.length], ["Late", "=C2>15", 1]);
  });
  it("a formula on the next line belongs to its cells, and an address alone goes down from its first row", () => {
    const acts = sheetActs("FILL H2:H4\n=B2*2\nCELL A9:\n`=SUM(B2:B4)`\nFILL J2:J4\n\nFILL K2:K4:");
    assert.deepEqual(acts.map((a) => [a.act, a.at.startCol, a.value]), [["fill", 7, "=B2*2"], ["cell", 0, "=SUM(B2:B4)"], ["fill", 9, ""], ["fill", 10, ""]]);
  });
  it("in French too", () => {
    const acts = sheetActs("REMPLIR D2:D5 : =C2-B2\nTRIER A2:C5 PAR C décroissant puis A\nCOPIER A1:C5 VERS En retard SI =C2>15 TRIER PAR A");
    assert.deepEqual(acts.map((a) => a.act), ["fill", "sort", "copy"]);
    assert.equal(acts[1].keys.length, 2);
    assert.equal(acts[2].name, "En retard");
  });
});

describe("work on a sheet that is there", () => {
  it("copies a formula down, and shows nothing where a figure is missing", () => {
    const { values, edits, sheets } = after(shop(), 'CELL D1: Profit\nFILL D2:D5: =IF(C2="","",C2-B2)\nCELL E1: Margin %\nFILL E2:E5: =D2/C2');
    assert.deepEqual(values[0].map((r) => r[3]), ["Profit", 8, 10, "", 12]);
    assert.deepEqual(values[0].map((r) => r[4]).slice(1).map((v) => (v === "" ? v : Number(v.toFixed(3)))), [0.571, 0.25, "", 0.6]);
    assert.equal(sheets[0].rows[1][4].format, "percent");
    assert.equal(sheets[0].rows[4][3].formula, '=IF(C5="","",C5-B5)');
    assert.equal(edits.length, 4);
  });
  it("one proposal for a column, not one for each cell", () => {
    const { edits } = after(shop(), "FILL D2:D5: =C2-B2");
    assert.deepEqual([edits.length, edits[0].op.cells.length], [1, 4]);
  });
  it("fills down to the last row, and leaves the total row alone", () => {
    const rows = [["Item", "Cost"], ["Lamp", 6], ["Rug", 30], ["Total", 36]];
    assert.deepEqual(after(book(rows), "FILL C2:C40: =B2*2").values[0].map((r) => r[2]), [undefined, 12, 60, undefined]);
    assert.deepEqual(after(book(rows.slice(0, 3)), "FILL C2: =B2*2").values[0].map((r) => r[2]), [undefined, 12, 60]);
  });
  it("sorts whole rows, empty ones last, titles and totals in place, as one proposal", () => {
    const rows = [["Name", "Team", "Paid"], ["Zed", "Reds", 10], ["Émile", "Blues", 20], ["Ann", null, 30], ["Eve", "Blues", 40], ["Total", null, 100]];
    const { values, edits } = after(book(rows), "CELL C2: 40\nSORT A1:B6 BY B, A\nFILL D2:D5: =C2*2");
    assert.deepEqual(values[0].map((r) => r[0]), ["Name", "Émile", "Eve", "Zed", "Ann", "Total"]);
    assert.deepEqual(values[0].map((r) => r[2]), ["Paid", 20, 40, 40, 30, 100]);
    assert.deepEqual(values[0].slice(1, 5).map((r) => r[3]), [40, 80, 80, 60]);
    assert.equal(edits.length, 1);
  });
  it("a formula keeps its own row when rows move", () => {
    const sheets = book([["Name", "A", "B"], ["Zed", 1, 2], ["Abe", 5, 6]]);
    sheets[0].rows[1].push({ value: 3, formula: "=B2+C2" });
    sheets[0].rows[2].push({ value: 11, formula: "=B3+C3" });
    const { sheets: [s] } = after(sheets, "SORT A2:D3 BY A");
    assert.deepEqual(s.rows.slice(1).map((r) => [r[0].value, r[3].value, r[3].formula]), [["Abe", 11, "=B2+C2"], ["Zed", 3, "=B3+C3"]]);
  });
  it("adds up under the table, only the columns named", () => {
    const { values, sheets } = after(shop(), "TOTAL C");
    assert.deepEqual(values[0][5], [null, "Total", 74]);
    assert.equal(sheets[0].rows[5][2].formula, "=SUM(C2:C5)");
  });
  it("makes a new tab with the rows that answer the condition, and its total", () => {
    const rows = [["Order", "Status", "Amount"], ["B7", "Sent", 10], ["A2", "Late", 20], ["C1", "Lost", 5], ["A1", "Late", 30]];
    const { values, sheets } = after(book(rows), 'COPY A1:C5 TO Late WHERE =B2="Late" SORT BY A\nTOTAL C');
    assert.deepEqual(values[1], [["Order", "Status", "Amount"], ["A1", "Late", 30], ["A2", "Late", 20], [null, "Total", 50]]);
    assert.deepEqual(values[0], rows);
    assert.equal(sheets[1].name, "Late");
  });
  it("a number nobody gave is refused, whatever the line", () => {
    const { refused, edits } = after(shop(), "CELL C4: 25\nFILL D2:D5: 99");
    assert.deepEqual([refused, edits.length], [2, 0]);
    assert.equal(after(shop(), "CELL C4: 25", { given: "The vase is 25 dollars" }).refused, 0);
  });
  it("a formula that gives an error is taken out and told, and the cell under it stays", () => {
    const { wrong, values, refused } = after(shop(), "CELL B2: =SUM(A2)/0\nFILL D2:D5: =NOPE(B2)\nCELL B6: =SUM(B2:B5)");
    assert.deepEqual(wrong.map((w) => [w.ref, w.error]), [["B2", "#DIV/0!"], ["D2", "#NAME?"], ["D3", "#NAME?"], ["D4", "#NAME?"], ["D5", "#NAME?"]]);
    assert.equal(refused, 5);
    assert.equal(values[0][1][1], 6);
    assert.equal(values[0][5][1], 53);
  });
  it("says where the table ends", () => {
    assert.equal(edgesOf(shop()[0], "en"), "Last filled row: 5. First free column: D.");
  });
});

describe("a new sheet from the table a model writes", () => {
  const make = (text, given, locale = "en") => sheetFromTable(text, "Sheet", numbersIn(given), locale);
  const quote = `# Garage quote
| Item | Quantity | Price | Amount |
|---|---|---|---|
| **Parts** | | | |
| Filter | 2 | $15.50 | =B*C |
| Oil | =6-1 | $8 | =[Quantity]*[Price] |
| Parts total | | | =SUM(D) |
| **Work** | | | |
| Hours | 3 | $90 | =B*C |
| Work total | | | =SUM(D) |
| **Subtotal** | | | =[Parts total]+[Work total] |
| Tax | | | =[Subtotal]*5% |
| **Total with tax** | | | =[Subtotal]+[Tax] |

Good for 30 days.
The tires ($400) are not counted.`;
  it("finds the addresses the model did not have to count", () => {
    const { sheet, empty, wrong } = make(quote, "2 filters 15.50, 6 oils at 8 but one is ours, 3 hours at 90, tax 5 %, 30 days");
    const amount = (r) => sheet.rows[r][3];
    assert.deepEqual([empty, wrong], [[], []]);
    assert.equal(amount(3).value, 40);
    assert.deepEqual([amount(4).formula, amount(4).value], ["=SUM(D3:D4)", 71]);
    assert.deepEqual([amount(7).formula, amount(7).value], ["=SUM(D7:D7)", 270]);
    assert.deepEqual([amount(8).value, amount(9).value, amount(10).value], [341, 17.05, 358.05]);
    assert.deepEqual([amount(10).format, amount(10).bold, sheet.rows[3][1].formula], ["currency", true, "=6-1"]);
  });
  it("keeps the notes under the table, but not one with a figure nobody gave", () => {
    const { sheet } = make(quote, "2 filters 15.50, 6 oils at 8 but one is ours, 3 hours at 90, tax 5 %, 30 days");
    assert.deepEqual(sheet.rows.slice(11).map((r) => r[0]?.value), [undefined, "Good for 30 days."]);
  });
  it("a result in place of a formula is left empty and told, even inside a formula", () => {
    const { sheet, empty } = make("| Item | Amount |\n|---|---|\n| Rent | 700 |\n| Food | 312 |\n| Bus | =1012*2 |\n| Tax | =[Rent]*1.05 |", "rent 700, up 5 %");
    assert.deepEqual(empty.map((w) => [w.ref, w.formula]), [["B3", "312"], ["B4", "=1012*2"]]);
    assert.equal(sheet.rows[4][1].value, 735);
  });
  it("adds totals of parts, not the parts twice", () => {
    const { sheet } = make("| Item | Cost |\n|---|---|\n| Ann | 4 |\n| Subtotal | =SUM(B) |\n| Bob | 9 |\n| Subtotal | =SUM(B) |\n| Grand total | =SUM(B) |", "4 9");
    assert.deepEqual(sheet.rows.map((r) => r[1].value), ["Cost", 4, 4, 9, 9, 13]);
  });
  it("reads real addresses, words in quotes and French formulas as they are", () => {
    const { sheet } = make('| Poste | Prix | Avis |\n|---|---|---|\n| Bail | 100 | =SI(B2>50;"A et B";"C") |\n| Taxe | =B2*9,975% | =B |\n| Total | =SOMME(B) | |', "100 et 50 et 9,975 %", "fr");
    assert.equal(sheet.rows[1][2].value, "A et B");
    assert.deepEqual([sheet.rows[2][1].value, sheet.rows[2][2].value], [9.975, 9.975]);
    assert.equal(sheet.rows[3][1].value, 109.975);
  });
  it("a total row adds amounts and quantities, never prices for one, rates or shares", () => {
    const totals = (head, line) => make(`| ${head} |\n|${"---|".repeat(head.split("|").length)}\n| Lamp | ${line} |\n| Desk | ${line} |\n| Total | | | |`, "2 30 5").sheet.rows[3].map((c) => c.value);
    assert.deepEqual(totals("Item | Quantity | Unit price | Amount", "2 | 30 | =B*C"), ["Total", 4, null, 120]);
    assert.deepEqual(totals("Article | Quantité | Prix | Valeur", "2 | 30 | =B*C"), ["Total", 4, null, 120]);
    assert.deepEqual(totals("Article | Taux | Part % | Montant", "5 | 2 | 30"), ["Total", null, null, 60]);
    assert.deepEqual(totals("Item | Boxes | Price | Paid", "2 | 30 | 5"), ["Total", 4, 60, 10], "a price nothing multiplies is an amount");
    assert.deepEqual(totals("Personne | Repas | Tarifs payés | Unités", "2 | 30 | 5"), ["Total", 4, 60, 10]);
  });
  it("a total row the model thought about gets nothing more", () => {
    const { sheet } = make("| Item | Boxes | Paid |\n|---|---|---|\n| Ann | 2 | 5 |\n| Subtotal | | =SUM(C) |\n| Tax | | =[Subtotal]*10% |\n| Total | | =[Subtotal]+[Tax] |", "2 5 10 %");
    assert.deepEqual(sheet.rows.map((r) => [r[1].value, r[2].value]).slice(2), [[null, 5], [null, 0.5], [null, 5.5]]);
  });
  it("a flat amount without a quantity is the amount, not zero", () => {
    const amounts = (rows) => make(`| Item | Qty | Rate | Amount |\n|---|---|---|---|\n${rows}`, "7 45 62 11").sheet.rows.slice(1).map((r) => r[3].value);
    assert.deepEqual(amounts("| Paint | 7 | 62 | =B*C |\n| Tape | | 45 | =B*C |\n| Nails | flat | 11 | =C |"), [434, 45, 11]);
    assert.deepEqual(amounts("| Paint | | | =B*C |\n| Tape | 7 | 45 | =B*C |"), [0, 315]);
  });
  it("a figure written as a formula is a figure, and a letter past the table is its own column", () => {
    const { sheet } = make("| Item | Cost |\n|---|---|\n| Bus | =410 |\n| Van | =35-0 |\n| Late | =35-4 |\n| Total | =SUM(L) |", "410 35 4");
    assert.deepEqual(sheet.rows.slice(1).map((r) => [r[1].value, r[1].formula]), [[410, undefined], [35, undefined], [31, "=35-4"], [476, "=SUM(B2:B4)"]]);
  });
  it("a sum written in a sentence under the table is worked out", () => {
    const last = (note, locale) => make(`| Item | Cost |\n|---|---|\n| Ann | 4 |\n\n${note}`, "4 plots at 35, 1000 left", locale).sheet.rows.at(-1)[0].value;
    assert.equal(last("Four plots are free, worth =4*35 in all."), "Four plots are free, worth 140 in all.");
    assert.equal(last("Cela vaut =1000*35 $.", "fr").replace(/\s/g, " "), "Cela vaut 35 000 $.");
    assert.equal(last("Paid = 4, left = 1000."), "Paid = 4, left = 1000.");
  });
  it("a name that is nowhere is told, not guessed", () => {
    const { wrong } = make("| Item | Cost |\n|---|---|\n| Ann | 4 |\n| Net | =[Gross]-1 |", "4");
    assert.deepEqual(wrong.map((w) => w.ref), ["B3"]);
  });
});

describe("a formula over what a person typed", () => {
  const orders = () => book([["No", "Client", "Amount", "Ordered", "Delivered"], [4101, "School", 86, "May 4", "May 8"], [4107, "Ana", 42, "May 11", null], [4103, "Café", 71, "May 6", "May 7"]]);
  it("is told once, and nothing is lost", () => {
    const { wrong, values } = after(orders(), "CELL E1: Amount\nFILL E2:E4: =IF(C2=\"\",\"\",C2)");
    assert.deepEqual(wrong.map(({ ref, error }) => [ref, /holds “(.+?)”/.exec(error)?.[1]]), [["E1", "Delivered"], ["E2", "May 8"]]);
    assert.deepEqual(values[0].map((row) => row[4]), ["Delivered", "May 8", null, "May 7"]);
  });
  it("goes over the place of a figure at once, and over words when the request names their column", () => {
    const tasks = () => book([["Task", "Start", "End"], ["paint", "May 4", "May 8"], ["floor", "May 11", "May 12"]]);
    const write = (sheets, lines, request) => { const work = new SheetWork(sheets, sheets[0], numbersIn(figures(sheets)), "en", new Set(), request); work.run(sheetActs(lines)); return work.settle().map(({ ref }) => ref); };
    for (const typed of ["n/a", "-", "to calculate", "à venir", "28 $"]) assert.deepEqual(write(book([["Item", "Qty", "Total"], ["Lamp", 2, typed], ["Rug", 1, null]]), "FILL C2:C3: =B2*2", "add them up"), [], typed);
    assert.deepEqual(write(tasks(), "FILL B2:B3: =C2", "the start is the same day as the end"), []);
    assert.deepEqual(write(tasks(), "FILL B2:B3: =C2", "column B is the same as C"), []);
    assert.deepEqual(write(tasks(), "FILL C2:C3: =B2", "how long is each one?"), ["C2"]);
    assert.deepEqual(write(tasks(), "CELL C1: Days\nFILL C2:C3: =B2", "the days between start and end"), ["C1", "C2"], "its title is written over");
  });
  it("is written when the model writes it again, and in a free column, or over figures, at once", () => {
    const insisted = new SheetWork(orders(), orders()[0], new Set(), "en", new Set(["E1", "E2"]));
    insisted.run(sheetActs("CELL E1: Amount\nFILL E2:E4: =C2"));
    assert.deepEqual([insisted.settle(), insisted.edits().length > 0], [[], true]);
    assert.deepEqual(after(orders(), "CELL F1: Double\nFILL F2:F4: =C2*2").values[0].map((row) => row[5]), ["Double", 172, 84, 142]);
    assert.deepEqual(after(orders(), "FILL C2:C4: =A2*2").values[0].map((row) => row[2]), ["Amount", 8202, 8214, 8206]);
  });
});

describe("totals without a model", () => {
  for (const [words, fn] of [
    ["Add the totals", "SUM"], ["Please add a total row at the bottom of the table", "SUM"], ["Calculate the average of each column", "AVERAGE"],
    ["Ajoute les totaux au bas du tableau", "SUM"], ["Pouvez-vous calculer la moyenne de chaque colonne ?", "AVERAGE"], ["Mets une ligne de totaux", "SUM"],
    ["Correct the price of the lamp and add a total", null], ["Add a total by client", null], ["Ajoute le total et trie par nom", null], ["Add totals and averages", null], ["Add a column", null],
  ]) it(`${words} → ${fn}`, () => assert.equal(wantsTotals(words), fn));
});
