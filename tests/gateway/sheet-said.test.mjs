// What the request says of a line by its name, against what the model typed there.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { load } from "./_dist.mjs";

const { sheetFromTable } = await load("gateway/engine/sheetTable.js");
const { dollarsIn, numbersIn } = await load("gateway/engine/sheets.js");

const make = (asked, head, rows, locale = "en") =>
  sheetFromTable([head, head.replace(/[^|]+/g, "---"), ...rows].map((line) => `| ${line.replaceAll("|", " | ")} |`).join("\n"), "Sheet", numbersIn(asked), locale, dollarsIn(asked), asked);
const column = (made, c) => made.sheet.rows.slice(1).map((row) => row[c]?.value ?? null);

describe("a figure of the request", () => {
  it("in the place of another goes back to its name", () => {
    const tips = "Share 600 dollars of tips by hours: Lou 13, Ben 9, Mia 8.";
    assert.deepEqual(column(make(tips, "Person|Hours|Share", ["Lou|13|260", "Ben|13|180", "Mia|8|160", "Total|30|600"]), 1), [13, 9, 8, 30]);
    const party = "We have 430 dollars for the party: cake 46, drinks 109 and decorations 49. Make a table.";
    assert.deepEqual(column(make(party, "Item|Amount", ["Cake|46", "Drinks|109", "Decorations|46", "Total|=SUM(B)"]), 1), [46, 109, 49, 204]);
    const fete = "Budget de la fête : gâteau 46 $, boissons 109 $, décorations 49 $. Fais un tableau.";
    assert.deepEqual(column(make(fete, "Poste|Montant", ["Gâteau|46 $", "Boissons|109 $", "Décorations|109 $"], "fr"), 1), [46, 109, 49]);
  });
  it("stays where it is when that is not sure", () => {
    const same = (asked, rows, wanted) => assert.deepEqual(column(make(asked, "Item|Amount", rows), 1), wanted, asked);
    same("Cake 46, drinks 109, decorations 49, and the decorations go up by 60. Table.", ["Cake|46", "Drinks|109", "Decorations|=49+60"], [46, 109, 109]);
    same("Cake 46, drinks 109, decorations 49. No: the decorations cost as much as the drinks. Table.", ["Cake|46", "Drinks|109", "Decorations|109"], [46, 109, 109]);
    same("Cake 46, drinks 109, decorations 49. Table.", ["Cake|109", "Drinks|46", "Decorations|49"], [109, 46, 49]);
    same("Cake 46, drinks 109. Table.", ["Cake|46", "Drinks|46"], [46, 46]);
    same("Cake 46, drinks 109, decorations 49. The last one ended up with the same as the first. Table.", ["Cake|46", "Drinks|109", "Decorations|46"], [46, 109, 46]);
    same("Gâteau 46, boissons 109, décorations 49. Finalement, échange les deux premiers. Tableau.", ["Gâteau|109", "Boissons|109", "Décorations|49"], [109, 109, 49]);
    // Two lines of one name, and a column that says something else.
    same("Cake 46, drinks 109, decorations 49. Table.", ["Cake|46", "Drinks|109", "Decorations inside|46", "Decorations outside|49"], [46, 109, 46, 49]);
    assert.deepEqual(column(make("Lou 13, Ben 9, Mia 8. Twice the hours next week. Table.", "Person|Hours|Next week", ["Lou|13|=B2*2", "Ben|9|=B3*2", "Mia|8|=B4*2"]), 2), [26, 18, 16]);
  });
  it("that parts two amounts is no amount", () => {
    const dinner = "Split a 54 dollar dinner between 3: Lou, Ana, Ben. Lou pays 12 dollars less than each of the others.";
    for (const typed of [12, 10]) assert.deepEqual(column(make(dinner, "Person|Amount", [`Lou|${typed}`, "Ana|22", "Ben|22", "Total|54"]), 1), [10, 22, 22, 54], "the others say what he pays");
    const alone = make(dinner, "Person|Amount", ["Lou|12", "Ana|21", "Ben|21", "Total|54"]);
    assert.deepEqual([column(alone, 1), alone.empty.map(({ ref }) => ref)], [[null, null, null, ""], ["B2", "B3", "B4"]]);
    assert.deepEqual(column(make("Lunch is 12 dollars less than dinner, dinner is 40. Table.", "What|Amount", ["Dinner|40", "Difference|12", "Lunch|=40-12"]), 1), [40, 12, 28]);
    // What says itself a difference keeps it, by any name, and so does a column of its own.
    assert.deepEqual(column(make("Rent is 50 dollars more than last year. Last year it was 900.", "What|Amount", ["Last year|900", "Increase|50", "This year|=900+50"]), 1), [900, 50, 950]);
    assert.deepEqual(column(make("Le forfait coûte 12 $ de moins que l'ancien, à 60 $.", "Quoi|Montant", ["Ancien|60", "Économie|12", "Nouveau|=60-12"], "fr"), 1), [60, 12, 48]);
    assert.deepEqual(column(make("Ana earns 3 dollars more than Ben. Ben earns 20.", "Person|Base|Raise|Total", ["Ben|20||=B2", "Ana|20|3|=B3+C3"]), 2), [null, 3]);
    assert.deepEqual(column(make("Lunch is 12 dollars less than dinner, dinner is 40, the tip is 12. Table.", "What|Amount", ["Dinner|40", "Tip|12"]), 1), [40, 12]);
  });
  it("is itself, and not ten times itself", () => {
    assert.deepEqual([...numbersIn("7 tables at 12.5 and 3,25 $")].sort((a, b) => a - b), [3.25, 7, 12.5]);
    for (const [text, n] of [["1,250.50", 1250.5], ["1.250,50", 1250.5], ["1 250,50", 1250.5], ["12,500", 12500], ["2.345.678", 2345678]]) assert.ok(numbersIn(text).has(n), text);
    const sales = numbersIn("Sales: 1,250, 900, 3,400.");
    assert.ok([1250, 900, 3400].every((n) => sales.has(n)), "a comma before a space ends a number");
  });
});

describe("orders that a sheet forgot", () => {
  const head = "Item|Qty|Price|Amount";
  it("are put in, each on its line", () => {
    const made = make("6 tablecloths at 24 $ and 4 folding chairs at 15 $. Table with a total.", head, ["Tablecloths|||=B2*C2", "Chairs|||=B3*C3", "Total|||=SUM(D2:D3)"]);
    assert.deepEqual([column(made, 1), column(made, 2), column(made, 3), made.empty], [[6, 4, null], [24, 15, null], [144, 60, 204], []]);
  });
  it("are all told, and none is put in, when one of them has no line of its own", () => {
    const told = (asked, rows, refs) => {
      const made = make(asked, head, rows);
      assert.deepEqual([column(made, 1).some((n) => n !== null), made.empty.map(({ ref }) => ref)], [false, refs], asked);
    };
    told("6 tablecloths at 24 $ and 4 chairs at 15 $. Table with a total.", ["Tablecloths|||=B2*C2", "Seats|||=B3*C3", "Total|||=SUM(D2:D3)"], ["B2", "C2", "B3", "C3"]);
    told("6 chairs at 24 $ and 4 chairs at 15 $. Table with a total.", ["Chairs|||=B2*C2", "Total|||=SUM(D2:D2)"], ["B2", "C2"]);
  });
});
