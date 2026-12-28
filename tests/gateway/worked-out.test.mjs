// What a model writes twice, half writes or thinks aloud: in a slide, and in a new sheet.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { saying, setup } from "./_box.mjs";
import { load } from "./_dist.mjs";

const { workedOut } = await load("gateway/engine/deckFigures.js");
const { DeckReader } = await load("gateway/engine/deck.js");
const { sheetFromTable } = await load("gateway/engine/sheetTable.js");
const { numbersIn } = await load("gateway/engine/sheets.js");
const { applyDocOps } = await import("@cocoon/shared");

const plain = (text) => text.replace(/[\u00a0\u202f]/g, " ");
const both = (cases, locale) => { for (const [text, wanted] of cases) assert.equal(plain(workedOut(text, locale)), wanted, text); };
const same = (texts, locale) => both(texts.map((text) => [text, text]), locale);

describe("a figure of a slide", () => {
  it("is written once", () => {
    both([
      ["{=45/180*100}%={=45/180*100}%", "25%"], ["25%={=45/180*100}%", "25%"], ["{=45/180}%={=45/180*100}%", "25%"], ["Total 340 = $340", "Total $340"],
      ["4,120 = $4,120", "$4,120"], ["82.75 ≈ ${=3310/40}", "$82.75"], ["{=(230-200)/200}=0.15*100}%", "15%"],
      ["Total: 265 = $265", "Total: $265"], ["Trial | 3,720 = $3,720", "Trial | $3,720"], ["0.15 = {=30/200*100}%", "15%"], ["{=30/200} = 15%", "15%"], ["{=30/200*100} = 15%", "15%"], ["61.2%=61.2%", "61.2%"],
    ], "en");
    both([["1 250 = 1 250 $", "1 250 $"], ["37,5 % = {=3/8*100} %", "37,5 %"], ["Coût 80 = 80 $", "Coût 80 $"]], "fr");
  });
  it("two figures stay two", () => {
    same(["2025 = 214", "$1,200 + $300 = $1,500", "300 + 40 = 40%", "12 × 5 = 60", "5 = 5", "Ratio 3 = 3", "20% = $20", "$20 = 20%", "9.7 ≈ $10", "1 kg = 2.2 lb", "50% = 0.5 kg", "10 = 10.5%", "Room 12 = 12 seats", "$20 = 20 tickets", "Zone 3 = $3", "40 = 40%"], "en");
    same(["8 h 30 = 8,5 h", "3 $ = 3 billets"], "fr");
  });
  it("two ways to write a share are both kept, when a person could have written them", () => {
    same(["0.4 = 40%", "Find it: 0.4 × 100% = 40%", "2/5 = 0.4 = 40%", "Whole: 1 = 100%", "0.4*100% = 40%", "0.4 ≈ 40%"], "en");
    same(["0,4 = 40 %", "2/5 = 0,4 = 40 %"], "fr");
    both([["2/5 = 0.4 = {=2/5*100}%", "2/5 = 0.4 = 40%"], ["0.4 = {=30/200*100}%", "0.4 = 15%"]], "en");
  });
  it("whose braces or sign are missing is worked out", () => {
    both([["0.15*100}%", "15%"], ["{0.15*100}%", "15%"], ["0.15*100%", "15%"], ["{=45/180*100 %", "25 %"], ["Fuel 3*40} dollars", "Fuel 120 dollars"], ["Up: {=2+2} then {=3*4", "Up: 4 then 12"]], "en");
  });
  it("whose calculation was cut is left out, and not its words", () => {
    both([["May: $980, or {=980/4100*", "May: $980"], ["Mai : 980 $, soit {=980/", "Mai : 980 $"], ["Paid {=", "Paid"]], "en");
  });
  it("braces, stars and shares that are no calculation stay", () => {
    same(["Set {a, b}", "Choose {1 or 2}", "3 * 4 grid", "Rated 4.5*", "0.5 kg at 100%", "Code 12}", "1.15*100%", "Size 10*100 cm"], "en");
    same(["For ages {4-7}", "From {8-16}", "On 14/11}", "On 14/11/2027}", "Lost 5-1} again", "Always {24/7}", "A sheet of {20×30} cm", "Grades {3+4}"], "en");
  });
  it("what grew is said by what it grew", () => {
    both([["{=230/200*100}% growth", "15% growth"], ["Growth of {=230/200*100}%", "Growth of 15%"], ["Sales up {=(230/200)*100}%", "Sales up 15%"], ["{=230/200*100-1}%", "15%"], ["{=230/200}% more", "15% more"]], "en");
    both([["Hausse de {=230/200*100} %", "Hausse de 15 %"], ["Hausse des frais de garde : {=230/200*100} %", "Hausse des frais de garde : 15 %"], ["Croissance d’ici mai : {=230/200*100} %", "Croissance d’ici mai : 15 %"], ["{=230/200*100} % de plus", "15 % de plus"]], "fr");
  });
  it("a share, a level and a growth that is right stay as they are", () => {
    both([
      ["{=230/200*100}% of last year", "115% of last year"], ["Up to {=230/200*100}% of the goal", "Up to 115% of the goal"], ["{=30/200*100}% growth", "15% growth"], ["{=(230-200)/200*100}% growth", "15% growth"],
      ["{=600/200*100}% more", "300% more"], ["Increase: {=230/200*100}% of last year", "Increase: 115% of last year"], ["Increase in visits: {=230/200*100}% of last year", "Increase in visits: 115% of last year"], ["After the rise, sales: {=230/200*100}%", "After the rise, sales: 115%"], ["Increase in rent, new level: {=230/200*100}%", "Increase in rent, new level: 115%"], ["Growth of {=230/200*100}% of the fund", "Growth of 15% of the fund"], ["Group {=230/200*100}%", "Group 115%"], ["{=230/200*100}% moreover", "115% moreover"],
    ], "en");
  });
  it("in the name of a chart too, and a name without one stays word for word", () => {
    const named = (name) => { const deck = new DeckReader(numbersIn("200 230"), "fr", {}); return [...deck.push(`SLIDE: Visites | Le bilan\nCHART: bar | ${name} | 2025 = 200 | 2026 = 230\n`), ...deck.end()][0].chart.series[0].name; };
    assert.equal(plain(named("Visites {=(230-200)/200*100} %")), "Visites 15 %");
    assert.equal(named("Visites de 2025 = $38148"), "Visites");
    assert.equal(named("Visites $38148"), "Visites $38148");
  });
  it("a long line takes no time", () => {
    const long = (n) => [`5${" ".repeat(20 * n)}%`, "1*(2+".repeat(4 * n), "{=".repeat(8 * n), "1%=1%".repeat(4 * n), "{=1}=".repeat(6 * n), "1 234 ".repeat(5 * n), `0.1${" = {=1/2".repeat(4 * n)}`, `${"growth of a ".repeat(3 * n)}: {=230/200*100}%`, `{=230/200*100}% ${"growth of ".repeat(3 * n)}`, `${"{1}".repeat(6 * n)}1*1`];
    /** The best of three: a computer that does something else meanwhile is not the code. */
    const timeOf = (n) => Math.min(...[1, 2, 3].map(() => { const start = performance.now(); for (const text of long(n)) workedOut(text, "en"); return performance.now() - start; }));
    workedOut(long(1000)[0], "en");
    // Four times the length takes four times the time; with its square, sixteen.
    const [short, full] = [timeOf(250), timeOf(1000)];
    assert.ok(full < short * 8 + 50, `${Math.round(short)} ms, then ${Math.round(full)} ms`);
  });
});

const made = (head, ...rows) => {
  const line = (cells) => `| ${cells.join(" | ")} |`;
  const text = [line(head), line(head.map(() => "---")), ...rows.map(line)].join("\n");
  return sheetFromTable(text, "Sheet", numbersIn(text), "en");
};
const column = ({ sheet }, c) => sheet.rows.slice(1).map((row) => row[c]?.formula ?? row[c]?.value ?? null);

describe("a total of a new sheet", () => {
  const camp = made(["Part", "Item", "Amount"], ["In", "Plots", "=(40-3)*30"], ["In", "Grant", "900"], ["Total in", "=(40-3)*30+900", "=(40-3)*30+900"], ["Out", "Sand", "=7*31.5"], ["Out", "Rope", "80"], ["Out", "Paint", "45.5"], ["Total out", "=7*31.5+80+45.5", "=7*31.5+80+45.5"], ["Net", "In less out", "=((40-3)*30+900)-(7*31.5+80+45.5)"]);
  it("adds the cells above it, and what follows points to it", () => {
    assert.deepEqual(column(camp, 2), ["=(40-3)*30", 900, "=SUM(C2:C3)", "=7*31.5", 80, 45.5, "=SUM(C5:C7)", "=C4-C8"]);
    assert.equal(camp.sheet.rows[8][2].value, 1664);
    assert.deepEqual(column(camp, 1), ["Plots", "Grant", null, "Sand", "Rope", "Paint", null, "In less out"]);
  });
  it("follows a figure that is changed", () => {
    const { sheet } = camp;
    const after = applyDocOps({ kind: "sheet", sheets: [sheet] }, [{ op: "set_cells", sheetId: sheet.id, cells: [{ row: 2, col: 2, cell: { value: 1000 } }] }]).sheets[0];
    assert.deepEqual([after.rows[3][2].value, after.rows[8][2].value], [2110, 1764]);
  });
  it("a line that goes on from another one points to it", () => {
    const trip = made(["Item", "Cost"], ["Bus", "=2*300"], ["Lunch", "=48*5.5"], ["Total", "=2*300+48*5.5"], ["Left", "=(2*300+48*5.5)-400"], ["Each", "=((2*300+48*5.5)-400)/48"], ["More", "=2*300+48*5.5+10"]);
    assert.deepEqual(column(trip, 1).slice(2), ["=SUM(B2:B3)", "=B4-400", "=B5/48", "=B4+10"]);
  });
  for (const [name, rows, wanted] of [
    ["the same sum with other figures", [["A", 100], ["B", 200], ["Total", "=150+150"]], "=150+150"],
    ["a line that is not counted", [["A", 100], ["B", 200], ["C", 300], ["Total", "=100+200"]], "=100+200"],
    ["the first line is not counted", [["A", 50], ["B", 100], ["C", 200], ["Total", "=100+200"]], "=100+200"],
    ["a line that is not above", [["A", 100], ["B", 200], ["Total", "=100+200+50"]], "=100+200+50"],
    ["one figure for two lines", [["A", 100], ["B", 100], ["C", 200], ["Total", "=100+200+200"]], "=100+200+200"],
    ["something taken away", [["A", 100], ["B", 200], ["Total", "=100+200-50"]], "=100+200-50"],
    ["words between the lines", [["A", 100], ["B", "to come"], ["C", 200], ["Total", "=100+200"]], "=100+200"],
    ["no line of totals", [["A", 100], ["B", 200], ["Both", "=100+200"]], "=100+200"],
    ["a total that points already", [["A", 100], ["B", 200], ["Total", "=B2+B3"]], "=B2+B3"],
  ]) it(`stays as it was written: ${name}`, () => assert.equal(column(made(["Item", "Cost"], ...rows), 1).at(-1), wanted));
});

describe("a draft in a cell", () => {
  it("is left out, once, and the other cells stay", () => {
    const { sheet, drafts, empty } = made(["Who", "Paid", "Share"], ["Ana", 90, "[total]/3? no, use =300/3? better"], ["Lou", 210, "=300/3"], ["Kim", 0, "started =MAX(2,3); =MAX(2,3)*4"]);
    assert.deepEqual([drafts, empty.length, column({ sheet }, 2)], [2, 0, [null, "=300/3", null]]);
  });
  it("a formula that asks and compares is no draft", () => {
    const { drafts, sheet } = made(["Item", "Cost", "Fee"], ["A", 40, '=IF(B2>=30,B2*2,IF(B2=0,0,B2*3))'], ["B", 10, '=IF(B3="?",0,B3*2)']);
    assert.deepEqual([drafts, sheet.rows[1][2].value, sheet.rows[2][2].value], [0, 80, 20]);
  });
  it("remarks and labels stay", () => {
    const notes = ["38 of 42 (=42-4 free)", "55 / 20 = 2.75, so 3", "Paid? = yes", "a = b; c = d", "Is it 3*4?", "Ask Lou: 2 x 3 = 6?", "2 ways: X=5*2? Y=4*2", "2 ways: X = 5*2? Y = 4*2"];
    const { sheet, drafts } = made(["Item", "Note"], ...notes.map((note, i) => [`Line ${i + 1}`, note]), ["Use =2*3? or =2*4?", "a label"]);
    assert.deepEqual([drafts, column({ sheet }, 1), sheet.rows.at(-1)[0].value], [0, [...notes, "a label"], "Use =2*3? or =2*4?"]);
  });
  it("is said in the conversation, and the model is not asked again", async () => {
    const model = saying("# Trip\n\n| Who | Paid | Share |\n|---|---|---|\n| Ana | 90 | no, use =300/3? better |\n| Lou | 210 | =300/3 |");
    const message = await setup({ model }).ask("Make a sheet to split 300 dollars between 3: Ana paid 90 and Lou 210");
    assert.match(message.text, /I left out one thing I could not check\./);
    assert.doesNotMatch(message.text, /amount empty/);
    assert.equal(model.calls.length, 1);
  });
});
