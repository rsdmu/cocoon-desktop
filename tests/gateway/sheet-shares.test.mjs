import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { load } from "./_dist.mjs";
import { saying, setup } from "./_box.mjs";

const { decideJob } = await load("gateway/engine/intent.js");
const { sheetFromTable } = await load("gateway/engine/sheetTable.js");
const { dollarsIn, numbersIn } = await load("gateway/engine/sheets.js");

/** The sheet made of a table that a model wrote for this request. */
const make = (asked, head, rows, locale = "en") =>
  sheetFromTable([head, head.replace(/[^|]+/g, "---"), ...rows].map((line) => `| ${line.replaceAll("|", " | ")} |`).join("\n"), "Sheet", numbersIn(asked), locale, dollarsIn(asked), asked);
const round = (value) => (typeof value === "number" ? Math.round(value * 100) / 100 : value);
const column = (made, c) => made.sheet.rows.slice(1).map((row) => round(row[c]?.value));
const formulas = (made, c) => made.sheet.rows.slice(1).map((row) => row[c]?.formula);
const left = (made) => [made.empty.map((one) => one.ref), made.wrong.map((one) => one.ref)];

describe("a result that was typed", () => {
  it("becomes its calculation when the figures of the request give the same", () => {
    const less = make("split 186 dollars between four, Ana pays 12 less", "Person|Amount", ["Ana|$37.50", "Ben|$49.50", "Cleo|$49.50", "Dan|$49.50", "Total|$186.00"]);
    assert.deepEqual(formulas(less, 1), ["=(186+12)/4-12", "=(186+12)/4", "=(186+12)/4", "=(186+12)/4", "=SUM(B2:B5)"]);
    const hours = make("share 90 $ by hours: 2, 3 and 5", "Person|Hours|Share", ["Ana|2|18", "Ben|3|27", "Cleo|5|45", "Total|10|90"]);
    assert.deepEqual([formulas(hours, 2)[1], column(hours, 2)], ["=90*B3/SUM(B$2:B$4)", [18, 27, 45, 90]]);
    const twice = make("partage 135 $ entre Léa, Omar et Tim ; Tim paie le double", "Nom|Montant", ["Léa|33,75 $", "Omar|33,75 $", "Tim|67,50 $"], "fr");
    assert.deepEqual(formulas(twice, 1), ["=135/(2+1*2)", "=135/(2+1*2)", "=135/(2+1*2)*2"]);
  });
  it("stays empty when they do not", () => {
    const shares = make("split 90 dollars between Ana, Ben and Cleo", "Person|Amount", ["Ana|40", "Ben|25", "Cleo|35", "Total|100"]);
    assert.deepEqual([left(shares)[0], column(shares, 1)], [["B2", "B3", "B4"], [null, null, null, ""]], "and a total of nothing shows nothing");
    const lines = make("12 chairs at 35, 3 tables at 110, 2 lamps at 24", "Item|Qty|Price|Amount", ["Chairs|12|35|400", "Tables|3|110|340", "Lamps|2|24|48", "Total||| 788"]);
    assert.deepEqual([column(lines, 3), left(lines)[0]], [[null, null, 48, ""], ["D2", "D3"]], "two of three are wrong: the total waits for them");
    assert.deepEqual(left(make("food 1200, vet to come, 3 dogs", "Item|Amount", ["Food|1200", "Vet|999"]))[0], ["B3"]);
  });
  it("takes the calculation of all the others, when it alone is wrong", () => {
    const lines = make("12 chairs at 35, 3 tables at 110, 2 lamps at 24, 5% GST", "Item|Qty|Price|Amount", ["Chairs|12|35|420", "Tables|3|110|340", "Lamps|2|24|48", "Subtotal||| 808", "GST 5%||| 40.40", "Total||| 848.40"]);
    assert.deepEqual([column(lines, 3), left(lines)], [[420, 330, 48, 798, 39.9, 837.9], [[], []]]);
    const parts = (asked, amounts) => column(make(asked, "Person|Amount", amounts.map((n, i) => `P${i}|${n}`)), 1);
    assert.deepEqual(parts("divide 90 dollars equally between three", [30, 31, 30]), [30, 30, 30]);
    assert.deepEqual(parts("split 186 dollars between four, one pays 12 less", [37.5, 49.5, 48.5, 49.5]), [37.5, 49.5, 49.5, 49.5]);
    assert.deepEqual(parts("split 90 dollars between three", [30, 31, 30]), [null, null, null], "nobody said that the parts are equal");
    assert.deepEqual(column(make("share 90 $ by hours: 2, 3 and 5", "Person|Hours|Share", ["Ana|2|18", "Ben|3|28", "Cleo|5|45", "Total|10|91"]), 2), [18, 27, 45, 90]);
  });
  it("of a whole invoice, a pay sheet and a budget", () => {
    const bill = make("14 heures à 65 $, déplacement 40 $, TPS 5 %, TVQ 9,975 %", "Article|Qté|Prix|Montant", ["Travail|14|65 $|910,00 $", "Déplacement|1|40 $|40,00 $", "Sous-total|||950,00 $", "TPS||5 %|47,50 $", "TVQ||9,975 %|94,76 $", "Total|||1 092,26 $"], "fr");
    assert.deepEqual([column(bill, 3), column(bill, 1).at(-1)], [[910, 40, 950, 47.5, 94.76, 1092.26], null]);
    const pay = make("Nina 38 hours at 22, Kai 40 hours at 21, take off 12 percent", "Name|Hours|Rate|Gross|Off|Net", ["Nina|38|22|836|100.32|735.68", "Kai|40|21|840|100.80|739.20"]);
    assert.deepEqual([pay.sheet.rows[1].slice(3).map((c) => c.formula), left(pay)], [["=B2*C2", "=D2*12%", "=D2-E2"], [[], []]]);
    const spent = make("budget 400: hall 150, cake 45", "Item|Amount", ["Budget|400", "Hall|150", "Cake|45", "Total spent|195", "Left|205"]);
    assert.deepEqual(formulas(spent, 1).slice(3), ["=SUM(B3:B4)", "=B2-B5"]);
  });
});

describe("a formula that says what nobody means", () => {
  it("a share of a column reads all of it, a running sum does not", () => {
    const made = make("share 90 $ by hours: 2, 3 and 5", "Person|Hours|Share", ["Ana|2|=B/SUM(B)*90", "Ben|3|=90*B/[Total]", "Cleo|5|=B/SUM(B)*90", "Total|=SUM(B)|=SUM(C)"]);
    assert.deepEqual([formulas(made, 2)[0], formulas(made, 2)[1], column(made, 2)], ["=B2/SUM(B$2:B$4)*90", "=90*B3/B$5", [18, 27, 45, 90]]);
    assert.equal(formulas(make("100, 50, 70", "Month|Saved|So far", ["Jan|100|", "Feb|50|", "Mar|70|=SUM(B)"]), 2)[2], "=SUM(B2:B3)");
  });
  it("a budget is not a part of what is spent", () => {
    const made = make("budget 400: hall 150, cake 45", "Item|Amount", ["Budget|400", "Hall|150", "Cake|45", "Spent|=SUM(B)", "Left|=[Budget]-[Spent]"]);
    assert.deepEqual(column(made, 1).slice(3), [195, 205]);
  });
  it("a total under a subtotal holds it once", () => {
    const total = (lines) => formulas(make("work 500, paint 60, delivery 40, 15%, 5%, 100", "Item|Amount", ["Work|500", "Paint|60", "Subtotal|=SUM(B)", ...lines, "Total|=SUM(B)"]), 1).at(-1);
    assert.equal(total(["Tax|=[Subtotal]*5%"]), "=SUM(B4:B5)");
    assert.equal(total(["Discount|=[Subtotal]*15%", "Tax|=[Subtotal]*5%"]), "=B4-B5+B6");
    assert.equal(total(["Discount|=-[Subtotal]*15%", "After|=[Subtotal]+[Discount]", "Tax|=[After]*5%"]), "=SUM(B6:B7)");
    assert.equal(total(["Deposit paid|100"]), "=SUM(B5:B5)", "it may be in the total or not: left as it was");
  });
  it("a percentage is a part of the amount", () => {
    const off = make("jacket 120 at 25% off, cap 20, no discount", "Item|Price|Discount|To pay", ["Jacket|120|25%|=B-C", "Cap|20|-|=B*(1-C)"]);
    assert.deepEqual([formulas(off, 3)[0], column(off, 3)], ["=B2-B2*C2", [90, 20]]);
    const plain = make("500 dollars: Zed 40 percent, Una 35 percent, Bo the rest", "Name|Percent|Amount", ["Zed|40|=500*B", "Una|35|=500*B", "Bo|25|=500*B"]);
    assert.deepEqual([column(plain, 2), formulas(plain, 1)[2]], [[200, 175, 125], "=100-B2-B3"]);
    const marks = make("marks 80 and 70, weights 40% and 60%", "Test|Mark (%)|Weight|Points", ["One|80|40%|=B*C", "Two|70|60%|=B*C"]);
    assert.deepEqual(column(marks, 3), [32, 42]);
    const both = make("work 500, 10 percent off, 5 percent tax", "Item|Amount", ["Work|500", "Discount|10%", "Tax|5%", "Total|=[Work]-[Discount]+[Tax]"]);
    assert.deepEqual([left(both)[1], column(both, 1).at(-1)], [["B5"], null], "two readings: no figure");
  });
});

describe("parts that do not add up to what is shared", () => {
  const asked = "split a 240 dollar cabin between three, Noor pays 15 less";
  const off = ["Noor|=240/3-15", "Ben|=240/3", "Cleo|=240/3", "Total|=SUM(B)"];
  it("are left out: nobody can say who pays the difference", () => {
    const made = make(asked, "Person|Amount", off);
    assert.deepEqual([left(made)[1], column(made, 1)], [["B2", "B3", "B4"], [null, null, null, ""]]);
    assert.deepEqual(left(make("240 a night, 15 less", "Night|Price", off))[1], [], "nothing is shared");
    assert.deepEqual(left(make("split 240 dollars between 2, 3 or 4", "People|Each", ["2|=240/2", "3|=240/3", "4|=240/4"]))[1], [], "three answers");
    assert.deepEqual(left(make("split 96 dollars and a 15 percent tip between 2, Ana pays 5 less", "Who|Pays", ["Ana|=(96*1.15+5)/2-5", "Ben|=(96*1.15+5)/2", "Total|=SUM(B)"]))[1], []);
  });
  it("are put right when one of them pays double", () => {
    const made = make("partage 135 $ entre Léa, Omar et Tim ; Tim paie le double", "Nom|Montant", ["Léa|=135/3", "Omar|=135/3", "Tim|=135/3*2", "Total|=SUM(B)"], "fr");
    assert.deepEqual(column(made, 1), [33.75, 33.75, 67.5, 135]);
  });
  it("are asked for once more, and the second answer is checked too", async () => {
    const table = `# Cabin\n| Person | Amount |\n|---|---|\n${off.map((line) => `| ${line.replace("|", " | ")} |`).join("\n")}`;
    const amounts = async (second) => {
      const box = setup({ model: saying(table, second) });
      const { docId, text } = await box.ask(`Make a spreadsheet: ${asked}, with a total`);
      return [box.docs.get(docId).content.sheets[0].rows.slice(1).map((row) => row[1].value), /could not check/.test(text)];
    };
    assert.deepEqual(await amounts("CELL B2: =(240+15)/3-15\nCELL B3: =(240+15)/3\nCELL B4: =(240+15)/3"), [[70, 85, 85, 240], false]);
    assert.deepEqual(await amounts("CELL B2: =240/3-15\nCELL B3: =240/3\nCELL B4: =240/3"), [[null, null, null, ""], true]);
  });
});

describe("figures as people write them", () => {
  it("a unit beside a figure, a space in a thousand, a sign in its own cell", () => {
    const pay = make("Ana 35 h à 21,50 $, Hugo 28 h à 19 $", "Nom|Heures|Taux|Brut", ["Ana|35 h|21,50 $/h|=B*C", "Hugo|28 h|19 $/h|=B*C"], "fr");
    assert.deepEqual(column(pay, 3), [752.5, 532]);
    assert.deepEqual(column(make("3 days at 20 $/h", "Item|Time|Rate|Amount", ["Sitter|3 days|$20/h|=B*C"]), 3), [null], "days are not hours");
    assert.deepEqual(column(make("1 950 $ pour 26", "Poste|Montant", ["Total payé|1 950 $", "Par personne|=1 950/26"], "fr"), 1), [1950, 75]);
    assert.deepEqual(column(make("950 $, 9,975 %", "Poste|Montant", ["Travail|950", "TVQ|=[Travail]*9,975%"], "fr"), 1), [950, 94.76]);
    assert.equal(column(make("6 pots à 4,75 $", "Article|Qté|Prix|Montant", ["Pots|6|4,75|$|=B*C"], "fr"), 3)[0], 28.5);
  });
  it("nothing paid is 0", () => {
    assert.deepEqual(left(make("Sam paid 150, Tom paid nothing", "Name|Paid", ["Sam|150", "Tom|0"]))[0], []);
    assert.deepEqual(left(make("Sam paid 150, Tom?", "Name|Paid", ["Sam|150", "Tom|0"]))[0], ["B3"]);
  });
});

it("the total of a blank table stays a plain sum", () => {
  const made = make("a sheet for the dues of our members, with a total", "Name|Due", ["|", "|", "Total|=SUM(B)"]);
  assert.equal(formulas(made, 1).at(-1), "=SUM(B2:B3)");
});

it("what is worked out from an empty cell is empty too, until the cell is filled in", async () => {
  const table = "# Van\n| Name | Paid | Share | Balance |\n|---|---|---|---|\n| Ali | 96 | 55 | =B-C |\n| Bea | 30 | 48 | =B-C |\n| Total | =SUM(B) | =SUM(C) | =SUM(D) |";
  const box = setup({ model: saying(table, "none") });
  const { docId } = await box.ask("Make a spreadsheet: Ali paid 96, Bea paid 30, split by weight");
  const { rows } = box.docs.get(docId).content.sheets[0];
  assert.deepEqual(rows.slice(1).map((row) => row.slice(2).map((cell) => cell.value)), [[null, ""], [null, ""], ["", ""]]);
  assert.deepEqual([rows[1][3].formula, rows[3][3].formula], ['=IF(C2="","",B2-C2)', '=IF(COUNT(D2:D3)<2,"",SUM(D2:D3))']);
});

it("a sheet that is ordered, or a line for the total, makes a sheet; a question about them does not", () => {
  const job = (text) => decideJob({ text, attachments: [], doc: null });
  for (const text of ["Make a spreadsheet: rent 950, food 420, income 2800. What is left?", "Fais un tableur : loyer 950 $, revenu 2 800 $. Combien reste-t-il ?", "Split 90 dollars between Ana and Ben, show it with a total line", "Partage 96 $ entre 3 amis, avec une ligne de total"]) assert.equal(job(text), "new_sheet", text);
  for (const text of ["How do I make a spreadsheet: with a formula, or without?", "How do I add a total line in Excel 2021?", "What is a total line?", "Split 90 dollars between Ana and Ben"]) assert.equal(job(text), "answer", text);
  for (const text of ["Our costs: hall 200, food 300. Add a total row.", "Hours: Ana 5, Ben 7 at 20 dollars. With a line for the total please", "Partage 90 $ entre Ana et Ben, avec une ligne de total.", "The bill is 90 dollars for 3: divide it up and include a total row.", "Loyer 950, épicerie 420. Montre-les avec une ligne de total."]) assert.equal(job(text), "new_sheet", text);
  // Another work stays that work, and so does what only names such a line.
  for (const [text, was] of [["Send Ana an email with a total line: 40 and 50", "new_email"], ["Make 5 slides on our budget with a total line.", "new_slides"], ["Write a poem with a total line of 8 syllables", "write"], ["Remember that I like invoices with a total line, 2 decimals.", "answer"], ["Translate into French: 3 chairs, 2 tables, and a total line.", "answer"],
    ["My invoice has 3 items and a total line. Is that legal?", "answer"], ["Make a table reservation for 6 people at 7 p.m., is that possible?", "answer"],
    ["Give me a shorter version: we agreed on 4 columns and a total line.", "answer"], ["Mets ce texte au passé : le tableau a 5 colonnes et une ligne de total.", "answer"], ["List 5 things to check in an invoice with a total line", "answer"]]) assert.equal(job(text), was, text);
  assert.equal(decideJob({ text: "Split 90 dollars between Ana and Ben, show it with a total line", attachments: [{ kind: "file", name: "lease.pdf" }], doc: null }), "answer", "beside a file, as before");
});

describe("a sheet that calculates and says nothing", () => {
  it("a total never adds a whole and its parts", () => {
    const clinic = "Un traitement à la clinique coûte 640 $ et l’assurance en rembourse 80 %.";
    const parts = make(clinic, "Élément|Calcul", ["Coût du traitement|640", "Assurance (80 %)|=640*0.8", "Reste au patient|=640-(640*0.8)", "Total|=SUM(B)"], "fr");
    assert.deepEqual([formulas(parts, 1).at(-1), column(parts, 1)], ["=SUM(B3:B4)", [640, 512, 128, 640]]);
    const one = make(clinic, "Élément|Coût ($)|Taux|Montant ($)", ["Traitement|640|80%|=B*C", "Reste au patient|=B2-D2|=100%-80%|=B2-D2", "Total|=SUM(B)||=SUM(D)"], "fr");
    assert.deepEqual([column(one, 1).at(-1), column(one, 3).at(-1), left(one)], [null, 640, [[], []]], "the whole and one part: no total is right");
    const off = make("a jacket at 120 dollars, 25% off", "Item|Amount", ["Price|120", "Discount|=B2*25%", "To pay|=B2-B3", "Total|=SUM(B)"]);
    assert.deepEqual([formulas(off, 1).at(-1), column(off, 1).at(-1)], ["=B4", 90]);
    const total = (...lines) => formulas(make("40 hours at 20, 5 extra at 30, bonus 60, 5% tax", "Item|Pay", [...lines, "Total|=SUM(B)"]), 1).at(-1);
    assert.equal(total("Regular|=40*20", "Extra|=5*30", "All hours|=[Regular]+[Extra]"), "=B4");
    assert.equal(total("Regular|=40*20", "Extra|=5*30", "All hours|=[Regular]+[Extra]", "Bonus|60"), "=SUM(B4:B5)");
    assert.equal(total("Bonus|60", "Regular|=40*20", "Extra|=5*30", "All hours|=[Regular]+[Extra]"), "=B2+B5");
    assert.equal(total("Regular|=40*20", "Extra|=5*30", "Profit|=[Regular]-[Extra]"), undefined, "no total is right");
  });
  it("and is left alone where the lines are things of their own", () => {
    const total = (asked, ...lines) => formulas(make(asked, "Item|Amount", [...lines, "Total|=SUM(B)"]), 1).at(-1);
    assert.equal(total("Ana pays 60, Ben and Cleo half of it", "Ana|60", "Ben|=B2/2", "Cleo|=B2/2"), "=SUM(B2:B4)");
    assert.equal(total("hall 100, 5% tax", "Hall|100", "Tax|=B2*5%"), "=SUM(B2:B3)");
    assert.equal(total("hall 30, cake 10, drinks 20", "Hall|30", "Cake|10", "Drinks|20"), "=SUM(B2:B4)", "30 is 10 and 20 by chance");
    assert.equal(total("Ana pays 60, Ben 30 less, Cleo 30 less", "Ana|60", "Ben|=B2-30", "Cleo|=B2-30"), "=SUM(B2:B4)");
  });
  it("the two figures of an order find their places again, others are asked for, and a blank sheet stays blank", () => {
    const cloths = make("J’achète 6 nappes à 24 $ chacune avec un rabais de 20 %.", "Élément|Quantité|Prix unitaire|Calcul", ["Sous-total|||=B*C", "Rabais (20 %)|||=B2*C2*20%", "Montant à payer|||=B2*C2-(B2*C2*20%)"], "fr");
    assert.deepEqual([column(cloths, 3), left(cloths)], [[144, 28.8, 115.2], [[], []]]);
    const two = (...names) => make("6 cloths at 24 dollars and 3 lamps at 15 dollars", "Item|Qty|Price|Amount", names.map((name) => `${name}|||=B*C`));
    assert.deepEqual([column(two("Cloths", "Lamps"), 3), left(two("Cloths", "Lamps"))[0]], [[144, 45], []]);
    assert.deepEqual([column(two("Fabric", "Lights"), 3), left(two("Fabric", "Lights"))[0]], [["", ""], ["B2", "C2", "B3", "C3"]], "no 0 is shown");
    const blank = make("a sheet for the dues of our 12 members, 2 columns", "Name|Due|Paid|Left", ["|||=B-C", "|||=B-C"]);
    assert.deepEqual([formulas(blank, 3), left(blank)[0]], [["=B2-C2", "=B3-C3"], []]);
  });
});

it("cells that the model left without anything are told, and the model is asked nothing more", async () => {
  const model = saying("# Order\n| Item | Qty | Price | Amount |\n|---|---|---|---|\n| Fabric |  |  | =B*C |\n| Lights |  |  | =B*C |");
  const box = setup({ model });
  const { docId, text } = await box.ask("Make a spreadsheet: 6 cloths at 24 dollars and 3 lamps at 15 dollars");
  assert.equal(model.calls.length, 1);
  assert.deepEqual(box.docs.get(docId).content.sheets[0].rows.slice(1).map((row) => row[3].value), ["", ""]);
  assert.match(text, /left 4 amounts empty/);
});
