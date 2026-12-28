import { describe, expect, it } from "vitest";
import type { CanvasDoc, Citation, DocContent } from "@cocoon/shared";
import { columnName, formatOf, isForm, originalFormat, placeOf, placeOfCitation, wordsOfChange } from "./work.js";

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
    expect(placeOfCitation({ ...cited("paragraphs 1–2"), excerpt: "Dear Ana,\nThe rent is due." }, text)).toEqual({ blockId: "a" });
    expect(placeOfCitation(cited("paragraphes 2–3"), text)).toEqual({ blockId: "a" });
  });

  it("writes over an original only in its own format", () => {
    const text: DocContent = { kind: "text", blocks: [] };
    expect(originalFormat(doc(text, "/a/Letter.DOCX"))).toBe("docx");
    expect(originalFormat(doc(text, "/a/notes.txt"))).toBe("txt");
    expect(originalFormat(doc(text, "/a/old.doc"))).toBeNull();
    expect(originalFormat(doc(text))).toBeNull();
  });
});

describe("A PDF form", () => {
  const field = (id: string, more: object = {}) => ({ id, page: 1, box: [0, 0, 0.1, 0.1] as [number, number, number, number], label: "Phone", type: "text" as const, value: "", ...more });
  const pdf = (...fields: ReturnType<typeof field>[]): DocContent => ({ kind: "source", mime: "application/pdf", pages: [], ...(fields.length ? { fields } : {}) });

  it("is written in and saved only when one of its fields is open", () => {
    expect([pdf(), pdf(field("a", { locked: true })), pdf(field("a", { type: "signature" }))].map(isForm)).toEqual([false, false, false]);
    expect(formatOf(pdf())).toBeNull();
    expect(formatOf(pdf(field("a")))).toBe("pdf");
    expect(originalFormat(doc(pdf(field("a")), "/a/Form.pdf"))).toBe("pdf");
    expect(originalFormat(doc(pdf(), "/a/Report.pdf"))).toBeNull();
  });

  it("tells an answer by what the form asks", () => {
    const op = { op: "set_fields" as const, fields: [{ id: "a", value: "514" }] };
    const change = (beside: string, more = {}) => ({ id: "c", op: { ...op, ...more }, before: `${beside} |`, after: `${beside} | 514`, status: "pending" as const });
    expect(placeOf(op)).toEqual({ field: "a" });
    expect(wordsOfChange(change("Phone"), pdf(field("a")))).toEqual({ label: "Phone", before: "", after: "514" });
    expect(wordsOfChange(change("Mother, Phone", { beside: "Mother, Phone" }), pdf(field("a")))).toEqual({ label: "Mother, Phone", before: "", after: "514" });
  });
});
