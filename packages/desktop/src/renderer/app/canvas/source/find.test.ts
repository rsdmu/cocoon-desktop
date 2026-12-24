import { describe, expect, it } from "vitest";
import { findExcerpt, findIn, fold, pageOf, step } from "./find.js";
import { column, mostSeen, near, pageAt, sharpness } from "./layout.js";
import { piecesOf } from "./marks.js";

const cut = (text: string, query: string) => findIn(1, fold(text), query).map((hit) => text.slice(hit.start, hit.end));

describe("search in the words of a page", () => {
  it("does not mind accents, capitals, ligatures, quotes and line breaks", () => {
    expect(cut("L’ÉQUIPE a payé", "l'equipe")).toEqual(["L’ÉQUIPE"]);
    expect(cut("an of\ufb01ce, an OFFICE", "office")).toEqual(["of\ufb01ce", "OFFICE"]);
    expect(cut("reduced\n  winter demand", "reduced winter")).toEqual(["reduced\n  winter"]);
    expect(cut("re\u00adduced", "reduced")).toEqual(["re\u00adduced"]);
  });

  it("finds nothing for nothing", () => {
    expect(cut("abc", "  ")).toEqual([]);
    expect(cut("abc", "abd")).toEqual([]);
  });

  it("finds an excerpt that another reader cut differently", () => {
    const text = "The north wing heat\npump reduced winter electricity demand by 38 percent.";
    const at = (excerpt: string) => {
      const hit = findExcerpt(1, text, excerpt);
      return hit && text.slice(hit.start, hit.end);
    };
    expect(at("heatpump reduced  winter")).toBe("heat\npump reduced winter");
    expect(at("… reduced winter electricity demand … something else")).toBe("reduced winter electricity demand");
    expect(at("The north wing heat pump reduced winter costs a lot")).toBe("The north wing heat\npump reduced");
    expect(at("not in this page at all")).toBeNull();
  });

  it("reads the page of a location and goes round", () => {
    expect(pageOf("page 3, line 12")).toBe(3);
    expect(pageOf("p. 14")).toBe(14);
    expect(pageOf("paragraph 5")).toBeNull();
    expect([step(3, 2, 1), step(3, 0, -1), step(0, 0, 1)]).toEqual([0, 2, -1]);
  });
});

describe("the column of pages", () => {
  const col = column(Array.from({ length: 300 }, () => ({ width: 100, height: 200 })), 1, 10, 0, 0);

  it("draws only the pages near the window", () => {
    expect(col.height).toBe(300 * 210 - 10);
    expect(pageAt(col.tops, 209)).toBe(0);
    expect(pageAt(col.tops, 210)).toBe(1);
    const [from, to] = near(col, 21000, 400);
    expect([from, to]).toEqual([98, 103]);
    expect(mostSeen(col, 21000, 400)).toBe(100);
    expect(near(column([], 1, 0, 0, 0), 0, 10)).toEqual([0, -1]);
  });

  it("bounds the dots of a canvas", () => {
    expect(sharpness(600, 800, 2)).toBe(2);
    const sharp = sharpness(9000, 12000, 2);
    expect(9000 * 12000 * sharp * sharp).toBeLessThanOrEqual(12_000_001);
  });

  it("says which pieces of the text layer hold the words", () => {
    expect(piecesOf({ text: "abcdefghi", starts: [0, 3, 6] }, 2, 7)).toEqual([
      { piece: 0, from: 2, to: 3 }, { piece: 1, from: 0, to: 3 }, { piece: 2, from: 0, to: 1 },
    ]);
  });
});
