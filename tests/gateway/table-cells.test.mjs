// The cells of a table in a text: each answer of a form is a change of its own.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyDocOps, describeOp, DocOpError, opsConflict, opTarget, parseDocOps } from "../../packages/shared/dist/index.js";
import { device, p, setup } from "./_box.mjs";
import { load } from "./_dist.mjs";

const { joined } = await load("gateway/engine/waiting.js");

const table = (headers, ...rows) => ({ id: "t", type: "table", headers, rows, author: "source" });
const cell = (row, col, text, beside) => ({ op: "set_table_cells", blockId: "t", cells: [{ row, col, text }], ...(beside === undefined ? {} : { beside }) });
const doc = (block, kind = "text") => {
  const blocks = [p("a", "Registration"), block, p("z", "Thank you.")];
  return kind === "email" ? { kind, email: { to: [], cc: [], subject: "Form", blocks } } : { kind, blocks };
};
const person = () => table(["Name", ""], ["Phone", ""], ["Address", ""], ["Email", ""]);
const person1 = () => [["Name", ""], ["Phone", ""], ["Email", ""]];
const grid = (d) => { const t = (d.content?.email ?? d.content?.blocks ? (d.content.email ?? d.content).blocks : d.blocks).find((b) => b.id === "t"); return [t.headers, ...t.rows]; };
const refused = (why) => (e) => e instanceof DocOpError && e.reason === why;

describe("the cells of a table in a text", () => {
  it("writes the cells named, headers too, and leaves the rest as it was", () => {
    const before = doc(person());
    const frozen = JSON.stringify(before);
    const after = applyDocOps(before, [{ op: "set_table_cells", blockId: "t", cells: [{ row: 0, col: 1, text: "Marie Roy" }, { row: 2, col: 1, text: "12 Elm St" }] }]);
    assert.deepEqual(grid(after), [["Name", "Marie Roy"], ["Phone", ""], ["Address", "12 Elm St"], ["Email", ""]]);
    assert.equal(after.blocks[1].author, "source", "nobody is named by the op");
    assert.equal(after.blocks[0], before.blocks[0]);
    assert.equal(JSON.stringify(before), frozen);
    assert.equal(opTarget(cell(1, 1, "x")), "t");
  });

  it("refuses a cell that is not there, another kind of paragraph, and a label that is elsewhere", () => {
    for (const op of [cell(4, 1, "x"), cell(1, 2, "x"), { ...cell(1, 1, "x"), blockId: "a" }, { ...cell(1, 1, "x"), blockId: "none" }, cell(1, 1, "x", "Address"), cell(1, 0, "x", "Phone"), { ...cell(1, 1, "x"), cells: [] }]) {
      assert.throws(() => applyDocOps(doc(person()), [op]), refused("not_found"), JSON.stringify(op));
    }
    assert.throws(() => applyDocOps({ kind: "slides", slides: [] }, [cell(0, 0, "x")]), refused("wrong_kind"));
    // A label above in the column, one with other spaces, and one that is blank.
    const list = doc(table(["Item", "Amount\n(CAD)"], ["", ""], ["", ""]));
    assert.equal(grid(applyDocOps(list, [cell(2, 1, "40", "Amount (CAD)")]))[2][1], "40");
    assert.equal(grid(applyDocOps(list, [cell(2, 1, "40", " ")]))[2][1], "40");
  });

  it("says the label and the answer, or the whole row without a label", () => {
    const wide = doc(table(["First name", "", "Last name", ""], ["Item", "Amount", "", ""], ["Taxi", "", "", ""]));
    assert.deepEqual(describeOp(doc(person()), cell(1, 1, "514 555-0199", "Phone")), { before: "Phone |", after: "Phone | 514 555-0199" });
    assert.deepEqual(describeOp(wide, cell(0, 3, "Roy", "Last name")), { before: "Last name |", after: "Last name | Roy" });
    assert.deepEqual(describeOp(wide, cell(2, 1, "18.40", "Amount")), { before: "Amount |", after: "Amount | 18.40" });
    assert.deepEqual(describeOp(wide, cell(2, 1, "18.40")), { before: "Taxi |  |  |", after: "Taxi | 18.40 |  |" });
  });

  it("is read from outside with its limits, and never says who wrote it", () => {
    const [op] = parseDocOps([{ ...cell(1, 1, "x\u0000y", "Phone"), author: "cocoon", evil: 1 }]);
    assert.deepEqual(op, cell(1, 1, "xy", "Phone"));
    assert.deepEqual(parseDocOps([cell(1, 1, "")]), [cell(1, 1, "")]);
    for (const bad of [cell(-1, 0, "x"), cell(0.5, 0, "x"), cell(0, 1e9, "x"), cell(0, 0, 5), cell(0, 0, "x", 5), { ...cell(0, 0, "x"), cells: "all" }, { ...cell(0, 0, "x"), blockId: 3 }]) {
      assert.throws(() => parseDocOps([bad]), refused("invalid"), JSON.stringify(bad));
    }
  });

  it("conflicts with the same cell and with the whole table, not with its neighbours", () => {
    const one = cell(1, 1, "a", "Phone");
    const whole = { op: "replace_block", blockId: "t", block: person() };
    assert.equal(opsConflict(cell(1, 1, "b"), one), true);
    assert.equal(opsConflict(cell(2, 1, "b"), one), false);
    assert.equal(opsConflict({ ...cell(1, 1, "b"), blockId: "u" }, one), false);
    assert.equal(opsConflict(whole, one), true);
    assert.equal(opsConflict({ op: "delete_block", blockId: "t" }, one), true);
    assert.equal(opsConflict({ op: "move_block", blockId: "t", afterId: null }, one), false);
    assert.equal(opsConflict(one, { op: "move_block", blockId: "t", afterId: null }), false);
  });
});

/** A document with its answers proposed, one change each. */
function asked(content, ...ops) {
  const box = setup();
  const work = box.start(content);
  const set = box.docs.propose({ docId: work.id, sessionId: box.session.id, messageId: "m", summary: "s", ops: ops.map((op) => ({ op })) });
  const now = () => box.docs.get(work.id);
  return {
    box, set, now,
    grid: () => grid(now()),
    statuses: () => box.docs.changeSets(work.id).find((s) => s.id === set.id).changes.map((c) => c.status).join(),
    settle: (choice) => box.docs.settle(work.id, set.id, choice, device.id),
    write: (...own) => box.docs.apply(work.id, now().revision, own, { deviceId: "dev", author: "user", step: true }),
    rewrite: (...rows) => box.docs.apply(work.id, now().revision, [{ op: "replace_block", blockId: "t", block: table(...rows) }], { deviceId: "dev", author: "user", step: true }),
    undo: () => box.docs.undo(work.id, { deviceId: "dev", author: "user" }),
  };
}
const answers = [cell(0, 1, "Marie Roy", "Name"), cell(1, 1, "514 555-0199", "Phone"), cell(2, 1, "12 Elm St", "Address"), cell(3, 1, "marie@example.org", "Email")];

describe("answers in a table, each accepted or refused alone", () => {
  for (const kind of ["text", "email"]) {
    it(`leaves the others waiting (${kind})`, () => {
      const form = asked(doc(person(), kind), ...answers);
      const [name, phone, address] = form.set.changes;
      assert.deepEqual(form.set.changes.map((c) => c.after.split(" | ")[1]), answers.map((a) => a.cells[0].text));
      form.settle({ accept: [phone.id] });
      form.settle({ reject: [name.id] });
      assert.equal(form.statuses(), "rejected,accepted,pending,pending");
      assert.deepEqual(form.grid(), [["Name", ""], ["Phone", "514 555-0199"], ["Address", ""], ["Email", ""]]);
      form.write(cell(3, 1, "typed by hand"));
      assert.equal(form.statuses(), "rejected,accepted,pending,stale", "only the cell a person wrote in");
      assert.throws(() => form.settle({ accept: [form.set.changes[3].id] }));
      form.settle({ accept: [address.id] });
      form.undo();
      assert.deepEqual(form.grid(), [["Name", ""], ["Phone", "514 555-0199"], ["Address", ""], ["Email", "typed by hand"]], "undo takes one answer back");
      assert.equal(form.statuses(), "rejected,accepted,pending,stale");
    });
  }

  it("takes sixty answers on one table, in any order, and one yes for all that is left", () => {
    const rows = Array.from({ length: 60 }, (_, i) => [`Question ${i}`, ""]);
    const form = asked(doc(table(["Question", "Answer"], ...rows)), ...rows.map(([label], i) => cell(i + 1, 1, `answer ${i}`, label)));
    const ids = form.set.changes.map((c) => c.id);
    assert.equal(ids.length, 60);
    for (const i of [59, 0, 31]) form.settle({ accept: [ids[i]] });
    form.settle({ reject: [ids[7]] });
    form.settle({ accept: "all" });
    assert.deepEqual(form.grid().slice(1).map((row) => row[1]), rows.map((_, i) => (i === 7 ? "" : `answer ${i}`)));
  });

  it("marks the table as written with Cocoon, and not before the yes", () => {
    const form = asked(doc(person()), answers[0]);
    assert.equal(form.now().content.blocks[1].author, "source");
    form.settle({ accept: "all" });
    assert.equal(form.now().content.blocks[1].author, "cocoon");
  });

  it("does not propose what is there already, nor a cell that does not exist", () => {
    const form = asked(doc(table(["Name", "Marie"], ["Phone", ""])), cell(0, 1, "Marie", "Name"), cell(5, 1, "x", "Fax"), cell(1, 1, "514", "Phone"));
    assert.deepEqual(form.set.changes.map((c) => c.op.cells[0].text), ["514"]);
  });
});

describe("a table that changed under its answers", () => {
  const waiting = (block, op, ...rows) => {
    const form = asked(doc(block), op);
    form.rewrite(...rows);
    return form;
  };

  it("never writes beside another label", () => {
    const swapped = waiting(person(), answers[1], ["Name", ""], ["Address", ""], ["Phone", ""], ["Email", ""]);
    assert.equal(swapped.statuses(), "stale");
    swapped.undo();
    assert.equal(swapped.statuses(), "pending", "the rows are back");
    assert.equal(waiting(person(), answers[1], ["Name", ""], ["Birth date", ""], ["Phone", ""], ["Address", ""], ["Email", ""]).statuses(), "stale", "a row added above");
    assert.equal(waiting(person(), answers[2], ["Name", ""], ["Address", ""], ["Email", ""]).statuses(), "stale", "a row taken away above");
    const names = table(["First name", "", "Last name", ""]);
    assert.equal(waiting(names, cell(0, 1, "Marie", "First name"), ["Last name", "", "First name", ""]).statuses(), "stale", "two columns changed places");
    assert.equal(waiting(person(), answers[1], ["Name", ""], ["Mobile", ""], ["Address", ""], ["Email", ""]).statuses(), "stale", "the label was written again");
  });

  it("keeps an answer whose row is still the same one", () => {
    assert.equal(waiting(person(), answers[1], ["Name", "Someone"], ["Phone", ""], ["Address", ""], ["Email", ""]).statuses(), "pending");
    assert.equal(waiting(person(), answers[1], ["Name", ""], ["Phone", ""], ["Address", ""], ["Email", ""], ["Fax", ""]).statuses(), "pending", "a row added under");
  });

  it("does not guess the row when the label is above, comes twice, or is not told", () => {
    const list = table(["Item", "Amount"], ["", ""], ["", ""]);
    assert.equal(waiting(list, cell(2, 1, "40", "Amount"), ["Item", "Amount"], ["", ""], ["", ""], ["", ""]).statuses(), "stale");
    const two = table(["Phone", ""], ["Phone", ""], ["Email", ""]);
    assert.equal(waiting(two, cell(1, 1, "514", "Phone"), ["Phone", ""], ["Phone", ""], ["Phone", ""], ["Email", ""]).statuses(), "stale");
    assert.equal(waiting(person(), cell(1, 1, "514"), ["Name", ""], ["Other", ""], ["Phone", ""], ["Address", ""], ["Email", ""]).statuses(), "stale");
  });
});

describe("the words around an answer", () => {
  /** What becomes of the answer once the table reads otherwise. */
  const after = (before, op, now, first = []) => {
    const form = asked(doc(table(...before)), op, ...first);
    for (const { id } of form.set.changes.slice(1)) form.settle({ accept: [id] });
    form.rewrite(...now);
    return form.statuses().split(",")[0];
  };
  const costs = [["Item", "Amount"], ["Taxi", ""], ["Hotel", ""]];
  const parents = [["Father", ""], ["Phone", ""], ["Mother", ""], ["Phone", ""]];
  const phones = [["", "Home", "Work"], ["Phone", "", ""], ["Hours", "", ""]];

  it("no longer hold when what is asked has changed places", () => {
    for (const [why, before, op, now] of [
      ["two rows under a heading", costs, cell(1, 1, "18.40", "Amount"), [costs[0], costs[2], costs[1]]],
      ["two rows, no label told", person1(), cell(1, 1, "514"), [["Name", ""], ["Email", ""], ["Phone", ""]]],
      ["two parts", parents, cell(1, 1, "514", "Phone"), [parents[2], parents[3], parents[0], parents[1]]],
      ["two parts, further down", [["Father", ""], ["Phone", ""], ["Email", ""], ["Mother", ""], ["Phone", ""], ["Email", ""]], cell(2, 1, "a@example.org", "Email"), [["Mother", ""], ["Phone", ""], ["Email", ""], ["Father", ""], ["Phone", ""], ["Email", ""]]],
      ["two columns", phones, cell(1, 1, "514", "Phone"), [["", "Work", "Home"], ...phones.slice(1)]],
      ["two years", [["", "2025", "2026"], ["Rent", "", ""]], cell(1, 1, "820", "Rent"), [["", "2026", "2025"], ["Rent", "", ""]]],
      ["a column more before", phones, cell(1, 1, "514", "Phone"), [["", "Mobile", "Home", "Work"], ["Phone", "", "", ""], ["Hours", "", "", ""]]],
      ["headings in the middle", [["Name", "Marie", "Roy"], phones[0], phones[1]], cell(2, 1, "514", "Phone"), [["Name", "Marie", "Roy"], ["", "Work", "Home"], phones[1]]],
    ]) {
      const [size, stays] = [after(before, op, before.with(0, [...before[0]])), after(before, op, now)];
      assert.deepEqual([size, stays], ["pending", "stale"], why);
    }
  });

  it("no longer hold when the row or the column has a twin, and one of them moved", () => {
    const twins = [["", "Name", "Born"], ["Child", "", ""], ["Pet", "", ""]];
    assert.equal(after(twins, cell(1, 2, "2019", "Born"), [twins[0], twins[1], twins[1], twins[2]]), "stale", "the same row was added above");
    const bare = [["Phone", "", ""], ["Email", "x@example.org", ""]];
    assert.equal(after(bare, cell(0, 2, "514", "Phone"), [["Phone", "", ""], ["Email", "", "x@example.org"]]), "stale", "two columns without a heading");
    assert.equal(after(bare, cell(0, 2, "514", "Phone"), [["Phone", "438", ""], bare[1]]), "pending");
    assert.equal(after(twins, cell(1, 2, "2019", "Born"), [...twins, ["Fish", "", ""]]), "pending", "another row, under");
    assert.equal(after(bare, cell(0, 2, "514", "Phone"), [...bare.map((row) => [...row, ""])]), "stale", "a column more");
  });

  it("no longer hold when a heading, a part or the label is another one", () => {
    assert.equal(after(phones, cell(1, 1, "514", "Phone"), [["", "Emergency", "Work"], ...phones.slice(1)]), "stale");
    assert.equal(after([["", "2025", "2026"], ["Rent", "", "900"]], cell(1, 1, "820", "Rent"), [["", "2027", "2026"], ["Rent", "", "900"]]), "stale");
    assert.equal(after([["", "Home"], ["Phone", ""]], cell(1, 1, "514", "Phone"), [["", "Emergency"], ["Phone", ""]]), "stale");
    assert.equal(after(parents, cell(1, 1, "514", "Phone"), [["Guardian", ""], ...parents.slice(1)]), "stale");
    assert.equal(after(costs, cell(1, 1, "18.40", "Amount"), [costs[0], ["Train", ""], costs[2]]), "stale");
  });

  it("still hold when blanks around are filled, a box is ticked, or a value above is corrected", () => {
    const before = [["Child", "☐ Yes ☐ No"], ["Parent", "Click or tap here to enter text."], ["Signature: ______", "Date: [date]"], ["Taxi", "18.40"], ["Email", ""]];
    const now = [["Child", "☒ Yes ☐ No"], ["Parent", "Marie Roy"], ["Signature: M. Roy", "Date: 3 May"], ["Taxi", "19.40"], ["Email", ""]];
    assert.equal(after(before, cell(4, 1, "a@example.org", "Email"), now), "pending");
    const spent = [["Item", "Date", "Amount", "Paid"], ["Taxi", "3 May", "18.40", ""], ["Hotel", "", "", "☐ Yes ☐ No"]];
    assert.equal(after(spent, cell(2, 2, "120", "Hotel"), [spent[0], ["Taxi", "4 May", "19.40", ""], ["Hotel", "", "", "☒ Yes ☐ No"]]), "pending", "an amount and a date corrected, a box of the row ticked");
    assert.equal(after([["Name", "Marie Roi"], ["City", "Laval"], ["Email", ""]], cell(2, 1, "a@example.org", "Email"), [["Name", "Marie Roy"], ["City", "Montréal"], ["Email", ""]]), "pending", "two other answers corrected");
    assert.equal(after(before, cell(4, 1, "a@example.org", "Email"), now.with(2, ["Date: 3 May", "Signature: M. Roy"])), "stale");
  });

  it("a row with no words of its own must hold what its answers put there, and nothing else", () => {
    const list = [["Name", "Born"], ["", ""], ["", ""]];
    const born = cell(1, 1, "3 May 2019", "Born");
    const zoe = cell(1, 0, "Zoé", "Name");
    assert.equal(after(list, born, [list[0], ["Zoé", ""], ["", ""]], [zoe]), "pending", "its own answer");
    assert.equal(after(list, born, [list[0], ["", ""], ["Zoé", ""]], [zoe]), "stale", "the row went down");
    assert.equal(after(list, born, [list[0], ["Luc", ""], ["", ""]]), "stale", "someone else was written there");
    assert.equal(after(list, born, [list[0], ["", ""], ["", ""], ["", ""]]), "stale", "a row more");
  });

  it("a cell with its own label, however its blank is drawn, may be answered before the ones under it", () => {
    const [name, city] = [cell(0, 0, "Name: Marie"), cell(1, 0, "City: Laval")];
    for (const blank of ["|__|__|__|", "[your answer]", "Tap here", "- - - -"]) {
      const card = [[`Name: ${blank}`, ""], [`City: ${blank}`, ""]];
      const form = asked(doc(table(...card)), name, city);
      form.settle({ accept: [form.set.changes[0].id] });
      form.settle({ accept: [form.set.changes[1].id] });
      assert.deepEqual([form.statuses(), form.grid()], ["accepted,accepted", [["Name: Marie", ""], ["City: Laval", ""]]], blank);
      assert.equal(after(card, city, [["Phone: 514", ""], card[1]]), "stale", "another cell stands above");
    }
  });

  it("an answer in a table that is itself proposed waits for the table", () => {
    const form = asked(doc(table(["Name", ""], ["City", ""])), { op: "replace_block", blockId: "t", block: table(["Phone", ""], ["Name", ""]) }, cell(1, 1, "Marie"));
    const [whole, answer] = form.set.changes;
    assert.throws(() => form.settle({ accept: [answer.id] }));
    form.write({ op: "set_title", title: "Another title" });
    assert.equal(form.statuses(), "pending,pending");
    form.settle({ accept: [whole.id, answer.id] });
    assert.deepEqual(form.grid(), [["Phone", ""], ["Name", "Marie"]]);
    const other = asked(doc(table(["Name", ""])), { op: "replace_block", blockId: "t", block: table(["Phone", ""], ["Name", ""]) }, cell(1, 1, "Marie", "Name"));
    other.settle({ reject: [other.set.changes[0].id] });
    other.write({ op: "set_title", title: "x" });
    assert.equal(other.statuses(), "rejected,stale");
  });
});

describe("answers that wait while more is asked", () => {
  it("one cell written twice is one change; the table written again holds its cells", () => {
    const edits = (...ops) => joined(ops.map((op) => ({ op }))).map(({ op }) => op);
    assert.deepEqual(edits(cell(1, 1, "a", "Phone"), cell(2, 1, "b"), cell(1, 1, "c", "Phone")), [cell(1, 1, "c", "Phone"), cell(2, 1, "b")]);
    const whole = { op: "replace_block", blockId: "t", block: person() };
    const other = { ...cell(1, 1, "a"), blockId: "u" };
    assert.deepEqual(edits(cell(1, 1, "a"), other), [cell(1, 1, "a"), other], "the same place in two tables");
    assert.deepEqual(edits(cell(1, 1, "a"), other, whole), [other, whole]);
    assert.deepEqual(edits(whole, cell(1, 1, "a")), [whole, cell(1, 1, "a")]);
  });
});
