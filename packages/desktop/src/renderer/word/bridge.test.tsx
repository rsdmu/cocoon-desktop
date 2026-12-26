import { describe, expect, it } from "vitest";
import type { Block } from "@cocoon/shared";
import { pieceEdits } from "./editText.js";
import { p, t, type FakeParagraph, type FakeTable } from "./testing/fakeWord.js";
import { bridgeOf, change, para } from "./testing/tools.js";

describe("pieceEdits", () => {
  const cut = (text: string) => text.match(/[^ ]* |[^ ]+$/g) ?? [];
  const redo = (pieces: string[], after: string) => {
    const out = [...pieces];
    for (const { from, to, words } of pieceEdits(pieces, after).reverse()) out.splice(from, to - from, words);
    return out.join("");
  };

  it("always gives the new text, whatever changed", () => {
    const vocabulary = ["a", "the ", "door,", " ", "l’eau", "door. ", "x", "(noon)", "\u00a0", "13 h"];
    let seed = 7;
    const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const text = () => Array.from({ length: 1 + next(12) }, () => vocabulary[next(vocabulary.length)]).join("");
    for (let i = 0; i < 2000; i += 1) {
      const [a, b] = [text(), text()];
      expect(redo(cut(a), b)).toBe(b);
    }
  });
  it("leaves the pieces around the change alone", () => {
    expect(pieceEdits(cut("we will meet at noon today"), "we will eat at noon today")).toEqual([{ from: 2, to: 3, words: "eat " }]);
  });
});

describe("the bridge", () => {
  it("reads styles, lists, tables and leaves out empty lines", async () => {
    const { bridge } = bridgeOf([p("Title", "Title"), p(""), p("One", "ListNumber", { list: { level: 1, listString: "1." } }), t([["A", "B"], ["1", "2"]]), p("End")]);
    const { blocks, title, cut } = await bridge.read("Document");
    expect([title, cut]).toEqual(["Lease letter", false]);
    expect(blocks).toMatchObject([
      { type: "heading", level: 1 }, { type: "list_item", ordered: true, indent: 1 },
      { type: "table", headers: ["A", "B"], rows: [["1", "2"]] }, { type: "paragraph", runs: [{ text: "End" }] },
    ]);
  });
  it("stops at 2000 paragraphs and says so", async () => {
    const { bridge } = bridgeOf(Array.from({ length: 2005 }, (_, i) => p(`Line ${i}`)));
    const { blocks, cut } = await bridge.read("Document");
    expect([blocks.length, cut]).toEqual([2000, true]);
  });

  it.each(["1.3", "1.4", "1.6"] as const)("edits only the words that change, with WordApi %s", async (api) => {
    const { fake, bridge } = bridgeOf([p("Please use the big side door today.", "Normal", { bold: "today." }), p("Other")], { api });
    const { blocks } = await bridge.read("");
    const edit = change({ op: "replace_block", blockId: blocks[0].id, block: para("x", "Please use the front door today.") }, "Please use the big side door today.");
    expect(await bridge.apply(edit, [edit])).toBe("done");
    expect(fake.texts()).toEqual(["Please use the front door today.", "Other"]);
    const { chars } = fake.doc.items[0] as FakeParagraph;
    expect(chars.filter((one) => one.bold).map((one) => one.c).join("")).toBe("today.");
    expect(chars.some((one) => one.mark === "del")).toBe(api !== "1.3");
    expect(fake.doc.tracking).toBe("Off");
    fake.undo();
    expect(fake.texts()[0]).toBe("Please use the big side door today.");
  });

  it("refuses when the paragraph changed since, and writes nothing", async () => {
    const { fake, bridge } = bridgeOf([p("First words")]);
    const { blocks } = await bridge.read("");
    fake.type((fake.doc.items[0] as FakeParagraph).id, "My own words");
    const late = change({ op: "replace_block", blockId: blocks[0].id, block: para("x", "New") }, "First words");
    expect(await bridge.apply(late, [late])).toBe("changed");
    expect(fake.texts()).toEqual(["My own words"]);
    expect(await bridge.goTo(late)).toBe(false);
  });

  it("edits a paragraph that already holds tracked changes", async () => {
    const { fake, bridge } = bridgeOf([p("one two three")]);
    const { id } = (await bridge.read("")).blocks[0];
    for (const [before, after] of [["one two three", "one 2 three"], ["one 2 three", "one 2 four"]]) {
      const step = change({ op: "replace_block", blockId: id, block: para("x", after) }, before);
      expect(await bridge.apply(step, [step])).toBe("done");
    }
    expect(fake.texts()).toEqual(["one 2 four"]);
  });

  it("inserts in order, also after a block just inserted or refused", async () => {
    const { fake, bridge } = bridgeOf([p("Top", "Heading1"), p("Last")]);
    const top = (await bridge.read("")).blocks[0].id;
    const one = change({ op: "insert_block", afterId: top, block: para("n1", "One") });
    const refused = change({ op: "insert_block", afterId: "n1", block: para("n2", "Two") });
    const three = change({ op: "insert_block", afterId: "n2", block: para("n3", "Three") });
    const all = [one, refused, three];
    expect(await bridge.apply(one, all)).toBe("done");
    expect(await bridge.apply(three, all)).toBe("done");
    expect(fake.texts()).toEqual(["Top", "One", "Three", "Last"]);
    expect((fake.doc.items[1] as FakeParagraph).style).toBe("Normal");
  });

  it("finds a block by the id Cocoon kept for it", async () => {
    const { fake, bridge } = bridgeOf([p("Same"), p("Same")]);
    const { blocks } = await bridge.read("");
    bridge.learn(blocks, [para("k1", "Same"), para("k2", "Same")]);
    const gone = change({ op: "delete_block", blockId: "k2" }, "Same");
    expect(await bridge.apply(gone, [gone])).toBe("done");
    expect(fake.doc.items.map((item) => Boolean(item.gone))).toEqual([false, true]);
  });

  it("changes only the cells that differ, moves, deletes, and leaves a mixed move to the person", async () => {
    const { fake, bridge } = bridgeOf([p("A"), p("B"), t([["H", "I"], ["1", "2"]]), p("mixed bold", "Normal", { bold: "bold" })], { api: "1.3" });
    const { blocks } = await bridge.read("");
    const table: Block = { id: "x", type: "table", headers: ["H", "I"], rows: [["1", "3"], ["4", "5"]], author: "cocoon" };
    const steps = [
      change({ op: "replace_block", blockId: blocks[2].id, block: table }, "H | I\n1 | 2"),
      change({ op: "move_block", blockId: blocks[0].id, afterId: blocks[1].id }, "A", "B\nA"),
      change({ op: "delete_block", blockId: blocks[1].id }, "B"),
    ];
    for (const step of steps) expect(await bridge.apply(step, steps)).toBe("done");
    expect(fake.texts()).toEqual(["A", "H | I\n1 | 3\n4 | 5", "mixed bold"]);
    const mixed = change({ op: "move_block", blockId: blocks[3].id, afterId: null }, "H | I\nmixed bold");
    expect(await bridge.apply(mixed, [mixed])).toBe("unsupported");
  });

  it("writes an answer in its cell only, beside its own label", async () => {
    const { fake, bridge } = bridgeOf([t([["Name", ""], ["Phone", ""], ["Address", ""]]), p("End")]);
    const { blocks } = await bridge.read("");
    const answer = (row: number, beside: string, text: string) =>
      change({ op: "set_table_cells", blockId: blocks[0].id, cells: [{ row, col: 1, text }], beside }, `${beside} |`, `${beside} | ${text}`);
    const [name, phone, wrong] = [answer(0, "Name", "Ana"), answer(1, "Phone", "514"), answer(2, "Phone", "514")];
    expect(await bridge.apply(phone, [name, phone])).toBe("done");
    expect(await bridge.apply(name, [name, phone])).toBe("done");
    expect(fake.texts()[0]).toBe("Name | Ana\nPhone | 514\nAddress | ");
    // The cell holds other words by now, or stands beside another label.
    expect(await bridge.apply(phone, [phone])).toBe("changed");
    expect(await bridge.apply(wrong, [wrong])).toBe("changed");
    expect(await bridge.goTo(answer(2, "Address", "12 Elm"))).toBe(true);
  });

  it("never writes an answer beside the same label of another part", async () => {
    const { fake, bridge } = bridgeOf([t([["Father", ""], ["Phone", ""], ["Mother", ""], ["Phone", ""]])]);
    const { blocks } = await bridge.read("");
    const answer = (row: number, text: string) =>
      change({ op: "set_table_cells", blockId: blocks[0].id, cells: [{ row, col: 1, text }], beside: "Phone" }, "Phone |", `Phone | ${text}`);
    const [father, mother] = [answer(1, "514"), answer(3, "438")];
    expect(await bridge.apply(father, [father, mother])).toBe("done");
    const { values } = fake.doc.items[0] as FakeTable;
    values.splice(0, 4, ["Mother", ""], ["Phone", ""], ["Father", ""], ["Phone", ""]);
    expect(await bridge.apply(mother, [father, mother])).toBe("changed");
    expect(values.map((row) => row[1])).toEqual(["", "", "", ""]);
    values.splice(0, 4, ["Father", ""], ["Phone", "514"], ["Mother", ""], ["Phone", ""]);
    expect(await bridge.apply(mother, [father, mother])).toBe("done");
    expect(values[3][1]).toBe("438");
  });

  it("inserts at the cursor with styles and gives the person's tracking back", async () => {
    const { fake, bridge } = bridgeOf([p("A"), p("B")], { tracking: "TrackAll" });
    fake.choose({ chars: [], items: [fake.doc.items[0]] });
    expect(await bridge.insert([para("1", "New"), { id: "2", type: "heading", level: 2, runs: [{ text: "Head" }], author: "cocoon" }])).toBe(2);
    expect(fake.texts()).toEqual(["A", "New", "Head", "B"]);
    expect((fake.doc.items[2] as FakeParagraph).style).toBe("Heading2");
    expect(fake.doc.tracking).toBe("TrackAll");
  });
});
