import { describe, expect, it } from "vitest";
import { applyDocOps, runsText, type Block, type ChangeSet, type TextRun } from "@cocoon/shared";
import { blocksToHtml, htmlToBlocks, textToBlocks } from "./clipboard.js";
import { drawRuns, readRuns } from "./dom.js";
import { languageOf } from "./language.js";
import { caret, indent, insertBlocks, isText, mergeBack, removeRange, selectedText, setMark, shortcut, splitBlock } from "./model.js";
import { cellsOf, diffRuns, layOut, rewritten } from "./proposals.js";
import { diffBlocks, keepObjects, mapOffset, rebase } from "./sync.js";
import { addCol, pasteCells, removeRow, type Table } from "./table.js";

const p = (id: string, text: string | TextRun[], author: Block["author"] = "source"): Block => ({ id, type: "paragraph", runs: typeof text === "string" ? (text ? [{ text }] : []) : text, author });
const li = (id: string, text: string, level = 0): Block => ({ id, type: "list_item", ordered: false, indent: level, runs: text ? [{ text }] : [], author: "source" });
const table: Table = { id: "t", type: "table", headers: ["A", "B"], rows: [["1", "2"]], author: "source" };
const show = (blocks: Block[]) => blocks.map((b) => (isText(b) ? `${b.type}:${runsText(b.runs)}` : b.type));

describe("the acts on the text", () => {
  it("splits, and an empty item leaves its list", () => {
    const { blocks, sel } = splitBlock([p("a", "one two")], caret("a", 3));
    expect(show(blocks)).toEqual(["paragraph:one", "paragraph: two"]);
    expect(sel!.focus).toEqual({ blockId: blocks[1].id, offset: 0 });
    expect(show(splitBlock([li("a", "")], caret("a", 0)).blocks)).toEqual(["paragraph:"]);
  });
  it("splits at the start without a new id for the words", () => {
    const { blocks } = splitBlock([p("a", "one")], caret("a", 0));
    expect(blocks[1].id).toBe("a");
  });
  it("joins with the block above and keeps the marks", () => {
    const { blocks, sel } = mergeBack([p("a", [{ text: "x", bold: true }]), p("b", "y")], "b");
    expect(blocks).toEqual([{ ...p("a", [{ text: "x", bold: true }, { text: "y" }]), author: "user" }]);
    expect(sel!.focus.offset).toBe(1);
  });
  it("never joins words with a table", () => {
    const blocks = [table, p("b", "y")];
    expect(mergeBack(blocks, "b").blocks).toBe(blocks);
  });
  it("takes out a selection over several blocks", () => {
    const blocks = [p("a", "one"), table, p("b", "two")];
    const { blocks: left } = removeRange(blocks, { anchor: { blockId: "b", offset: 1 }, focus: { blockId: "a", offset: 1 } });
    expect(show(left)).toEqual(["paragraph:owo"]);
  });
  it("puts a mark on what is selected only", () => {
    const { blocks } = setMark([p("a", "abc")], { anchor: { blockId: "a", offset: 1 }, focus: { blockId: "a", offset: 2 } }, "bold", true);
    expect(blocks[0]).toMatchObject({ runs: [{ text: "a" }, { text: "b", bold: true }, { text: "c" }], author: "user" });
  });
  it("reads the Markdown signs", () => {
    expect(shortcut([p("a", "##")], caret("a", 2))!.blocks[0]).toMatchObject({ type: "heading", level: 2, runs: [] });
    expect(shortcut([p("a", "1.")], caret("a", 2))!.blocks[0]).toMatchObject({ type: "list_item", ordered: true });
    expect(shortcut([p("a", "x#")], caret("a", 2))).toBeNull();
  });
  it("moves an item one level under the one above, and no further", () => {
    const once = indent([li("a", "x"), li("b", "y")], caret("b", 0), 1)!;
    expect(once.blocks[1]).toMatchObject({ indent: 1 });
    expect(indent(once.blocks, caret("b", 0), 1)).toBeNull();
    expect(indent([p("a", "x")], caret("a", 0), 1)).toBeNull();
  });
  it("puts several blocks in the middle of a line", () => {
    const { blocks } = insertBlocks([p("a", "one two")], caret("a", 3), [p("x", "X"), p("y", "Y")]);
    expect(show(blocks)).toEqual(["paragraph:one", "paragraph:X", "paragraph:Y", "paragraph: two"]);
  });
  it("reads a selection", () => {
    expect(selectedText([p("a", "one"), p("b", "two")], { anchor: { blockId: "a", offset: 1 }, focus: { blockId: "b", offset: 2 } })).toBe("ne\ntw");
  });
});

describe("the way in and out", () => {
  it("says the least, and the ops give the same text", () => {
    const base = [p("a", "1"), p("b", "2"), p("c", "3"), p("d", "4")];
    const next = [p("d", "4"), p("a", "1!"), p("n", "new"), p("c", "3")];
    const ops = diffBlocks(base, next);
    expect(applyDocOps({ kind: "text", blocks: base }, ops)).toEqual({ kind: "text", blocks: next });
    expect(diffBlocks(base, base)).toEqual([]);
  });
  it("keeps what is typed here on top of another revision", () => {
    const base = [p("a", "1"), p("b", "2")];
    const local = [p("a", "1 typed"), p("b", "2")];
    expect(show(rebase(base, local, [p("z", "0"), p("a", "remote"), p("b", "2 remote")]))).toEqual(["paragraph:0", "paragraph:1 typed", "paragraph:2 remote"]);
    expect(show(rebase(base, local, [p("b", "2")]))).toEqual(["paragraph:1 typed", "paragraph:2"]);
  });
  it("sends the letters of a cell on that cell alone", () => {
    const wrote = { ...table, rows: [["1", "2!"]], author: "user" } as Table;
    expect(diffBlocks([table], [wrote])).toEqual([{ op: "set_table_cells", blockId: "t", cells: [{ row: 1, col: 1, text: "2!" }], beside: "1" }]);
    expect(diffBlocks([table], [addCol(table, 1)])).toMatchObject([{ op: "replace_block" }]);
  });
  it("does not put letters beside another label when lines changed places", () => {
    const of = (...rows: string[][]): Table => ({ ...table, headers: ["", ""], rows });
    const [base, now] = [of(["Father", ""], ["Phone", ""], ["Mother", ""], ["Phone", ""]), of(["Mother", ""], ["Phone", ""], ["Father", ""], ["Phone", ""])];
    const mine = of(["Father", ""], ["Phone", "514"], ["Mother", ""], ["Phone", ""]);
    expect(rebase([base], [mine], [now])).toEqual([mine]);
  });
  it("keeps the same objects for the same words", () => {
    const prev = [p("a", "1"), p("b", "2")];
    expect(keepObjects(prev, structuredClone(prev))).toBe(prev);
    expect(keepObjects(prev, [p("a", "1"), p("b", "3")])[0]).toBe(prev[0]);
  });
  it("moves the caret with the words around it", () => {
    expect(mapOffset("hello", "oh hello", 3)).toBe(6);
    expect(mapOffset("hello world", "hello", 11)).toBe(5);
    expect(mapOffset("hello", "hello world", 2)).toBe(2);
  });
});

describe("the clipboard", () => {
  it("reads a page as words and styles, and nothing else", () => {
    const blocks = htmlToBlocks('<h4>T</h4><p onclick="x()">a <b>b</b><img src=x onerror=y> <script>bad()</script></p><ol><li>x<ul><li>y</li></ul></li></ol><blockquote>q</blockquote>');
    expect(show(blocks)).toEqual(["heading:T", "paragraph:a b", "list_item:x", "list_item:y", "quote:q"]);
    expect(blocks[3]).toMatchObject({ ordered: false, indent: 1 });
  });
  it("reads the lists of Word", () => {
    const blocks = htmlToBlocks("<p class=MsoListParagraph style='mso-list:l0 level2 lfo1'><span style='mso-list:Ignore'>1.<span>  </span></span>Item</p>");
    expect(blocks[0]).toMatchObject({ type: "list_item", ordered: true, indent: 1, runs: [{ text: "Item" }] });
  });
  it("is not made bold by the wrapper of Google Docs", () => {
    expect(htmlToBlocks('<b style="font-weight:normal"><p><span style="font-weight:700">B</span> n</p></b>')[0]).toMatchObject({ runs: [{ text: "B", bold: true }, { text: " n" }] });
  });
  it("gives back what it wrote", () => {
    const blocks = [p("a", [{ text: "x <b>", bold: true, italic: true }, { text: " & y" }]), li("b", "1"), li("c", "2", 1), li("d", "3"), table];
    const strip = (list: Block[]) => list.map(({ id: _id, author: _author, ...rest }) => rest);
    expect(strip(htmlToBlocks(blocksToHtml(blocks)))).toEqual(strip(blocks));
  });
  it("reads plain text line by line", () => {
    expect(show(textToBlocks("one\r\n\r\n- two\n1. three"))).toEqual(["paragraph:one", "list_item:two", "list_item:three"]);
  });
});

describe("the page", () => {
  it("draws words as text and reads them back", () => {
    const el = document.createElement("p");
    const runs: TextRun[] = [{ text: "<i>" }, { text: "b", bold: true, underline: true }];
    el.replaceChildren(...drawRuns(runs));
    expect(el.innerHTML).toBe("&lt;i&gt;<u><strong>b</strong></u>");
    expect(readRuns(el)).toEqual(runs);
    el.replaceChildren(...drawRuns([]));
    expect(readRuns(el)).toEqual([]);
  });
});

describe("the proposals", () => {
  it("tells a few words changed from a text written again", () => {
    const of = (a: string, b: string) => rewritten(diffRuns([{ text: a }], [{ text: b }]));
    const long = "The library will be closed for a period of approximately three weeks in March.";
    expect(of(long, "The library will be closed for a period of approximately two weeks in March.")).toBe(false);
    expect(of(long, "The library will be closed.")).toBe(false);
    expect(of(long, "From March 3 to 21, our doors stay shut while the roof is repaired.")).toBe(true);
  });
  it("cuts French words after the apostrophe, with either sign", () => {
    const of = (a: string, b: string) => diffRuns([{ text: a }], [{ text: b }]).map((piece) => `${piece.kind}:${piece.text}`);
    expect(of("Remercier l’équipe, puis", "Remercier d’abord les bénévoles, puis")).toEqual(["same:Remercier ", "del:l’équipe", "ins:d’abord les bénévoles", "same:, puis"]);
    expect(of("qu'il vienne", "qu'elle vienne")).toEqual(["same:qu'", "del:il", "ins:elle", "same: vienne"]);
    expect(of("I don’t know", "I do not know")).toEqual(["same:I ", "del:don’t", "ins:do not", "same: know"]);
    // A quotation keeps its closing sign apart.
    expect(of("the ‘old’ one", "the ‘new’ one")).toEqual(["same:the ‘", "del:old", "ins:new", "same:’ one"]);
  });

  it("takes an amount as one word", () => {
    const of = (a: string, b: string) => diffRuns([{ text: a }], [{ text: b }]).filter((one) => one.kind !== "same").map((one) => one.text);
    expect(of("a rent of $1,240 a month", "a rent of $1,300 a month")).toEqual(["1,240", "1,300"]);
    expect(of("un loyer de 1\u00a0240,50\u00a0$", "un loyer de 1\u00a0300,50\u00a0$")).toEqual(["1\u00a0240,50", "1\u00a0300,50"]);
    expect(of("à 17 h 45.", "à 18 h.")).toEqual(["17 h 45", "18 h"]);
    expect(of("at 9:30 am", "at 10:00 am")).toEqual(["9:30", "10:00"]);
    expect(of("2025.12.26", "2026.12.26")).toEqual(["2025", "2026"]);
    expect(of("4.5 %", "4.7 %")).toEqual(["4.5", "4.7"]);
    expect(of("on June 3, 2025.", "on June 2, 2026.")).toEqual(["3", "2", "2025", "2026"]);
  });

  it("shows words that go and words that come", () => {
    const pieces = diffRuns([{ text: "the big old house" }], [{ text: "the small house" }]);
    expect(pieces.filter((x) => x.kind !== "ins").map((x) => x.text).join("")).toBe("the big old house");
    expect(pieces.filter((x) => x.kind !== "del").map((x) => x.text).join("")).toBe("the small house");
    expect(pieces.map((x) => x.kind)).toEqual(["same", "del", "ins", "same"]);
  });
  it("gives both texts back whatever changes", () => {
    const texts = ["", "a b c d", "b  d a", "x, y; z a b", "a c", "Du 17 mars au 9 mai", "le 17 mai"];
    for (const a of texts) for (const b of texts) {
      const pieces = diffRuns([{ text: a }], [{ text: b }]);
      expect(pieces.filter((x) => x.kind !== "ins").map((x) => x.text).join("")).toBe(a);
      expect(pieces.filter((x) => x.kind !== "del").map((x) => x.text).join("")).toBe(b);
    }
  });
  it("lays each answer in its cell, or the whole table when that is the one chosen", () => {
    const answer = (id: string, row: number, text: string) => ({ id, status: "pending", op: { op: "set_table_cells", blockId: table.id, cells: [{ row, col: 1, text }] } });
    const whole = { id: "w", status: "pending", op: { op: "replace_block", blockId: table.id, block: table } };
    const of = (chosen: string | null, ...changes: unknown[]) => {
      const [item] = layOut([table], [{ id: "s", changes } as unknown as ChangeSet], chosen);
      return item.kind === "block" ? [item.proposal?.change.id, ...cellsOf(item.cells, chosen)] : [];
    };
    const [head, first, again] = [answer("1", 0, "x"), answer("2", 1, "y"), answer("3", 1, "z")];
    expect(of(null, head, first, again)).toEqual([undefined, ["-1:1", { id: "1", text: "x" }], ["0:1", { id: "2", text: "y" }]]);
    expect(of("3", head, first, again)).toEqual([undefined, ["-1:1", { id: "1", text: "x" }], ["0:1", { id: "3", text: "z" }]]);
    expect(of(null, first, whole)).toEqual(["w"]);
    expect(of("2", first, whole)).toEqual([undefined, ["0:1", { id: "2", text: "y" }]]);
    expect(of(null, { ...first, status: "stale" })).toEqual([undefined]);
  });
  it("keeps an answer accepted in one cell while another is written", () => {
    const at = (one: string, two: string) => ({ ...table, headers: ["A", one], rows: [["1", two]] });
    expect(rebase([at("", "")], [at("", "mine")], [at("theirs", "")])).toMatchObject([{ headers: ["A", "theirs"], rows: [["1", "mine"]] }]);
    expect(rebase([at("", "")], [at("", "mine")], [at("", "theirs")])).toMatchObject([{ rows: [["1", "mine"]] }]);
    expect(rebase([at("", "")], [at("", "mine")], [addCol(at("theirs", ""), 1)])).toMatchObject([{ headers: ["A", ""], rows: [["1", "mine"]] }]);
  });
  it("stands them where they would apply", () => {
    const set = { id: "s", changes: [
      { id: "1", status: "pending", op: { op: "insert_block", afterId: "a", block: p("n", "new") } },
      { id: "2", status: "pending", op: { op: "insert_block", afterId: "n", block: p("m", "more") } },
      { id: "3", status: "stale", op: { op: "replace_block", blockId: "b", block: p("b", "x") } },
      { id: "4", status: "accepted", op: { op: "delete_block", blockId: "a" } },
    ] } as unknown as ChangeSet;
    const items = layOut([p("a", "1"), p("b", "2")], [set]);
    expect(items.map((i) => [i.block.id, i.kind, i.proposal?.change.id])).toEqual([["a", "block", undefined], ["n", "new", "1"], ["m", "new", "2"], ["b", "block", undefined]]);
    expect(items[3]).toMatchObject({ stale: { change: { id: "3" } } });
  });
});

describe("tables and language", () => {
  it("makes the room that pasted cells need", () => {
    const next = pasteCells(table, 0, 1, "x\ty\nz\tw\n");
    expect(next.headers).toEqual(["A", "B", ""]);
    expect(next.rows).toEqual([["1", "x", "y"], ["", "z", "w"]]);
    expect(addCol(table, 1).rows).toEqual([["1", "", "2"]]);
    expect(removeRow(table, 0).rows).toEqual([]);
  });
  it("hears French and English", () => {
    expect(languageOf([p("a", "Le conseil est dans la salle avec les membres")], "en")).toBe("fr-CA");
    expect(languageOf([p("a", "The council is in the room with the members")], "fr")).toBe("en-CA");
    expect(languageOf([], "fr")).toBe("fr-CA");
  });
});
