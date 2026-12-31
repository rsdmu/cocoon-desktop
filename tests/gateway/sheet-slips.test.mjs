// A model counts the rows of its table wrong: what is put right, what is given back, and what must stay as it is.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { load } from "./_dist.mjs";

const { sheetFromTable } = await load("gateway/engine/sheetTable.js");
const { numbersIn } = await load("gateway/engine/sheets.js");

const made = (said, rows, locale = "en") => sheetFromTable(rows.map((row, i) => `| ${row.join(" | ")} |${i ? "" : `\n|${"---|".repeat(row.length)}`}`).join("\n"), "Sheet", numbersIn(said), locale, new Set(), said);
const column = (sheet, c) => sheet.sheet.rows.slice(1).map((row) => row[c].value);
const formulas = (sheet, c) => sheet.sheet.rows.slice(1).map((row) => row[c].formula ?? "");

const DEPOSIT = "My tenant's deposit was 1800 dollars. I keep 140 for cleaning, 75 for a blind and 220 for paint. Show the total I keep and what I give back.";
const deposit = (kept, back) => [["Line", "Amount"], ["Deposit", "1800"], ["Cleaning", "140"], ["Blind", "75"], ["Paint", "220"], ["Total kept", kept], ["Return", back]];
const RENT = "Trois colocs se partagent un loyer de 1950 $ selon la grandeur des chambres : Sami 9 m², Zoé 11 m², Hugo 19 m². Combien paie chacun ?";
const BILL = "Partage une addition de 172 $ entre quatre personnes. Julie paie 8 $ de moins que chacun des trois autres.";

describe("rows that a model counts wrong", () => {
  it("counts from the first line under the titles: every address goes one row further", () => {
    for (const [kept, back] of [["=SUM(B2:B4)", "=B1-B5"], ["=B2+B3+B4", "=B1-B5"], ["=SUM(B2:B4)", "=B2-B6"], ["=SUM(B2:B4)", "=[Deposit]-[Total kept]"]]) {
      const sheet = made(DEPOSIT, deposit(kept, back));
      assert.deepEqual(column(sheet, 1).slice(-2), [435, 1365], `${kept} ${back}`);
      assert.deepEqual(sheet.wrong, []);
    }
    const lines = made("6 cloths at 24 $ and 4 chairs at 15 $", [["Item", "Qty", "Price", "Amount"], ["Cloths", "6", "24", "=B1*C1"], ["Chairs", "4", "15", "=B2*C2"], ["Total", "", "", "=SUM(D1:D2)"]]);
    assert.deepEqual(column(lines, 3), [144, 60, 204]);
  });

  it("reads the line after its own, in every line", () => {
    const sheet = made("6 cloths at 24 $ and 4 chairs at 15 $", [["Item", "Qty", "Price", "Amount"], ["Cloths", "6", "24", "=B3*C3"], ["Chairs", "4", "15", "=B4*C4"], ["Total", "", "", "=SUM(D2:D3)"]]);
    assert.deepEqual(column(sheet, 3), [144, 60, 204]);
  });

  it("shares by all of them, and not by the last one", () => {
    const rows = (end) => [["Personne", "Surface (m²)", "Part", "Montant"], ["Sami", "9", "=B2/$B$4", "=1950*B2/$B$4"], ["Zoé", "11", "=B3/$B$4", "=1950*B3/$B$4"], ["Hugo", "19", "=B4/$B$4", "=1950*B4/$B$4"], ["Total", end, "=SUM(C2:C4)", "=SUM(D2:D4)"]];
    for (const end of ["=SUM(B2:B4)", ""]) assert.deepEqual(column(made(RENT, rows(end), "fr"), 3).map((n) => Math.round(n)), [450, 550, 950, 1950]);
    // Nothing is shared: each against the last one is what is asked.
    const against = made("Compare the 9, 11 and 19 points of Sami, Zoé and Hugo with those of Hugo", [["Name", "Points", "Against Hugo"], ["Sami", "9", "=B2/$B$4"], ["Zoé", "11", "=B3/$B$4"], ["Hugo", "19", "=B4/$B$4"], ["Total", "=SUM(B2:B4)", ""]]);
    assert.deepEqual(formulas(against, 2).slice(0, 3), ["=B2/$B$4", "=B3/$B$4", "=B4/$B$4"]);
  });

  it("works out the unknown that the model wrote as X", () => {
    const bill = (total) => [["Personne", "Montant"], ["Julie", "=X-8"], ["Personne 2", "=X"], ["Personne 3", "=X"], ["Personne 4", "=X"], ["Total", total]];
    for (const total of ["172", "", "=X-8+3*X"]) assert.deepEqual(column(made(BILL, bill(total), "fr"), 1), [37, 45, 45, 45, 172], total);
    const more = made("Split 130 dollars between Ana, Ben and Cleo. Cleo pays 10 more than each of the others.", [["Name", "Pays"], ["Ana", "=Z2"], ["Ben", "=Z3"], ["Cleo", "=Z4+10"], ["Total", "=SUM(B2:B4)"]]);
    assert.deepEqual(column(more, 1), [40, 40, 50, 130]);
  });

  it("two amounts could be shared: nothing is guessed, and no figure stands", () => {
    const sheet = made("Partage 172 $ et 60 $ entre quatre personnes. Julie paie 8 $ de moins.", [["Personne", "Montant"], ["Julie", "=X2-8"], ["Personne 2", "=X3"], ["Personne 3", "=X4"], ["Personne 4", "=X5"], ["Total", "=SUM(B2:B5)"]], "fr");
    assert.deepEqual(sheet.wrong.map(({ ref }) => ref), ["B2", "B3", "B4", "B5"]);
    assert.ok(column(sheet, 1).every((value) => value === null || value === ""));
  });

  it("counts the last line too", () => {
    const list = (end, last = "Taxi") => [["Item", "Cost"], ["Hotel", "300"], ["Meals", "120"], [last, "45"], ["Total", end]];
    const said = "Hotel 300, meals 120, taxi 45. Add them up.";
    assert.equal(column(made(said, list("=SUM(B2:B3)")), 1).at(-1), 465);
    // What was paid already is not one of the costs.
    assert.deepEqual(formulas(made(said, list("=SUM(B2:B3)", "Deposit paid")), 1).at(-1), "=SUM(B2:B3)");
  });

  it("what is meant that way stays: the line beside, a goal under the costs, the share of one person", () => {
    const right = [
      ["Interest of 2 % on the balance of the month before: 500 in January, 400 in February, 300 in March", [["Month", "Balance", "Rate", "Interest"], ["January", "500", "2%", ""], ["February", "400", "2%", "=B2*C2"], ["March", "300", "2%", "=B3*C3"], ["Total", "", "", "=SUM(D3:D4)"]], 3],
      ["What I buy this week is for next week: 3 at 4 $, 5 at 6 $, 7 at 2 $", [["Week", "Qty", "Price", "To buy"], ["1", "3", "4", "=B3*C3"], ["2", "5", "6", "=B4*C4"], ["3", "7", "2", ""], ["Total", "", "", "=SUM(D2:D3)"]], 3],
      ["Hotel 300, meals 120. My goal is 500.", [["Item", "Cost"], ["Hotel", "300"], ["Meals", "120"], ["Aim", "500"], ["Total", "=SUM(B2:B3)"]], 1],
      ["Hôtel 300, repas 120, et j'ai 45 en banque.", [["Poste", "Montant"], ["Hôtel", "300"], ["Repas", "120"], ["En réserve", "45"], ["Total", "=SUM(B2:B3)"]], 1],
      ["Sami did 9 hours, Hugo 11 and Zoé 19. Show each one's share of what Zoé did.", [["Name", "Hours", "Share"], ["Sami", "9", "=B2/$B$4"], ["Hugo", "11", "=B3/$B$4"], ["Zoé", "19", "=B4/$B$4"], ["Total", "=SUM(B2:B4)", "=SUM(C2:C4)"]], 2],
    ];
    for (const [said, rows, c] of right) assert.deepEqual(formulas(made(said, rows), c), rows.slice(1).map((row) => (row[c].startsWith("=") ? row[c] : "")), said);
  });

  it("a right table stays as it is", () => {
    const right = [
      [DEPOSIT, deposit("=SUM(B3:B5)", "=B2-B6"), 1],
      [RENT, [["Personne", "Surface", "Montant"], ["Sami", "9", "=1950*B2/$B$5"], ["Zoé", "11", "=1950*B3/$B$5"], ["Hugo", "19", "=1950*B4/$B$5"], ["Total", "=SUM(B2:B4)", "=SUM(C2:C4)"]], 2],
      [BILL, [["Personne", "Montant"], ["Julie", "=(172+8)/4-8"], ["Autre 1", "=(172+8)/4"], ["Autre 2", "=(172+8)/4"], ["Autre 3", "=(172+8)/4"], ["Total", "=SUM(B2:B5)"]], 1],
      ["A balance: 500, then 120 and 80 go out", [["Line", "Out", "Balance"], ["Start", "", "500"], ["Rent", "120", "=C2-B3"], ["Food", "80", "=C3-B4"]], 2],
    ];
    for (const [said, rows, c] of right) assert.deepEqual(formulas(made(said, rows), c), rows.slice(1).map((row) => (row[c].startsWith("=") ? row[c] : "")), said);
  });
});
