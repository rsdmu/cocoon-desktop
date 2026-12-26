import type { Block, CanvasDoc, DocOp } from "@cocoon/shared";
import { describe, expect, it } from "vitest";
import { coalesce, fitOf, forced, wordsOf } from "./ops.js";
import { rebase } from "./rebase.js";

const doc = (...rows: string[][]): CanvasDoc => {
  const table: Block = { id: "t", type: "table", headers: rows[0]!, rows: rows.slice(1), author: "source" };
  return { id: "d", title: "Form", revision: 1, content: { kind: "text", blocks: [table] } } as unknown as CanvasDoc;
};
const answer = (row: number, text: string, beside?: string): DocOp => ({ op: "set_table_cells", blockId: "t", cells: [{ row, col: 1, text }], ...(beside ? { beside } : {}) });

describe("cells of a table written on an older document", () => {
  const base = doc(["Name", ""], ["Phone", ""]);
  const op = answer(1, "514", "Phone");

  it("fits when another cell was written, is done when the words are there, and clashes on the same cell", () => {
    expect(fitOf(op, base, doc(["Name", "Marie"], ["Phone", ""]))).toBe("fits");
    expect(fitOf(op, base, doc(["Name", ""], ["Phone", "514"]))).toBe("done");
    expect(fitOf(op, base, doc(["Name", ""], ["Phone", "438"]))).toBe("clash");
  });

  it("never lands beside another label", () => {
    const moved = doc(["Phone", ""], ["Name", ""]);
    expect(fitOf(op, base, moved)).toBe("clash");
    // Given back at the end, never beside another label.
    expect(forced(op, moved)).toMatchObject({ op: "insert_block", afterId: "t", block: { runs: [{ text: "514" }] } });
    expect(forced(op, base)).toBe(op);
    expect(fitOf(answer(1, "514"), base, doc(["Name", ""], ["Address", ""], ["Phone", ""]))).toBe("clash");
  });

  it("tells the phone of the mother from the one of the father", () => {
    const was = doc(["Father", ""], ["Phone", ""], ["Mother", ""], ["Phone", ""]);
    const now = doc(["Mother", ""], ["Phone", ""], ["Father", ""], ["Phone", ""]);
    const mine = answer(1, "514", "Phone");
    expect(fitOf(mine, was, now)).toBe("clash");
    expect(forced(mine, now, was)).toMatchObject({ op: "insert_block" });
  });

  it("joins the letters of one cell, and those of a table just made or changed", () => {
    const made: DocOp = { op: "replace_block", blockId: "t", block: { id: "t", type: "table", headers: ["Name", ""], rows: [["Phone", ""], ["", ""]], author: "user" } };
    expect([answer(1, "5"), answer(1, "51"), answer(0, "M")].reduce(coalesce, [] as DocOp[])).toEqual([answer(1, "51"), answer(0, "M")]);
    expect([made, answer(1, "5")].reduce(coalesce, [] as DocOp[])).toMatchObject([{ op: "replace_block", block: { rows: [["Phone", "5"], ["", ""]] } }]);
  });

  it("keeps an answer accepted elsewhere when a table with a new line is given back", () => {
    const longer: DocOp = { op: "replace_block", blockId: "t", block: { id: "t", type: "table", headers: ["Name", ""], rows: [["Phone", ""], ["", ""]], author: "user" } };
    expect(forced(longer, base, base)).toBe(longer);
    expect(forced(longer, doc(["Name", "Marie"], ["Phone", ""]), base)).toMatchObject({ op: "insert_block", afterId: "t" });
  });

  it("is put again onto the document of now, or told as lost with its words", () => {
    const headed = doc(["", "Answer"], ["Name", ""], ["Phone", ""]);
    const phone = answer(2, "514", "Phone");
    const { kept, lost } = rebase(headed, [answer(1, "Marie", "Name"), phone], doc(["", "Answer"], ["Name", "Luc"], ["Phone", ""]));
    expect(kept).toEqual([phone]);
    expect(lost.map(wordsOf)).toEqual(["Marie"]);
  });
});

describe("fields of a form written on an older document", () => {
  const form = (...values: string[]): CanvasDoc => {
    const fields = values.map((value, i) => ({ id: `f${i}`, page: 1, box: [0, 0, 0.1, 0.1], label: `Field ${i}`, type: "text", value }));
    return { id: "d", title: "Form", revision: 1, content: { kind: "source", mime: "application/pdf", pages: [], fields } } as unknown as CanvasDoc;
  };
  const typed = (i: number, value: string): DocOp => ({ op: "set_fields", fields: [{ id: `f${i}`, value }] });

  it("fits when another field was written, is done when the words are there, and clashes on the same field", () => {
    expect(fitOf(typed(1, "514"), form("", ""), form("Marie", ""))).toBe("fits");
    expect(fitOf(typed(1, "514"), form("", ""), form("", "514"))).toBe("done");
    expect(fitOf(typed(1, "514"), form("", ""), form("", "438"))).toBe("clash");
    expect(fitOf(typed(2, "514"), form("", ""), form("", ""))).toBe("clash");
  });

  it("joins the letters of one field, and never those of two", () => {
    expect([typed(1, "5"), typed(1, "51"), typed(0, "M"), typed(1, "514")].reduce(coalesce, [] as DocOp[])).toEqual([typed(1, "51"), typed(0, "M"), typed(1, "514")]);
  });

  it("gives the words back in their field, and nowhere when the field is gone", () => {
    expect(wordsOf(typed(1, "514"))).toBe("514");
    expect(forced(typed(1, "514"), form("", "438"))).toEqual(typed(1, "514"));
    expect(forced(typed(2, "514"), form("", ""))).toBeNull();
  });
});
