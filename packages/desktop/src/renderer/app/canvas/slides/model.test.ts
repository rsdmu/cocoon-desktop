import { describe, expect, it } from "vitest";
import type { ChangeSet, DocOp, Slide } from "@cocoon/shared";
import { afterAt, copySlide, drawn, leaving, placesOf, readNumber, slideText, withLayout, type Layout, type Left } from "./model.js";
import { shares, splitSlide } from "./split.js";

const slide = (id: string, more: Partial<Slide> = {}): Slide => ({ id, layout: "content", title: id, bullets: ["a", "b", "c"], notes: "", author: "source", ...more });
const set = (...ops: DocOp[]): ChangeSet => ({
  id: "set", docId: "d", sessionId: "s", messageId: "m", baseRevision: 1, summary: "", createdAt: "",
  changes: ops.map((op, i) => ({ id: `c${i}`, op, before: "", after: "", status: "pending" as const })),
});
const names = { column: "Column", row: "Item", figure: String };

describe("the strip", () => {
  it("puts proposed slides where they would stand, in order", () => {
    const places = placesOf([slide("1"), slide("2")], [set({ op: "insert_slide", afterId: "1", slide: slide("n1") }, { op: "insert_slide", afterId: "n1", slide: slide("n2") }, { op: "insert_slide", afterId: null, slide: slide("n0") }, { op: "delete_slide", slideId: "2" })]);
    expect(places.map((p) => p.id)).toEqual(["n0", "1", "n1", "n2", "2"]);
    expect(places.map((p) => p.number)).toEqual([null, 1, null, null, 2]);
    expect(places[4].proposals).toHaveLength(1);
  });
  it("forgets what is settled, and keeps an insertion whose neighbour is gone", () => {
    const settled = set({ op: "delete_slide", slideId: "1" });
    settled.changes[0].status = "rejected";
    expect(placesOf([slide("1")], [settled])[0].proposals).toHaveLength(0);
    expect(placesOf([slide("1")], [set({ op: "insert_slide", afterId: "gone", slide: slide("n") })]).map((p) => p.id)).toEqual(["1", "n"]);
  });
  it("finds the neighbour for a new place", () => {
    const slides = ["1", "2", "3"].map((id) => slide(id));
    expect(afterAt(slides, "1", 2)).toBe("3");
    expect(afterAt(slides, "3", 0)).toBeNull();
    expect(afterAt(slides, "1", 1)).toBe("2");
  });
});

describe("layouts", () => {
  it("keeps every word from points to columns and back", () => {
    const two = withLayout(slide("1"), "two_columns", names);
    expect([two.bullets, two.bulletsRight]).toEqual([["a", "b"], ["c"]]);
    const back = withLayout(two, "content", names);
    expect(back.bullets).toEqual(["a", "b", "c"]);
    expect(back.bulletsRight).toBeUndefined();
  });
  it("makes a table of the points, and a chart without invented figures", () => {
    expect(withLayout(slide("1"), "table", names).table?.rows).toEqual([["a", ""], ["b", ""], ["c", ""]]);
    expect(withLayout(slide("1"), "chart", names).chart).toMatchObject({ labels: ["a", "b", "c"], series: [{ values: [0, 0, 0] }] });
  });
  it("says the points once, and gives them back", () => {
    for (const layout of ["table", "chart"] as const) {
      const drawn = withLayout(slide("1"), layout, names);
      expect(drawn.bullets).toEqual([]);
      expect(withLayout(drawn, "content", names).bullets).toEqual(["a", "b", "c"]);
      // There and back again: still said once.
      expect(withLayout(withLayout(drawn, "content", names), layout, names).bullets).toEqual([]);
      const blank = withLayout(slide("2", { bullets: [""] }), layout, names);
      expect(withLayout(blank, "content", names).bullets).toEqual([""]);
    }
    // Whatever the way: by a title, or by two columns.
    for (const by of ["title", "two_columns"] as const) {
      const on = withLayout(withLayout(slide("1"), "table", names), by, names);
      expect(on.bullets).toEqual(["a", "b", "c"]);
      expect(withLayout(on, "content", names).bullets).toEqual(["a", "b", "c"]);
      expect(withLayout(on, "table", names).bullets).toEqual([]);
    }
    expect(withLayout(slide("3", { bullets: [""] }), "title", names).bullets).toEqual([]);
    expect(withLayout(withLayout(slide("1"), "table", names), "chart", names).chart?.labels).toEqual(["a", "b", "c"]);
  });
  it("keeps the points of a table with the first half, and reads them", () => {
    const full = slide("1", { layout: "table", bullets: ["Paid late"], table: { headers: ["Who"], rows: [["Ann"], ["Bo"]] } });
    expect(splitSlide(full)!.map((one) => one.bullets)).toEqual([["Paid late"], []]);
    expect(slideText(full)).toBe("1\nWho\nAnn\nBo\nPaid late");
  });
  it("shows a table and a chart that share a slide, and keeps nothing unseen for the file", () => {
    const table = { headers: ["Who", "Paid"], rows: [["Ann", "120"], ["Bo", ""]] };
    const chart = { type: "bar" as const, labels: ["May"], series: [{ name: "Loans", values: [4] }] };
    const both = slide("1", { layout: "chart", bullets: ["Late"], table, chart });
    expect(drawn(both)).toEqual({ table, chart });
    expect(slideText(both)).toBe("1\nWho | Paid\nAnn | 120\nBo | \nLoans: May 4\nLate");
    const alone = withLayout(both, "table", names);
    expect([alone.table, alone.chart, alone.bullets]).toEqual([table, undefined, ["Late"]]);
    const points = withLayout(both, "content", names);
    expect([points.table, points.chart, points.bullets]).toEqual([undefined, undefined, ["Late", "Ann · 120", "Bo", "May · 4"]]);
    const [one, two] = splitSlide(both)!;
    expect([one.chart, one.layout, one.bullets]).toEqual([chart, "chart", ["Late"]]);
    expect([two.chart, two.layout, two.table?.rows]).toEqual([undefined, "table", [["Bo", ""]]]);
  });
  describe("a layout that comes back", () => {
    const table = { headers: ["Who", "Paid"], rows: [["Ann", "120"], ["Bo", ""]] };
    const chart = { type: "bar" as const, labels: ["Apr", "May"], series: [{ name: "Loans", values: [4, 9] }] };
    /** As the window does it: what is left is remembered beside the slide. */
    const through = (from: Slide, ...layouts: Layout[]) => {
      let left: Left | undefined;
      return layouts.reduce((now, layout) => {
        left = leaving(now, names, left);
        return withLayout(now, layout, names, left);
      }, from);
    };
    const held = ({ layout, bullets, table, chart }: Slide) => ({ layout, bullets, table, chart });
    const onlyChart = slide("1", { layout: "chart", bullets: ["Late"], chart });
    const onlyTable = slide("1", { layout: "table", bullets: ["Late"], table });
    const both = slide("1", { layout: "chart", bullets: ["Late"], table, chart });

    it.each([
      ["chart", onlyChart, ["table"]], ["chart", onlyChart, ["content"]], ["chart", onlyChart, ["two_columns", "title", "table"]], ["chart", onlyChart, ["table", "content"]], ["table", onlyTable, ["chart", "content"]],
      ["table", onlyTable, ["content"]], ["table", onlyTable, ["chart"]], ["table", onlyTable, ["title", "chart", "two_columns"]],
      ["chart", both, ["table"]], ["chart", both, ["content"]], ["chart", both, ["table", "content"]],
    ] as Array<[Layout, Slide, Layout[]]>)("%s is as it was (%#)", (layout, from, by) => {
      expect(held(through(from, ...by, layout))).toEqual(held(from));
      // On the way, nothing that is not seen is in the slide.
      const away = through(from, ...by);
      expect([away.table, away.chart]).toEqual([drawn(away).table, drawn(away).chart]);
    });
    it("says a chart with its figures, and each series by its name when there are several", () => {
      expect(through(onlyChart, "content").bullets).toEqual(["Late", "Apr · 4", "May · 9"]);
      const two = { ...chart, series: [...chart.series, { name: "Returns", values: [3, 0] }] };
      expect(through(slide("1", { layout: "chart", bullets: [], chart: two }), "content").bullets).toEqual(["Apr · Loans 4 · Returns 3", "May · Loans 9 · Returns 0"]);
    });
    it("keeps a line that is written twice", () => {
      const twice = { headers: ["Who", "Paid"], rows: [["Ann", "120"], ["Ann", "120"], ["Late", ""]] };
      const from = slide("1", { layout: "table", bullets: ["Late", "Ann"], table: twice });
      expect(through(from, "content").bullets).toEqual(["Late", "Ann", "Ann · 120", "Ann · 120", "Late"]);
      expect(held(through(from, "content", "table"))).toEqual(held(from));
      const points = slide("1", { bullets: ["a", "a", "b"] });
      expect(through(points, "table").table?.rows).toEqual([["a", ""], ["a", ""], ["b", ""]]);
      for (const by of ["table", "chart"] as const) expect(through(points, by, "content").bullets).toEqual(["a", "a", "b"]);
    });
    it("keeps what was written meanwhile", () => {
      const left = leaving(onlyTable, names);
      const points = withLayout(onlyTable, "content", names, left);
      const more = { ...points, bullets: [...points.bullets, "Cy"] };
      expect(withLayout(more, "table", names, left)).toMatchObject({ table, bullets: ["Late", "Cy"] });
      // By a chart that holds only names: the new one is not lost with it.
      expect(through(onlyTable, "chart").bullets).toEqual(["Late"]);
      const bare = { type: "bar" as const, labels: ["Ann", "Cy"], series: [{ name: "Column 1", values: [0, 0] }] };
      const from = slide("1", { layout: "chart", bullets: [], chart: bare });
      expect(withLayout(from, "table", names, leaving(from, names, { table }))).toMatchObject({ table, bullets: ["Cy"] });
    });
  });
  it("cuts into as many slides as every line needs, about as full as one another", () => {
    const lines = (n: number, height = 10) => Array<number>(n).fill(height);
    expect(shares({ lines: lines(20), first: 50, rest: 50 })).toEqual([5, 5, 5, 5]);
    expect(shares({ lines: lines(6), first: 50, rest: 50 })).toEqual([3, 3]);
    // Points above the table take room on the first slide only.
    expect(shares({ lines: lines(8), first: 20, rest: 60 })).toEqual([2, 6]);
    expect(shares({ lines: [10, 90, 10], first: 50, rest: 50 })).toEqual([1, 1, 1]);
    const rows = Array.from({ length: 12 }, (_, i) => [`r${i}`]);
    const parts = splitSlide(slide("1", { layout: "table", bullets: ["Paid late"], notes: "n", table: { headers: ["Who"], rows } }), { lines: lines(12), first: 30, rest: 50 })!;
    expect(parts.flatMap((one) => one.table!.rows)).toEqual(rows);
    expect(parts.map((one) => [one.table!.headers, one.bullets, one.notes])).toEqual([[["Who"], ["Paid late"], "n"], [["Who"], [], ""], [["Who"], [], ""]]);
    expect(new Set(parts.map((one) => one.id)).size).toBe(3);
  });
  it("cuts a full slide in two and copies without sharing", () => {
    const [one, two] = splitSlide(slide("1", { notes: "n" }))!;
    expect([one.bullets, two.bullets, one.notes, two.notes]).toEqual([["a", "b"], ["c"], "n", ""]);
    expect(two.id).not.toBe("1");
    const from = slide("1");
    copySlide(from).bullets.push("x");
    expect(from.bullets).toHaveLength(3);
  });
  it("says in the id of a copy which slide of the file it comes from", () => {
    const source = "s0123456789abcdef_3";
    const copy = copySlide(slide(source));
    expect(copy.id).toMatch(new RegExp(`^${source}_c_[a-z0-9]+$`));
    const again = copySlide(copy).id;
    expect(again).toMatch(new RegExp(`^${source}_c_[a-z0-9]+$`));
    expect(again).not.toBe(copy.id);
    expect(copySlide(slide("s_abc")).id).toMatch(/^s_[a-z0-9]+$/);
    // Cut in two, the pictures stay with the first part.
    expect(splitSlide(slide(source))!.map(({ id }) => id.startsWith(source))).toEqual([true, false]);
  });
});

it("reads the numbers people write", () => {
  expect(["12,5", "1 200", "1\u202f200,5", "-3", "", "x"].map(readNumber)).toEqual([12.5, 1200, 1200.5, -3, 0, null]);
  expect(slideText(slide("T"))).toBe("T\na\nb\nc");
});
