import type { Block, CanvasDoc, DocOp } from "@cocoon/shared";
import { describe, expect, it } from "vitest";
import { fitOf, forced, wordsOf } from "./ops.js";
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
    expect(forced(op, moved)).toBeNull();
    expect(forced(op, base)).toBe(op);
    expect(fitOf(answer(1, "514"), base, doc(["Name", ""], ["Address", ""], ["Phone", ""]))).toBe("clash");
  });

  it("is put again onto the document of now, or told as lost with its words", () => {
    const headed = doc(["", "Answer"], ["Name", ""], ["Phone", ""]);
    const phone = answer(2, "514", "Phone");
    const { kept, lost } = rebase(headed, [answer(1, "Marie", "Name"), phone], doc(["", "Answer"], ["Name", "Luc"], ["Phone", ""]));
    expect(kept).toEqual([phone]);
    expect(lost.map(wordsOf)).toEqual(["Marie"]);
  });
});
