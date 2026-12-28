import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { takesLess } from "./_clock.mjs";
import * as core from "../../packages/shared/dist/index.js";

const { applyDocOps, blocksToMarkdown, cellText, contentToMarkdown, describeOp, diffWords, DocOpError, emptyContent, markdownToBlocks,
  opsConflict, opTarget, parseA1, parseBlocks, parseContent, parseDocOps, parseInput, recalculate, shiftFormula, SUPPORTED_FUNCTIONS, toA1 } = core;

/** Far above the usual time, far under what a quadratic slip would take: a busy computer must not fail the tests. */
const SLOW = 8_000;
const c = (v) => (typeof v === "string" && v.startsWith("=") ? { value: null, formula: v } : { value: v });
const sheet = (rows, name = "S", id = name) => ({ id, name, rows: rows.map((r) => r.map(c)), charts: [] });
/** Calculates one formula beside a grid that starts in A1; the formula itself is far away. */
const calc = (formula, grid = [[]]) => {
  const s = sheet(grid);
  while (s.rows.length < 30) s.rows.push([]);
  s.rows[29] = [...Array(26).fill({ value: null }), c(formula)];
  const cell = recalculate([s])[0].rows[29][26];
  return cell.error ?? cell.value;
};
const throws = (fn, reason) => assert.throws(fn, (e) => e instanceof DocOpError && e.reason === reason, reason);
const p = (id, text) => ({ id, type: "paragraph", runs: [{ text }], author: "user" });
const text = (...blocks) => ({ kind: "text", blocks });
const nb = (s) => s.replace(/[\u00a0\u202f]/g, " ");

describe("addresses", () => {
  test("read and write", () => {
    assert.deepEqual(parseA1("B2:C9"), { startRow: 1, startCol: 1, endRow: 8, endCol: 2 });
    assert.deepEqual(parseA1("$c$9:b2"), { startRow: 1, startCol: 1, endRow: 8, endCol: 2 });
    assert.deepEqual(parseA1("AA1"), { startRow: 0, startCol: 26, endRow: 0, endCol: 26 });
    for (const bad of ["", "B0", "hello", "B2:", "A1 B2"]) assert.equal(parseA1(bad), null, bad);
    assert.equal(toA1(0, 0), "A1");
    assert.equal(toA1(9, 701), "ZZ10");
    assert.equal(toA1(0, 702), "AAA1");
  });
  test("shift", () => {
    assert.equal(shiftFormula("=A1+$B$2+C$3+$D4", 1, 1), "=B2+$B$2+D$3+$D5");
    assert.equal(shiftFormula('=SUM(A1:A3)&"A1"', 2, 0), '=SUM(A3:A5)&"A1"');
    assert.equal(shiftFormula("='My sheet'!A1", 0, 2), "='My sheet'!C1");
    assert.equal(shiftFormula("=A1", -1, 0), "=#REF!");
    assert.equal(shiftFormula("=SUM(A:A)", 5, 1), "=SUM(B:B)");
    assert.equal(shiftFormula("=broken((", 1, 1), "=broken((");
  });
});

describe("calculation", () => {
  test("cents are right", () => {
    assert.equal(calc("=0.1+0.2"), 0.3);
    assert.equal(calc("=10000.3-10000.2"), 0.1);
    assert.equal(calc("=0.3-0.1-0.2"), 0);
    assert.equal(calc("=SUM(A1:A3)", [[0.1], [0.2], [-0.3]]), 0);
    assert.equal(calc("=ROUND(1.005,2)"), 1.01);
    assert.equal(calc("=ROUND(-2.5,0)"), -3);
    assert.equal(calc("=ROUND(1250,-2)"), 1300);
    assert.equal(calc("=ROUNDUP(0.1+0.2,1)"), 0.3);
    assert.equal(calc("=ROUNDDOWN(-1.99,1)"), -1.9);
    assert.equal(calc("=ROUND(A1*0.09975,2)", [[1234.56]]), 123.15);
    assert.equal(calc("=1/3*3"), 1);
    assert.equal(calc("=123456789012.34+0.01"), 123456789012.35);
    assert.equal(calc("=0.1+0.2=0.3"), true);
  });
  test("a third kept whole between cells", () => {
    const [s] = recalculate([sheet([["=1/3", "=A1*3", "=ROUNDDOWN(B1,0)"]])]);
    assert.deepEqual(s.rows[0].map((x) => x.value), [0.333333333333, 1, 1]);
  });
  test("operators, in the order of Excel", () => {
    const cases = { "=1+2*3": 7, "=(1+2)*3": 9, "=-2^2": 4, "=2^3^2": 64, "=50%*200": 100, "=10-2-3": 5, '="a"&1+1': "a2", "=2<>3": true, '="Été"="été"': true, '=1<"a"': true, "=--3": 3, "=1e3": 1000, "=TRUE+1": 2 };
    for (const [f, v] of Object.entries(cases)) assert.equal(calc(f), v, f);
  });
  test("every function", () => {
    const grid = [["Pommes", 10, "a"], ["Poires", 20, "b"], ["Pommes", 30, null], ["Raisin", 40, "2026-12-24"]];
    const cases = {
      "=SUM(B1:B4,5)": 105, "=AVERAGE(B1:B4)": 25, "=MIN(B1:B4)": 10, "=MAX(B1:B4)": 40, "=COUNT(A1:C4)": 5, "=COUNTA(C1:C4)": 3,
      '=IF(B1>5,"yes","no")': "yes", "=IF(B1>50,1)": false, "=AND(B1=10,B2=20)": true, "=OR(FALSE,B1=0)": false, "=NOT(TRUE)": false,
      "=ABS(-4)": 4, '=SUMIF(A1:A4,"pommes",B1:B4)': 40, '=SUMIF(B1:B4,">=20")': 90, '=COUNTIF(A1:A4,"Po*")': 3, '=COUNTIF(A1:A4,"<>Pommes")': 2,
      '=AVERAGEIF(A1:A4,"Pommes",B1:B4)': 20, '=IFERROR(1/0,"-")': "-", '=CONCAT(A1:A2,"!")': "PommesPoires!", '=CONCATENATE("a",1)': "a1",
      "=LEFT(A1,3)": "Pom", "=RIGHT(A1,2)": "es", "=LEN(A1)": 6, "=UPPER(A1)": "POMMES", '=LOWER("É")': "é", '=TRIM("  a   b ")': "a b",
      "=YEAR(C4)": 2026, "=MONTH(C4)": 12, "=DAY(C4)": 24, '=VLOOKUP("Raisin",A1:B4,2,FALSE)': 40, "=VLOOKUP(25,B1:B4,1)": 20,
      '=VLOOKUP("x",A1:B4,2,FALSE)': "#N/A", "=PRODUCT(B1:B2)": 200, "=MEDIAN(B1:B4)": 25, "=ROUND(2.345,2)": 2.35, "=ROUNDUP(2.1,0)": 3, "=ROUNDDOWN(2.9,0)": 2,
      '=SUMIFS(B1:B4,A1:A4,"Pommes",B1:B4,">10")': 30, '=COUNTIFS(A1:A4,"Pommes",B1:B4,">10")': 1, '=AVERAGEIFS(B1:B4,A1:A4,"Pommes")': 20,
      '=MINIFS(B1:B4,A1:A4,"Pommes")': 10, '=MAXIFS(B1:B4,A1:A4,"Pommes")': 30, '=SUMIFS(B1:B3,A1:A4,"Pommes")': "#VALUE!",
      "=SUMPRODUCT(B1:B2,B3:B4)": 1100, '=SUMPRODUCT((A1:A4="pommes")*B1:B4)': 40, '=SUMPRODUCT(--(B1:B4>15),B1:B4)': 90, "=SUMPRODUCT(A1:A4,B1:B4)": 0,
      "=INDEX(A1:A4,MATCH(MAX(B1:B4),B1:B4,0))": "Raisin", "=INDEX(A1:B4,2,2)": 20, "=INDEX(A1:A4,9)": "#REF!", '=MATCH("z",A1:A4,0)': "#N/A", "=MATCH(25,B1:B4)": 2, "=INDEX(A1:C1,2)": 10,
      "=MOD(-0.25,1)": 0.75, "=MOD(7,3)": 1, "=MOD(1,0)": "#DIV/0!", "=INT(-1.5)": -2, "=INT(0.1+0.2)": 0, "=DATE(2026,14,1)": "2027-02-01",
      "=WEEKDAY(C4)": 5, "=WEEKDAY(C4,2)": 4, "=IFS(B1>50,1,B1>5,2)": 2, "=IFS(B1>50,1)": "#N/A", "=ISBLANK(C3)": true, "=ISBLANK(C1)": false, "=ISNUMBER(B1)": true, "=ISNUMBER(A1)": false,
      "=COUNTBLANK(C1:C4)": 1, "=COUNTBLANK(A1:C9)": 16,
      "=LARGE(B1:B4,2)": 30, "=SMALL(B1:B4,2)": 20, "=LARGE(B1:B4,9)": "#NUM!", "=LARGE(C4:C4,1)": "2026-12-24", "=RANK(B3,B1:B4)": 2, "=RANK(B1,B1:B4,1)": 1, "=RANK(5,B1:B4)": "#N/A",
      '=IFNA(MATCH("z",A1:A4,0),"-")': "-", '=IFNA(1/0,"-")': "#DIV/0!", "=ISTEXT(A1)": true, "=ISTEXT(C4)": false, "=N(A1)": 0, "=N(B2)": 20, "=N(C3)": 0, "=N(TRUE)": 1,
      "=ROW(B3)": 3, '=XLOOKUP("raisin",A1:A4,B1:B4)': 40, '=XLOOKUP("Kiwi",A1:A4,B1:B4)': "#N/A", '=XLOOKUP("Kiwi",A1:A4,B1:B4,"none")': "none",
      '=XLOOKUP(20,B1:B4,A1:A4,"",0)': "Poires", '=XLOOKUP(25,B1:B4,A1:A4,"",-1)': "#VALUE!", '=XLOOKUP(20,B1:B4,A1:A3)': "#VALUE!", '=XLOOKUP("a",A1:C1,A2:C2)': "b",
      '=MID("Pommes",2,3)': "omm", '=MID("a",0,1)': "#VALUE!", '=SUBSTITUTE("a-b-c","-"," ")': "a b c", '=SUBSTITUTE("a","","x")': "a", '=PROPER("rue DE L\'éTÉ")': "Rue De L'Été",
      '=DAYS("2027-01-03",C4)': 10, "=EDATE(C4,2)": "2027-02-24", '=EDATE("2026-12-31",2)': "2027-02-28", '=EDATE("2027-03-31",-1)': "2027-02-28",
    };
    for (const [f, v] of Object.entries(cases)) assert.equal(calc(f, grid), v, f);
    assert.match(calc("=TODAY()"), /^\d{4}-\d\d-\d\d$/);
    const tested = `${Object.keys(cases).join(" ")} TODAY(`;
    for (const name of SUPPORTED_FUNCTIONS) assert.ok(tested.includes(`${name}(`), name);
  });
  test("a row knows its number, wherever it is", () => {
    const [s] = recalculate([sheet([["Rank"], ["=ROW()-1"], ["=ROW()-1"], ["=ROW(A4)"], ["=SUM(A2:A4)"]])]);
    assert.deepEqual(s.rows.map((r) => r[0].value), ["Rank", 1, 2, 4, 7]);
  });
  test("a star or a question mark in what is searched is itself, except where Excel says otherwise", () => {
    const grid = [["Bolt", 5], ["B*", 6], ["Nut?", 7], ["Nuts", 8]];
    assert.deepEqual(['=XLOOKUP("b*",A1:A4,B1:B4)', '=XLOOKUP("nut?",A1:A4,B1:B4)', '=XLOOKUP("N*",A1:A4,B1:B4,"none")'].map((f) => calc(f, grid)), [6, 7, "none"]);
    assert.equal(calc('=MATCH("n*",A1:A4,0)', grid), 3);
  });
  test("dates", () => {
    const grid = [["2026-12-24", "2027-01-03"]];
    assert.equal(calc("=A1+30", grid), "2027-01-23");
    assert.equal(calc("=B1-A1", grid), 10);
    assert.equal(calc("=MAX(A1:B1)", grid), "2027-01-03");
    assert.equal(calc("=A1<B1", grid), true);
  });
  test("hours of work, written as people write them", () => {
    const grid = [["08:00", "16:30", 30], ["18:00", "00:30", null], ["9:15", "noon", null]];
    assert.equal(calc("=(B1-A1)*24-C1/60", grid), 8);
    assert.equal(calc("=MOD(B2-A2,1)*24", grid), 6.5);
    assert.equal(calc("=B3-A3", grid), "#VALUE!");
    assert.equal(calc('=IF(A1="08:00",1,0)', grid), 1);
    assert.equal(calc("=SUM(A1:B1)*24", grid), 24.5);
    assert.equal(calc("=SUM(A3:B3)*24", grid), 9.25);
    assert.equal(calc('=A1&" to "&B1', grid), "08:00 to 16:30");
  });
  test("hours compare, count and add up as numbers, not as words", () => {
    const grid = [["9:00", "10:00", "Ann"], ["23:00", "00:30", "Bob"], ["10:15", "12:00", "Ann"], ["late", "26:30", "Bob"]];
    const cases = {
      "=A1<B1": true, "=IF(B1<A1,B1+1-A1,B1-A1)*24": 1, "=IF(B2<A2,B2+1-A2,B2-A2)*24": 1.5, '="09:00"=A1': true, "=A1<0.5": true,
      "=MIN(A1:A3)": "09:00", "=MAX(A1:B3)": "23:00", "=MAX(B1:B4)": "26:30", "=COUNT(A1:A4)": 3, "=ISNUMBER(A1)": true, "=ISNUMBER(A4)": false, "=AVERAGE(A1,B1)*24": 9.5,
      '=COUNTIF(A1:A4,"9:00")': 1, '=COUNTIF(A1:A4,">=10:00")': 2, '=SUMIF(C1:C4,"Ann",A1:A4)*24': 19.25, '=SUMIFS(B1:B4,C1:C4,"Bob")*24': 27,
      "=MATCH(B1,B1:B4,0)": 1, "=SUMPRODUCT(B1:B3-A1:A3)*24": -19.75, "=SUMPRODUCT(B1:B4)*24": 49, "=A4<A1": false,
    };
    for (const [f, v] of Object.entries(cases)) assert.equal(calc(f, grid), v, f);
    assert.equal(calc('=COUNTIF(A1:A2,">2026-01-01")', [["2026-03-01"], ["none"]]), 1);
  });
  test("SUMPRODUCT goes row by row into the functions of one cell", () => {
    const grid = [["ab", 1, "2026-01-05"], [null, 2, "2026-02-10"], ["abc", 3, "2026-01-20"]];
    const cases = {
      "=SUMPRODUCT(--ISBLANK(A1:A3))": 1, "=SUMPRODUCT(--NOT(ISBLANK(A1:A3)))": 2, "=SUMPRODUCT(ISNUMBER(B1:B3)*B1:B3)": 6, "=SUMPRODUCT((MONTH(C1:C3)=1)*B1:B3)": 4,
      "=SUMPRODUCT(LEN(A1:A3))": 5, '=SUMPRODUCT(IF(LEFT(A1:A3,1)="a",1,0)*B1:B3)': 4, "=SUMPRODUCT(B1:B3/MAX(B1:B3))": 2, "=SUMPRODUCT(B1:B3*SUM(B1:B3))": 36,
      "=ISBLANK(A1:A3)": "#VALUE!", "=ISNUMBER(A1:A3)": "#VALUE!", "=ISBLANK(A2)": true,
    };
    for (const [f, v] of Object.entries(cases)) assert.equal(calc(f, grid), v, f);
  });
  test("a function Cocoon does not know is never hidden by another", () => {
    for (const f of ['=ISNUMBER(SEARCH("a",A1))', '=IFERROR(SEARCH("a",A1),0)', '=ISBLANK(SEARCH("a",A1))', '=SUMPRODUCT(--ISNUMBER(SEARCH("a",A1:A2)))']) assert.equal(calc(f, [["a"], ["b"]]), "#NAME?", f);
    assert.equal(calc("=ISNUMBER(1/0)"), false);
  });
  test("MATCH takes « * » and « ? » when it looks for the same words", () => {
    const grid = [["Oak"], ["Birch"], ["Beech"]];
    assert.equal(calc('=MATCH("b*",A1:A3,0)', grid), 2);
    assert.equal(calc('=MATCH("b?e*",A1:A3,0)', grid), 3);
  });
  test("the new names in French", () => {
    const grid = [["a", 1], ["b", 2], ["a", 3]];
    assert.equal(calc('=SOMME.SI.ENS(B1:B3;A1:A3;"a")', grid), 4);
    assert.equal(calc("=INDEX(A1:A3;EQUIV(2;B1:B3;0))", grid), "b");
    assert.equal(calc('=NB.SI.ENS(A1:A3;"a";B1:B3;">1")', grid), 1);
  });
  test("errors keep the formula and travel", () => {
    const [s] = recalculate([sheet([["=1/0", "=A1+1", "=SQRT(4)", "=Nope!A1", "=1+", "=constructor(1)", '="a"*2', "=SUM(A1:B1)"]])]);
    assert.deepEqual(s.rows[0].map((x) => x.error), ["#DIV/0!", "#DIV/0!", "#NAME?", "#REF!", "#NAME?", "#NAME?", "#VALUE!", "#DIV/0!"]);
    assert.equal(s.rows[0][2].formula, "=SQRT(4)");
    assert.equal(s.rows[0][2].value, null);
  });
  test("an error goes away once repaired", () => {
    const [a] = recalculate([sheet([["=1/B1", 0]])]);
    const [b] = recalculate([{ ...a, rows: [[a.rows[0][0], { value: 2 }]] }]);
    assert.deepEqual(b.rows[0][0], { value: 0.5, formula: "=1/B1" });
  });
  test("cycles", () => {
    const [s] = recalculate([sheet([["=B1", "=C1", "=A1", "=A1+1", "=E1", 5, "=F1*2"]])]);
    assert.deepEqual(s.rows[0].map((x) => x.error ?? x.value), ["#CYCLE!", "#CYCLE!", "#CYCLE!", "#CYCLE!", "#CYCLE!", 5, 10]);
  });
  test("order does not matter; other sheets; whole columns", () => {
    const out = recalculate([sheet([["=B1*2", "=C1+1", 4]]), sheet([["='Mes ventes'!A1+S!A1"], ["=SUM(S!A:C)"]], "T"), sheet([[100]], "Mes ventes")]);
    assert.equal(out[0].rows[0][0].value, 10);
    assert.equal(out[1].rows[0][0].value, 110);
    assert.equal(out[1].rows[1][0].value, 19);
  });
  test("same objects when nothing changes", () => {
    const once = recalculate([sheet([[1, "=A1"], [3]]), sheet([[1]], "T")]);
    assert.equal(recalculate(once), once);
    const next = recalculate([{ ...once[0], rows: [[{ value: 2 }, once[0].rows[0][1]], once[0].rows[1]] }, once[1]]);
    assert.equal(next[0].rows[1], once[0].rows[1]);
    assert.equal(next[1], once[1]);
  });
  test("a running total 20 000 rows deep, quickly", async () => {
    // Each cell needs the one below it, so the first one read depends on all the others.
    const rows = Array.from({ length: 20_000 }, (_, i) => [0.01, i < 19_999 ? `=B${i + 2}+A${i + 1}` : "=A20000"]);
    await takesLess(SLOW, () => assert.equal(recalculate([sheet(rows)])[0].rows[0][1].value, 200));
  });
  test("hostile formulas end", () => {
    assert.equal(calc(`=${"(".repeat(4_000)}1${")".repeat(4_000)}`), "#NAME?");
    assert.equal(calc(`=${"1+".repeat(4_000)}1`), 4001);
    assert.equal(calc(`=COUNTIF(A1:A1,"${"*a".repeat(500)}b")`, [["a".repeat(20_000)]]), 0);
    const doubling = Array.from({ length: 60 }, (_, i) => [i ? `=A${i}&A${i}` : "xx"]);
    assert.equal(recalculate([sheet(doubling)])[0].rows[59][0].error, "#VALUE!");
  });
});

describe("typing and reading cells", () => {
  test("a cell keeps where its value was read, and nothing else that is given with it", () => {
    const from = { sourcePath: "/a/roof.pdf", fileName: "roof.pdf", location: "page 1", excerpt: "Total | $574.88" };
    const sent = (source) => parseDocOps([{ op: "set_cells", sheetId: "s", cells: [{ row: 1, col: 0, cell: { value: 574.88, from: source } }] }])[0].cells[0].cell;
    assert.deepEqual(sent({ ...from, evil: 1 }), { value: 574.88, from });
    for (const bad of ["roof.pdf", { ...from, excerpt: 3 }, { fileName: "roof.pdf" }]) assert.throws(() => sent(bad), (e) => e instanceof core.DocOpError, JSON.stringify(bad));
  });

  test("numbers", () => {
    const cases = [
      ["1 234,50 $", "fr", { value: 1234.5, format: "currency" }], ["$1,234.50", "en", { value: 1234.5, format: "currency" }],
      ["-$5", "en", { value: -5, format: "currency" }], ["($1,234.50)", "en", { value: -1234.5, format: "currency" }],
      ["12 %", "fr", { value: 0.12, format: "percent" }], ["9,975 %", "fr", { value: 0.09975, format: "percent" }], ["12%", "en", { value: 0.12, format: "percent" }],
      ["1,234", "en", { value: 1234, format: "number" }], ["1,234", "fr", { value: 1.234 }], ["1\u202f234\u00a0567,8", "fr", { value: 1234567.8, format: "number" }],
      ["3.5", "fr", { value: 3.5 }], ["3,5", "en", { value: 3.5 }], ["42", "en", { value: 42 }], ["", "en", { value: null }],
      ["0123", "en", { value: "0123" }], ["514 555-1234", "fr", { value: "514 555-1234" }], ["'42", "en", { value: "42" }], ["(12)", "en", { value: "(12)" }],
      ["VRAI", "fr", { value: true }], ["Total", "fr", { value: "Total" }], ["4111111111111111", "en", { value: "4111111111111111" }],
    ];
    for (const [t, locale, cell] of cases) assert.deepEqual(parseInput(t, locale), cell, `${t} ${locale}`);
  });
  test("dates", () => {
    const cases = [["2026-12-24", "en"], ["24/12/2026", "fr"], ["12/24/2026", "en"], ["24 décembre 2026", "fr"], ["December 24, 2026", "en"], ["24 déc. 2026", "fr"], ["2026/12/24", "fr"]];
    for (const [t, locale] of cases) assert.deepEqual(parseInput(t, locale), { value: "2026-12-24", format: "date" }, t);
    assert.equal(parseInput("1er août 2026", "fr").value, "2026-08-01");
    assert.equal(parseInput("1 juillet 2026", "fr").value, "2026-07-01");
    assert.equal(parseInput("2026-02-30", "en").format, undefined);
    assert.equal(parseInput("Marie 24 2026", "en").format, undefined);
  });
  test("formulas in French become those of the file", () => {
    assert.equal(parseInput("=SOMME(A1;B1)", "fr").formula, "=SUM(A1,B1)");
    assert.equal(parseInput("=ARRONDI(A1*1,15;2)", "fr").formula, "=ROUND(A1*1.15,2)");
    assert.equal(parseInput("=A1*1,15", "fr").formula, "=A1*1.15");
    assert.equal(parseInput("=SUM(1,2)", "fr").formula, "=SUM(1,2)");
    assert.equal(parseInput('=SI(A1>0;"1,5";"non")', "fr").formula, '=IF(A1>0,"1,5","non")');
    assert.equal(parseInput("=A1*2", "en").formula, "=A1*2");
  });
  test("shown", () => {
    const cases = [
      [{ value: 1234.5, format: "currency" }, "1 234,50 $", "$1,234.50"], [{ value: 0.0998, format: "percent" }, "9,98 %", "9.98%"],
      [{ value: 1234.5, format: "number" }, "1 234,50", "1,234.50"], [{ value: 2026 }, "2026", "2026"], [{ value: 0.5 }, "0,5", "0.5"],
      [{ value: true }, "VRAI", "TRUE"], [{ value: null }, "", ""], [{ value: null, error: "#REF!" }, "#REF!", "#REF!"],
      [{ value: 46380, format: "date" }, "2026-12-24", "2026-12-24"],
    ];
    for (const [cell, fr, en] of cases) assert.deepEqual([nb(cellText(cell, "fr")), nb(cellText(cell, "en"))], [fr, en]);
    assert.equal(cellText(undefined, "en"), "");
  });
});

describe("applyDocOps", () => {
  const doc = text(p("a", "A"), p("b", "B"), p("c", "C"));
  const ids = (d) => d.blocks.map((b) => b.id).join("");
  test("blocks", () => {
    const frozen = JSON.stringify(doc);
    assert.equal(ids(applyDocOps(doc, [{ op: "insert_block", afterId: null, block: p("x", "X") }])), "xabc");
    assert.equal(ids(applyDocOps(doc, [{ op: "insert_block", afterId: "b", block: p("x", "X") }])), "abxc");
    assert.equal(ids(applyDocOps(doc, [{ op: "move_block", blockId: "a", afterId: "c" }])), "bca");
    assert.equal(ids(applyDocOps(doc, [{ op: "move_block", blockId: "c", afterId: null }])), "cab");
    assert.equal(ids(applyDocOps(doc, [{ op: "delete_block", blockId: "b" }])), "ac");
    const next = applyDocOps(doc, [{ op: "replace_block", blockId: "b", block: p("b", "new") }]);
    assert.equal(next.blocks[0], doc.blocks[0]);
    assert.equal(JSON.stringify(doc), frozen);
    assert.equal(applyDocOps(doc, [{ op: "set_title", title: "x" }]), doc);
  });
  test("refusals", () => {
    throws(() => applyDocOps(doc, [{ op: "delete_block", blockId: "z" }]), "not_found");
    throws(() => applyDocOps(doc, [{ op: "insert_block", afterId: "z", block: p("x", "") }]), "not_found");
    throws(() => applyDocOps(doc, [{ op: "insert_block", afterId: null, block: p("a", "") }]), "duplicate");
    throws(() => applyDocOps(doc, [{ op: "replace_block", blockId: "b", block: p("a", "") }]), "duplicate");
    throws(() => applyDocOps(doc, [{ op: "delete_slide", slideId: "a" }]), "wrong_kind");
    throws(() => applyDocOps(doc, [{ op: "set_cells", sheetId: "a", cells: [] }]), "wrong_kind");
    throws(() => applyDocOps(emptyContent("source"), [{ op: "delete_block", blockId: "a" }]), "wrong_kind");
    throws(() => applyDocOps(emptyContent("sheet"), [{ op: "delete_sheet", sheetId: "sheet_1" }]), "last");
  });
  test("email and slides", () => {
    const mail = applyDocOps(emptyContent("email"), [{ op: "set_email", subject: "Hi" }, { op: "insert_block", afterId: null, block: p("a", "A") }]);
    assert.deepEqual([mail.email.subject, mail.email.blocks.length, mail.email.to.length], ["Hi", 1, 0]);
    const slide = (id) => ({ id, layout: "content", title: id, bullets: [], notes: "", author: "user" });
    const deck = applyDocOps(emptyContent("slides"), [{ op: "insert_slide", afterId: null, slide: slide("a") }, { op: "insert_slide", afterId: "a", slide: slide("b") }, { op: "move_slide", slideId: "b", afterId: null }]);
    assert.deepEqual(deck.slides.map((s) => s.id), ["b", "a"]);
  });

  const chart = { id: "k", type: "bar", title: "K", labelsRange: "A1:A3", valuesRanges: ["B1:B3"] };
  const book = { kind: "sheet", sheets: recalculate([{ ...sheet([["Jan", 1], ["Feb", 2], ["Mar", 3], ["Total", "=SUM(B1:B3)"]]), charts: [chart] }, sheet([["=S!B4"], ["=SUM(S!B1:B3)"]], "T")]) };
  const formulas = (d) => d.sheets.flatMap((s) => s.rows.flat().filter((x) => x.formula).map((x) => `${x.formula} ${x.error ?? x.value}`));
  test("cells are calculated again", () => {
    const next = applyDocOps(book, [{ op: "set_cells", sheetId: "S", cells: [{ row: 0, col: 1, cell: { value: 10 } }, { row: 6, col: 3, cell: { value: 99, formula: "=SOMME(B1:B2)" } }, { row: 1, col: 0, cell: null }] }]);
    assert.deepEqual(formulas(next), ["=SUM(B1:B3) 15", "=SUM(B1:B2) 12", "=S!B4 15", "=SUM(S!B1:B3) 15"]);
    assert.equal(next.sheets[0].rows[1][0].value, null);
    assert.equal(next.sheets[0].rows[2], book.sheets[0].rows[2]);
    throws(() => applyDocOps(book, [{ op: "set_cells", sheetId: "S", cells: [{ row: 1e6, col: 0, cell: { value: 1 } }] }]), "too_large");
  });
  test("rows and columns move formulas and charts, in every sheet", () => {
    const shape = (op, at, count) => applyDocOps(book, [{ op, sheetId: "S", at, count }]);
    let next = shape("insert_rows", 1, 2);
    assert.deepEqual(formulas(next), ["=SUM(B1:B5) 6", "=S!B6 6", "=SUM(S!B1:B5) 6"]);
    assert.deepEqual(next.sheets[0].charts[0].valuesRanges, ["B1:B5"]);
    next = shape("delete_rows", 0, 1);
    assert.deepEqual(formulas(next), ["=SUM(B1:B2) 5", "=S!B3 5", "=SUM(S!B1:B2) 5"]);
    assert.equal(next.sheets[0].charts[0].labelsRange, "A1:A2");
    assert.deepEqual(formulas(shape("delete_rows", 2, 2)), ["=#REF! #REF!", "=SUM(S!B1:B2) 3"]);
    next = shape("insert_cols", 0, 1);
    assert.deepEqual(formulas(next), ["=SUM(C1:C3) 6", "=S!C4 6", "=SUM(S!C1:C3) 6"]);
    assert.equal(next.sheets[0].charts[0].labelsRange, "B1:B3");
    assert.deepEqual(shape("delete_cols", 1, 1).sheets[0].charts, []);
    next = shape("delete_cols", 0, 1);
    assert.deepEqual([next.sheets[0].charts[0].labelsRange, next.sheets[0].charts[0].valuesRanges[0]], ["", "A1:A3"]);
  });
  test("sheets", () => {
    const renamed = applyDocOps(book, [{ op: "rename_sheet", sheetId: "S", name: "L'an 1" }]);
    assert.deepEqual(formulas(renamed).slice(1), ["='L''an 1'!B4 6", "=SUM('L''an 1'!B1:B3) 6"]);
    throws(() => applyDocOps(book, [{ op: "rename_sheet", sheetId: "S", name: "t" }]), "duplicate");
    assert.deepEqual(formulas(applyDocOps(book, [{ op: "delete_sheet", sheetId: "S" }])), ["=S!B4 #REF!", "=SUM(S!B1:B3) #REF!"]);
    const added = applyDocOps(book, [{ op: "add_sheet", sheet: sheet([["=S!B1+1"]], "N"), at: 0 }]);
    assert.equal(added.sheets[0].rows[0][0].value, 2);
  });
  test("the name of a sheet with a space can be written without its marks", () => {
    const names = ["Sheet 1", "Sheet 1 bis", "Été", "L'an 1", "Total"];
    const book = { kind: "sheet", sheets: names.map((name, i) => sheet([[i + 1, 10]], name)) };
    const typed = (formula) => applyDocOps(book, [{ op: "set_cells", sheetId: "Total", cells: [{ row: 5, col: 0, cell: { value: null, formula } }] }]).sheets[4].rows[5][0];
    for (const [formula, kept, value] of [
      ["=Sheet 1!A1", "='Sheet 1'!A1", 1],
      ["=sheet 1!A1+Sheet 1 bis!A1", "='Sheet 1'!A1+'Sheet 1 bis'!A1", 3],
      ["=SOMME(Sheet 1!A1:B1;Été!A1)", "=SUM('Sheet 1'!A1:B1,Été!A1)", 14],
      ["=L'an 1!A1", "='L''an 1'!A1", 4],
      // What is right stays as it is, and words between quotation marks are words.
      ["='Sheet 1'!A1", "='Sheet 1'!A1", 1],
      ['="Sheet 1!"&A1', '="Sheet 1!"&A1', "Sheet 1!5"],
    ]) {
      const cell = typed(formula);
      assert.deepEqual([cell.formula, cell.value], [kept, value], formula);
    }
    assert.equal(typed("=Sheet 9!A1").formula, "=Sheet 9!A1", "no such sheet");
    const added = applyDocOps(book, [{ op: "add_sheet", sheet: { ...sheet([["=New one!B1", 7]], "New one"), id: "n" } }]);
    assert.equal(added.sheets[5].rows[0][0].value, 7);
  });

  test("which proposals go stale", () => {
    const cells = (row) => ({ op: "set_cells", sheetId: "S", cells: [{ row, col: 1, cell: { value: 5 } }] });
    const change = { op: "replace_block", blockId: "a", block: p("a", "2") };
    const drop = { op: "delete_block", blockId: "a" };
    assert.equal(opTarget({ op: "set_cells", sheetId: "S", cells: [{ row: 1, col: 1, cell: null }, { row: 0, col: 2, cell: null }] }), "S!B1:C2");
    assert.equal(opTarget({ op: "insert_block", afterId: "a", block: p("n", "") }), "n");
    assert.equal(opsConflict(cells(0), cells(0)), true);
    assert.equal(opsConflict(cells(0), cells(1)), false);
    assert.equal(opsConflict({ op: "insert_rows", sheetId: "S", at: 0, count: 1 }, cells(1)), true);
    assert.equal(opsConflict(change, change), true);
    assert.equal(opsConflict({ op: "move_block", blockId: "a", afterId: null }, change), false);
    assert.equal(opsConflict(drop, { op: "insert_block", afterId: "a", block: p("n", "") }), true);
    assert.equal(opsConflict(drop, { op: "move_block", blockId: "a", afterId: null }), true);
  });
  test("proposals in words", () => {
    const set = (row, cell) => ({ op: "set_cells", sheetId: "S", cells: [{ row, col: 1, cell }] });
    assert.deepEqual(describeOp(book, set(0, c(5))), { before: "B1: 1", after: "B1: 5" });
    // A colour alone is a change that can be read, on a figure and on an empty cell.
    assert.deepEqual(describeOp(book, set(0, { value: 1, fill: "red" })), { before: "B1: 1", after: "B1: 1, red" });
    assert.deepEqual(describeOp(book, set(0, { value: 1, fill: "yellow" }), "fr"), { before: "B1 : 1", after: "B1 : 1, jaune" });
    assert.deepEqual(describeOp(book, set(8, { value: null, fill: "green" }), "fr"), { before: "B9 :", after: "B9 : vert" });
    assert.deepEqual(describeOp(book, set(3, c("=MAX(B1:B3)"))), { before: "B4: 6 (=SUM(B1:B3))", after: "B4: 3 (=MAX(B1:B3))" });
    assert.deepEqual(describeOp(book, { op: "delete_rows", sheetId: "S", at: 0, count: 2 }), { before: "1:2\nJan\t1\nFeb\t2", after: "" });
    assert.deepEqual(describeOp(doc, { op: "move_block", blockId: "a", afterId: "b" }), { before: "A", after: "B\nA" });
    assert.deepEqual(describeOp(doc, { op: "replace_block", blockId: "a", block: p("a", "2") }), { before: "A", after: "2" });
    assert.deepEqual(describeOp(emptyContent("email"), { op: "set_email", to: ["a@b.ca"], subject: "S" }), { before: "\n", after: "a@b.ca\nS" });
    throws(() => describeOp(doc, { op: "delete_block", blockId: "z" }), "not_found");
  });
});

describe("diffWords", () => {
  const joined = (parts, kind) => parts.filter((x) => x.kind === "same" || x.kind === kind).map((x) => x.text).join("");
  const holds = (a, b) => {
    const parts = diffWords(a, b);
    assert.equal(joined(parts, "removed"), a);
    assert.equal(joined(parts, "added"), b);
    parts.forEach((x, i) => assert.ok(x.text && x.kind !== parts[i - 1]?.kind));
    return parts;
  };
  test("words", () => {
    assert.deepEqual(holds("The cat sat.", "The dog sat."), [{ kind: "same", text: "The " }, { kind: "removed", text: "cat" }, { kind: "added", text: "dog" }, { kind: "same", text: " sat." }]);
    assert.deepEqual(holds("a one two b", "a trois quatre b").map((x) => x.text), ["a ", "one two", "trois quatre", " b"]);
    assert.deepEqual(holds("", "new"), [{ kind: "added", text: "new" }]);
    assert.deepEqual(holds("", ""), []);
  });
  test("random texts always add up", () => {
    let seed = 7;
    const rnd = (n) => (seed = (seed * 16807) % 2147483647) % n;
    const words = (n, v) => Array.from({ length: n }, () => `w${rnd(v)}${rnd(5) ? "" : ","}`).join(rnd(2) ? " " : "\n");
    for (let i = 0; i < 400; i += 1) holds(words(rnd(30), 6), words(rnd(30), 6));
    for (let i = 0; i < 4; i += 1) holds(words(1_500, 900), words(1_500, 900));
  });
  test("5000 words quickly", async () => {
    const a = Array.from({ length: 5_000 }, (_, i) => `mot${i % 700}`);
    const near = a.map((w, i) => (i % 40 ? w : "autre"));
    const far = a.map((_, i) => `x${(i * 7) % 900}`);
    for (const b of [near, far, [...a].reverse()]) await takesLess(SLOW, () => holds(a.join(" "), b.join(" ")));
  });
});

describe("markdown", () => {
  const strip = (blocks) => blocks.map(({ id, author, ...rest }) => rest);
  test("reads", () => {
    const md = "```markdown\n# **Titre**\nBonjour **Marie** et *merci*,\nLigne deux\n\n- un\n  - deux\n    - trois\n- quatre\n\n1. a\n2) b\n\n> cité\n> encore\n\n| A | B |\n|---|:-:|\n| 1 | x \\| y |\n| 2 |\n\n---\n#### Fin\n```";
    const item = (ordered, indent, words) => ({ type: "list_item", ordered, indent, runs: [{ text: words }] });
    assert.deepEqual(strip(markdownToBlocks(md, "cocoon")), [
      { type: "heading", level: 1, runs: [{ text: "Titre" }] },
      { type: "paragraph", runs: [{ text: "Bonjour " }, { text: "Marie", bold: true }, { text: " et " }, { text: "merci", italic: true }, { text: "," }] },
      { type: "paragraph", runs: [{ text: "Ligne deux" }] },
      item(false, 0, "un"), item(false, 1, "deux"), item(false, 2, "trois"), item(false, 0, "quatre"), item(true, 0, "a"), item(true, 0, "b"),
      { type: "quote", runs: [{ text: "cité encore" }] },
      { type: "table", headers: ["A", "B"], rows: [["1", "x | y"], ["2", ""]] },
      { type: "heading", level: 3, runs: [{ text: "Fin" }] },
    ]);
  });
  test("tolerates", () => {
    const one = (md) => markdownToBlocks(md, "cocoon")[0];
    const words = (md) => one(md).runs.map((r) => `${r.bold ? "B" : ""}${r.italic ? "I" : ""}:${r.text}`).join("/");
    assert.equal(words("**never closed"), ":**never closed");
    assert.equal(words("2 * 3 * 4"), ":2 * 3 * 4");
    assert.equal(words("mon_fichier_final.docx"), ":mon_fichier_final.docx");
    assert.equal(words("***both*** and **a *b* c**"), "BI:both/: and /B:a /BI:b/B: c");
    assert.equal(words("*a **b** c*"), "I:a /BI:b/I: c");
    assert.equal(words("voir [ici](https://a.ca/x) et `code`"), ":voir ici (https://a.ca/x) et code");
    assert.equal(one("• point").type, "list_item");
    assert.equal(one("| a | b |\n| 1 | 2 |").type, "table");
    for (const plain of ["#1 priority", "M. Roy", "Total | 5"]) assert.equal(one(plain).type, "paragraph", plain);
    assert.equal(markdownToBlocks(`${"long ".repeat(14)}\nsuite`, "cocoon").length, 1);
    assert.deepEqual(markdownToBlocks("", "cocoon"), []);
  });
  test("junk does not hang", async () => {
    for (const junk of ["*", "_a ", "**a ", "[", "<u>", "`", "* a*b ", "*a **b ", "|", "- ", "> "]) await takesLess(SLOW, () => markdownToBlocks(junk.repeat(20_000), "cocoon"), JSON.stringify(junk));
  });
  test("writes what it reads", () => {
    const blocks = [
      { id: "1", type: "heading", level: 2, runs: [{ text: "Bilan" }], author: "user" },
      { id: "2", type: "paragraph", runs: [{ text: "- pas une liste, 2*3 et a_b, " }, { text: "gras ", bold: true }, { text: "[x](y) <u>" }], author: "user" },
      { id: "3", type: "paragraph", runs: [{ text: "souligné", underline: true }, { text: " et " }, { text: "tout", bold: true, italic: true }], author: "user" },
      { id: "4", type: "list_item", ordered: true, indent: 0, runs: [{ text: "un" }], author: "user" },
      { id: "5", type: "list_item", ordered: false, indent: 1, runs: [{ text: "deux" }], author: "user" },
      { id: "6", type: "list_item", ordered: true, indent: 0, runs: [{ text: "trois" }], author: "user" },
      { id: "7", type: "table", headers: ["a|b", "c"], rows: [["1", "deux\nlignes"]], author: "user" },
      { id: "8", type: "paragraph", runs: [{ text: "2026. Une année" }], author: "user" },
    ];
    const md = blocksToMarkdown(blocks);
    assert.match(md, /1\. un\n {4}- deux\n2\. trois/);
    const back = markdownToBlocks(md, "user");
    assert.deepEqual(back.map(core.blockText), blocks.map(core.blockText));
    assert.deepEqual(back.map((b) => b.type), blocks.map((b) => b.type));
    assert.deepEqual(back[2].runs, blocks[2].runs);
    assert.equal(blocksToMarkdown(back), md);
  });
  test("whole documents", () => {
    const s = { kind: "sheet", sheets: recalculate([sheet([["Mois", "Ventes"], ["Jan", 5], ["Total", "=SUM(B2:B2)"]], "Budget")]) };
    assert.equal(contentToMarkdown(s), "## Budget\n\n| Mois | Ventes |\n| --- | --- |\n| Jan | 5 |\n| Total | 5 |");
    assert.match(contentToMarkdown(s, { coordinates: true }), /\|  \| A \| B \|\n.*\n.*\n.*\n\| 3 \| Total \| 5 \(=SUM\(B2:B2\)\) \|/);
    assert.equal(contentToMarkdown({ kind: "email", email: { to: ["a@b.ca"], cc: [], subject: "Bonjour", blocks: [p("a", "Allo")] } }, { locale: "fr" }), "**À :** a@b.ca\n\n**Objet :** Bonjour\n\nAllo");
    for (const kind of ["text", "sheet", "slides", "email", "source"]) assert.equal(typeof contentToMarkdown(emptyContent(kind)), "string");
  });
});

describe("untrusted JSON", () => {
  test("keeps known fields only", () => {
    const [op] = parseDocOps([{ op: "replace_block", blockId: "a", evil: 1, block: { ...p("a", "x\u0000y"), onclick: "z" } }]);
    assert.deepEqual(op, { op: "replace_block", blockId: "a", block: p("a", "xy") });
    const cell = { value: 1, formula: "=A1", format: "currency", bold: true, fill: "red", author: "user" };
    assert.deepEqual(parseDocOps([{ op: "set_cells", sheetId: "s", cells: [{ row: 0, col: 0, cell }, { row: 0, col: 1, cell: null }] }])[0].cells[0].cell, cell);
    assert.equal(parseDocOps([{ op: "add_sheet", sheet: sheet([[1]]) }, { op: "set_email", to: ["a"] }, { op: "delete_rows", sheetId: "s", at: 0, count: 1 }]).length, 3);
    for (const kind of ["text", "sheet", "slides", "email", "source"]) assert.deepEqual(parseContent(emptyContent(kind)), emptyContent(kind));
  });
  test("refuses", () => {
    const cells = (item) => [{ op: "set_cells", sheetId: "s", cells: [item] }];
    const bad = [null, {}, [null], [{ op: "nope" }], [{ op: "__proto__" }], [{ op: "delete_block" }], [{ op: "delete_block", blockId: "../x" }], [{ op: "insert_block", block: p("a", "") }],
      cells({ row: -1, col: 0, cell: null }), cells({ row: 0, col: 0, cell: { value: NaN } }), cells({ row: 0, col: 0, cell: { value: 1, formula: "A1" } }), cells({ row: 0, col: 0, cell: { value: 1, fill: "#ff0000" } }),
      [{ op: "rename_sheet", sheetId: "s", name: "a/b" }], [{ op: "insert_rows", sheetId: "s", at: 0, count: 0 }]];
    for (const input of bad) throws(() => parseDocOps(input), "invalid");
    throws(() => parseBlocks([p("a", ""), p("a", "")]), "duplicate");
    throws(() => parseBlocks([{ ...p("a", ""), type: "script" }]), "invalid");
    throws(() => parseBlocks([p("a", "x".repeat(300_000))]), "too_large");
    throws(() => parseBlocks(Array(20_001).fill(p("a", ""))), "too_large");
  });
});
