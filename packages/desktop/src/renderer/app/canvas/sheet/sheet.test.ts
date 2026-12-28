import { SUPPORTED_FUNCTIONS, recalculate, type Cell, type ChangeSet, type Sheet } from "@cocoon/shared";
import { describe, expect, it } from "vitest";
import { chartData, chartFrom } from "./chartData.js";
import { niceTicks, slices } from "./chartMath.js";
import { readTsv, toTsv } from "./clipboard.js";
import { canPoint, finished, functionToken, pointAt, references, takeFunction } from "./draft.js";
import { clear, clipOf, editText, entered, fill, pasteClip, pasteText, restyle, sumRange, sumsBelow, typed } from "./edits.js";
import { functionName, functionsFor } from "./functions.js";
import { pendingOf, proposedCells } from "./pending.js";
import { jump, rangeName, readRange, sums } from "./range.js";
import { chartLayout } from "./chartLayout.js";
import { indexAt, offsets, reach, shown } from "./window.js";

const v = (value: Cell["value"], rest: Partial<Cell> = {}): Cell => ({ value, ...rest });
const f = (formula: string): Cell => ({ value: null, formula });
const sheet = (rows: Cell[][]): Sheet => recalculate([{ id: "s", name: "S", rows, charts: [] }])[0];
const budget = sheet([
  [v("Month"), v("Rent"), v("Pay")],
  [v("Jan"), v(10), v(1)],
  [v("Feb"), v(20), v(2)],
  [v("Mar"), v(30), f("=B4/0")],
]);
const box = (a1: string) => readRange(a1)!;

describe("ranges", () => {
  it("reads and writes names", () => {
    expect(rangeName(box("$B$2:a1"))).toBe("A1:B2");
    expect(box("Sheet!AA3")).toEqual({ top: 2, bottom: 2, left: 26, right: 26 });
    expect(readRange("hello world")).toBeNull();
  });
  it("jumps to the edge of what is filled, then to the end", () => {
    expect(jump(budget, { row: 0, col: 0 }, 1, 0, { row: 99, col: 25 })).toEqual({ row: 3, col: 0 });
    expect(jump(budget, { row: 3, col: 0 }, 1, 0, { row: 99, col: 25 })).toEqual({ row: 99, col: 0 });
  });
  it("adds numbers and leaves errors out", () => {
    expect(sums(budget, box("B1:C4"))).toEqual({ count: 8, numbers: 5, sum: 63, average: 12.6 });
  });
});

describe("values on the bars", () => {
  const short = (v: number) => `${Math.round(v / 100) / 10}k`;
  const at = (width: number, values: number[]) => chartLayout("bar", width, 240, values.map(String), [{ name: "a", values }], short, String);
  it("are exact where there is room, and never the same for two that differ", () => {
    expect(at(700, [1200, 1237]).mark(1237)).toBe("1237");
    expect(at(64, [1200, 1237]).mark(1237)).toBe("1237");
    expect(at(50, [1200, 1237]).valued).toBe(false);
    expect(at(60, [120000, 130000]).valued).toBe(false);
    expect(at(90, [1200000, 1300000]).valued).toBe(true);
    expect(at(90, [1200000, 1300000]).mark(1200000)).toBe("1200k");
  });
});

describe("window", () => {
  it("draws a page of a long sheet, whatever its length", () => {
    const edges = offsets(1000, () => 100);
    const part = shown({ top: 280_000, left: 5000, width: 900, height: 600 }, 28, 20_000, edges);
    expect(part.rowTo - part.rowFrom).toBeLessThan(60);
    expect(part.colTo - part.colFrom).toBeLessThan(20);
    expect(part.rowFrom).toBeLessThanOrEqual(10_000);
  });
  it("finds the column under a point and scrolls as little as it takes", () => {
    expect(indexAt([0, 50, 200, 300], 199)).toBe(1);
    expect(indexAt([0, 50, 200, 300], 9999)).toBe(2);
    expect(reach(100, 300, 28, 120, 148)).toBe(100);
    expect(reach(100, 300, 28, 40, 68)).toBe(40);
    expect(reach(0, 300, 28, 400, 428)).toBe(156);
  });
});

describe("clipboard", () => {
  it("goes and comes back with tabs, lines and quotes", () => {
    const rows = [["a\tb", "say \"yes\""], ["two\nlines", ""]];
    expect(readTsv(toTsv(rows))).toEqual(rows);
    expect(readTsv("1\t2\r\n3\t4\r\n")).toEqual([["1", "2"], ["3", "4"]]);
  });
  it("shifts the formulas of a copy, not those of a cut", () => {
    const from = sheet([[v(1), v(2), f("=A1+$B$1")]]);
    const copy = pasteClip(clipOf(from, box("C1"), "3", false), box("C2:C3"));
    expect(copy.cells.map((c) => c.cell?.formula)).toEqual(["=A2+$B$1", "=A3+$B$1"]);
    expect(pasteClip(clipOf(from, box("C1"), "3", true), box("C2:C3")).cells.map((c) => c.cell?.formula)).toEqual(["=A1+$B$1"]);
  });
  it("reads what another program copied", () => {
    const { cells, range } = pasteText(budget, readTsv("a\t$2.50"), box("E1"), "en");
    expect(rangeName(range)).toBe("E1:F1");
    expect(cells[1].cell).toMatchObject({ value: 2.5, format: "currency" });
  });
});

describe("edits", () => {
  it("keeps the look of a cell that is typed over", () => {
    expect(typed(v(1, { format: "currency", bold: true }), "12", "en")).toMatchObject({ value: 12, format: "currency", bold: true });
    expect(typed(undefined, "", "en")).toBeNull();
    expect(typed(v(1, { fill: "red" }), "12", "en")).toMatchObject({ value: 12, fill: "red" });
    expect(typed(v(1, { fill: "red" }), "", "en")).toMatchObject({ value: null, fill: "red" });
  });
  it("gives money to a formula on money", () => {
    const money = sheet([[v(1, { format: "currency" }), v(2)]]);
    expect(entered(money, { row: 1, col: 0 }, "=SUM(A1:B1)", "en")?.format).toBe("currency");
    expect(entered(money, { row: 1, col: 0 }, "=B1*2", "en")?.format).toBeUndefined();
  });
  it("gives back a text that is read as the same value", () => {
    for (const cell of [v(1.5), v("0123"), v("12"), v(0.125, { format: "percent" }), v("2026-01-02", { format: "date" }), v(true)]) {
      for (const locale of ["en", "fr"] as const) expect(typed(cell, editText(cell, locale), locale)?.value).toBe(cell.value);
    }
  });
  it("repeats one cell and goes on with a series", () => {
    expect(fill(budget, box("B2"), box("B2:B4")).map((c) => c.cell?.value)).toEqual([10, 10]);
    expect(fill(budget, box("B2:B4"), box("B2:B6")).map((c) => c.cell?.value)).toEqual([40, 50]);
    const line = sheet([[v(1), v(2), f("=A1*2")]]);
    expect(fill(line, box("C1"), box("C1:C2"))[0].cell?.formula).toBe("=A2*2");
  });
  it("a value keeps the place it was read in until another takes its place", () => {
    const from = { sourcePath: "/a/Roof.pdf", fileName: "Roof.pdf", location: "line 4", excerpt: "$500" };
    const read = sheet([[v(500, { from }), v(1, { from })], [v(600, { from }), v(2, { from })]]);
    const one = read.rows[0][0];
    for (const text of ["500", "", "x"]) expect(typed({ ...one, bold: true }, text, "en")?.from).toBeUndefined();
    expect(pasteText(read, [["7"]], box("A1"), "en").cells[0].cell?.from).toBeUndefined();
    expect(clear(read, box("A1")).map((c) => c.cell)).toEqual([null]);
    // A number that goes on was read nowhere; the same one again was.
    expect(fill(read, box("A1:A2"), box("A1:A3"))[0].cell).toEqual({ value: 700, author: "user" });
    expect(fill(read, box("A1"), box("A1:A2"))[0].cell?.from).toEqual(from);
    expect(restyle(read, box("A1"), { bold: true })[0].cell?.from).toEqual(from);
    for (const cut of [true, false]) expect(pasteClip(clipOf(read, box("A1"), "500", cut), box("D5")).cells[0].cell?.from).toEqual(from);
  });
  it("clears only what is filled", () => expect(clear(budget, box("A1:Z900"))).toHaveLength(12));
  it("proposes the numbers above, then those at the left", () => {
    expect(sumRange(budget, { row: 4, col: 1 })).toBe("B2:B4");
    expect(sumRange(budget, { row: 1, col: 3 })).toBe("B2:C2");
    expect(sumRange(budget, { row: 9, col: 9 })).toBeNull();
    expect(sumsBelow(budget, box("A2:B4"))?.map((c) => c.cell?.formula)).toEqual(["=SUM(B2:B4)"]);
  });
});

describe("a formula being written", () => {
  it("names its cells once, outside of quotes and functions", () => {
    expect(references('=SUM(A1:B2)+a1:b2+"C3"+$D$4+LOG10(2)').map((r) => r.text)).toEqual(["A1:B2", "D4"]);
    expect(references("B2")).toEqual([]);
  });
  it("takes a pressed cell where one can stand, and replaces the last one", () => {
    const draft = { text: "=SUM(", mode: "type" as const };
    expect(canPoint(draft, 5)).toBe(true);
    const one = pointAt(draft, 5, "B2");
    expect(pointAt(one, 7, "C10").text).toBe("=SUM(C10");
    expect(canPoint({ text: "=A1", mode: "type" }, 3)).toBe(false);
    expect(canPoint({ text: "hello", mode: "type" }, 5)).toBe(false);
  });
  it("closes its brackets", () => {
    expect(finished('=IF(A1>1,ROUND(B1,2')).toBe("=IF(A1>1,ROUND(B1,2))");
    expect(finished('="("')).toBe('="("');
    expect(finished("a (note")).toBe("a (note");
  });
  it("helps with every function, under a name the sheet reads", () => {
    for (const name of SUPPORTED_FUNCTIONS) {
      for (const locale of ["en", "fr"] as const) {
        const shown = functionName(name, locale);
        const help = functionsFor(shown, locale).find((one) => one.name === shown);
        expect(help?.line, `${name} ${locale}`).toBeTruthy();
        // Unknown names give #NAME?; anything else means that the sheet knows it.
        expect(sheet([[f(`=${shown}()`)]]).rows[0]![0]!.error, shown).not.toBe("#NAME?");
      }
    }
    expect(sheet([[f("=NOTHING()")]]).rows[0]![0]!.error).toBe("#NAME?");
  });
  it("finds functions in both languages", () => {
    expect(functionToken("=1+so", 5)).toBe("SO");
    expect(functionToken('="so', 4)).toBeNull();
    expect(functionsFor("SOM", "fr").map((x) => x.name)).toEqual(["SOMME", "SOMME.SI", "SOMMEPROD", "SOMME.SI.ENS"]);
    expect(functionsFor("SUM", "en")[0].name).toBe("SUM");
    expect(takeFunction("=1+so", 5, "SO", "SOMME")).toEqual({ text: "=1+SOMME(", caret: 9 });
  });
});

describe("charts", () => {
  it("guesses names and series from one cell of a table", () => {
    const plain = sheet([[v("Month"), v("Rent"), v("Pay")], [v("Jan"), v(1), v(2)], [v("Feb"), v(3), v(4)]]);
    const guess = chartFrom(plain, box("B2"))!;
    expect(guess).toEqual({ labelsRange: "A1:A3", valuesRanges: ["B1:B3", "C1:C3"] });
    expect(chartData(plain, guess, "en")).toEqual({ labels: ["Jan", "Feb"], series: [{ name: "Rent", values: [1, 3] }, { name: "Pay", values: [2, 4] }] });
    expect(chartFrom(plain, box("A1:A3"))).toBeNull();
  });
  it("has round steps with zero, and at most six slices", () => {
    expect(niceTicks(0, 87)).toEqual([0, 50, 100]);
    expect(niceTicks(-3, 5)[0]).toBeLessThanOrEqual(-3);
    const parts = slices([..."abcdefgh"], [1, 1, 1, 1, 1, 1, 1, 1], "Others");
    expect(parts).toHaveLength(6);
    expect(parts[5]).toMatchObject({ label: "Others", value: 3, to: 1 });
  });
});

it("keeps the proposals that wait, by row and column", () => {
  const op = { op: "set_cells" as const, sheetId: "s", cells: [{ row: 2, col: 1, cell: v(5) }] };
  const change = { id: "c", op, before: "20", after: "5", status: "pending" as const };
  const set: ChangeSet = { id: "x", docId: "d", sessionId: "s", messageId: "m", baseRevision: 1, summary: "", createdAt: "", changes: [change, { ...change, id: "d", status: "accepted" }] };
  const found = pendingOf([set]);
  expect(found).toHaveLength(1);
  expect(proposedCells(found, "s").get(2)?.get(1)?.cell?.value).toBe(5);
  expect(proposedCells(found, "other").size).toBe(0);
});
