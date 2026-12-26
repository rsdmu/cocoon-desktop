import { describe, expect, it } from "vitest";
import type { CanvasDoc, Citation, DocContent } from "@cocoon/shared";
import { columnName, originalFormat, placeOf, placeOfCitation } from "./work.js";

const doc = (content: DocContent, sourcePath: string | null = null) => ({ content, sourcePath }) as CanvasDoc;
const cited = (location: string) => ({ location }) as Citation;

describe("Places in the work", () => {
  it("names columns past Z", () => {
    expect([0, 25, 26, 701, 702].map(columnName)).toEqual(["A", "Z", "AA", "ZZ", "AAA"]);
  });

  it("covers every cell of a proposal", () => {
    const cell = { value: 1 };
    expect(placeOf({ op: "set_cells", sheetId: "s", cells: [{ row: 4, col: 2, cell }, { row: 1, col: 1, cell }] })).toEqual({ range: { sheetId: "s", a1: "B2:C5" } });
    expect(placeOf({ op: "set_cells", sheetId: "s", cells: [{ row: 0, col: 0, cell }] })).toEqual({ range: { sheetId: "s", a1: "A1" } });
  });

  it("shows what is added where it would stand, not what is before it", () => {
    expect(placeOf({ op: "insert_block", afterId: "a", block: { id: "b", type: "paragraph", runs: [], author: "cocoon" } })).toEqual({ blockId: "b" });
  });

  it("reads where a source is quoted", () => {
    const sheet = (id: string, name: string) => ({ id, name, rows: [], charts: [] });
    const book = doc({ kind: "sheet", sheets: [sheet("s1", "Sheet1"), sheet("s2", "Mes totaux")] });
    expect(placeOfCitation(cited("'Mes totaux'!$B$4"), book)).toEqual({ range: { sheetId: "s2", a1: "B4" } });
    expect(placeOfCitation(cited("Sheet1!B4:C6"), book)).toEqual({ range: { sheetId: "s1", a1: "B4:C6" } });
    expect(placeOfCitation(cited("page 12, line 3"), doc({ kind: "source", mime: "application/pdf", pages: [] }))).toEqual({ page: 12 });
    const text = doc({ kind: "text", blocks: [{ id: "a", type: "paragraph", runs: [], author: "source" }, { id: "b", type: "paragraph", runs: [], author: "source" }] });
    expect(placeOfCitation(cited("paragraph 2"), text)).toEqual({ blockId: "b" });
    expect(placeOfCitation(cited("paragraph 9"), text)).toEqual({});
  });

  it("finds quoted words where they are now, when a line was added above", () => {
    const line = (id: string, words: string) => ({ id, type: "paragraph" as const, runs: [{ text: words }], author: "source" as const });
    const text = doc({ kind: "text", blocks: [line("n", "New line."), line("a", "Dear Ana,"), line("b", "The rent is due.")] });
    const twice = doc({ kind: "text", blocks: [line("x", "Agreed."), line("n", "One."), line("m", "Two."), line("y", "Agreed.")] });
    expect(placeOfCitation({ ...cited("paragraph 3"), excerpt: "Agreed." }, twice)).toEqual({ blockId: "y" });
    expect(placeOfCitation({ ...cited("paragraph 2"), excerpt: "The rent is due." }, text)).toEqual({ blockId: "b" });
    expect(placeOfCitation({ ...cited("paragraph 2"), excerpt: "Gone since." }, text)).toEqual({ blockId: "a" });
  });

  it("writes over an original only in its own format", () => {
    const text: DocContent = { kind: "text", blocks: [] };
    expect(originalFormat(doc(text, "/a/Letter.DOCX"))).toBe("docx");
    expect(originalFormat(doc(text, "/a/notes.txt"))).toBe("txt");
    expect(originalFormat(doc(text, "/a/old.doc"))).toBeNull();
    expect(originalFormat(doc(text))).toBeNull();
  });
});
