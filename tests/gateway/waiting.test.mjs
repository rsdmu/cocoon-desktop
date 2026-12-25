// A request made while a change still waits for a yes: it is about the text to come, and nothing that was asked is lost.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { budget, device, google, mail, p, saying, setup } from "./_box.mjs";
import { load } from "./_dist.mjs";

const { joined } = await load("gateway/engine/waiting.js");

const note = () => ({ kind: "text", blocks: [p("b_a", "Rosa, the plumber comes at 9."), p("b_b", "Leave the key under the pot.")] });
const lastAsked = (model) => JSON.stringify(model.calls.at(-1).messages);
const texts = (doc) => (doc.content.email ?? doc.content).blocks.map((b) => b.runs[0].text);
const statuses = (box, doc) => box.docs.changeSets(doc.id).map((set) => set.changes.map((c) => c.status).join());

describe("a request made while a change waits", () => {
  it("is done on the text to come, and one yes gives both", async () => {
    const model = saying("REPLACE b1: Rosa, the plumber comes at 11.", "REPLACE b2: Leave the key with Luc.");
    const box = setup({ model });
    const doc = box.start(note());
    await box.ask("Change 9 to 11 in the first paragraph");
    const m = await box.ask("In the second paragraph, change the pot to Luc");
    assert.match(lastAsked(model), /comes at 11/);
    assert.match(m.text, /I propose 2 changes, with those that were waiting\./);
    assert.deepEqual(statuses(box, doc), ["replaced", "pending,pending"]);
    // The new one is told first: there is something to accept on the screen all the time.
    const told = box.events.filter((e) => e.type === "changes").map((e) => e.changeSet);
    assert.deepEqual(told.map((set) => [set.messageId === m.id, set.changes[0].status]), [[false, "pending"], [true, "pending"], [false, "replaced"]]);
    const [old] = box.docs.changeSets(doc.id);
    assert.equal(box.docs.settle(doc.id, old.id, { accept: "all" }, device.id).changeSet.changes[0].status, "replaced", "it can no longer be accepted");
    box.docs.settle(doc.id, m.changeSetId, { accept: "all" }, device.id);
    assert.deepEqual(texts(box.docs.get(doc.id)), ["Rosa, the plumber comes at 11.", "Leave the key with Luc."]);
    // One step of undo for one yes: the first proposal does not come back beside the second.
    box.docs.undo(doc.id, device.id);
    assert.deepEqual([texts(box.docs.get(doc.id)), statuses(box, doc)], [texts({ content: note() }), ["replaced", "pending,pending"]]);
    assert.equal(box.docs.get(doc.id).canUndo, false);
  });

  it("the same paragraph again is one change, from what the person has", async () => {
    const model = saying("REPLACE b1: Rosa, the plumber comes at 11.", "REPLACE b1: Rosa, the plumber comes at 11, with a helper.");
    const box = setup({ model });
    const doc = box.start(note());
    await box.ask("Change 9 to 11 in the first paragraph");
    await box.ask("In the first paragraph, change 11 to 11 with a helper");
    const { changes } = box.docs.changeSets(doc.id)[1];
    assert.deepEqual(changes.map((c) => [c.before, c.after]), [["Rosa, the plumber comes at 9.", "Rosa, the plumber comes at 11, with a helper."]]);
  });

  it("back to the first words: nothing waits any more, and it is said", async () => {
    const box = setup({ model: saying("REPLACE b1: Rosa, the plumber comes at 11.", "REPLACE b1: Rosa, the plumber comes at 9.") });
    const doc = box.start(note());
    await box.ask("Change 9 to 11 in the first paragraph");
    const m = await box.ask("In the first paragraph, change 11 to 9");
    assert.match(m.text, /stays as it was: I took back/);
    assert.deepEqual([m.changeSetId, statuses(box, doc)], [undefined, ["replaced"]]);
  });

  it("without a change to propose, what waits goes on waiting", async () => {
    const box = setup({ model: saying("REPLACE b1: Rosa, the plumber comes at 11.", "Nothing to change.") });
    const doc = box.start(note());
    await box.ask("Change 9 to 11 in the first paragraph");
    assert.match((await box.ask("Correct the spelling in the second paragraph")).text, /no change to propose/);
    assert.deepEqual(statuses(box, doc), ["pending"]);
  });

  it("« undo that » takes back the last request only: what waited before waits again", async () => {
    // Two places, then the same paragraph twice.
    for (const [request, answer] of [["In the second paragraph, change the pot to Max", "REPLACE b2: Leave the key with Max."], ["Change the hour to noon in the first paragraph", "REPLACE b1: Rosa, the plumber comes at noon."]]) {
      const box = setup({ model: saying("REPLACE b1: Rosa, the plumber comes at 11.", answer, "REPLACE b2: Leave the key with Luc.") });
      const doc = box.start(note());
      const first = await box.ask("Change 9 to 11 in the first paragraph");
      await box.ask(request);
      const at = box.events.length;
      const m = await box.ask("Undo that");
      assert.match(m.text, /took back what I proposed\.\s+What was waiting before it waits for your yes again\./);
      assert.equal(m.changeSetId, first.changeSetId, "it can be accepted from here");
      const sets = box.docs.changeSets(doc.id);
      assert.equal(sets[0].changes[0].status, "pending");
      assert.equal(sets[0].changes[0].after, "Rosa, the plumber comes at 11.");
      assert.ok(sets[1].changes.every((c) => c.status === "rejected"));
      const told = box.events.slice(at).filter((e) => e.type === "changes").map((e) => e.changeSet.id);
      assert.deepEqual(told, sets.map((set) => set.id), "the one that waits is told first");
      // The next request is on the text with eleven again, and one more « undo that » takes it back too.
      await box.ask("In the second paragraph, change the pot to Luc");
      assert.deepEqual(box.docs.changeSets(doc.id).at(-1).changes.map((c) => c.after), ["Rosa, the plumber comes at 11.", "Leave the key with Luc."]);
      await box.ask("Undo that");
      assert.doesNotMatch((await box.ask("Undo that")).text, /waits/);
      assert.deepEqual(new Set(box.docs.changeSets(doc.id).flatMap((set) => set.changes.map((c) => c.status))), new Set(["rejected"]));
      assert.deepEqual(texts(box.docs.get(doc.id)), ["Rosa, the plumber comes at 9.", "Leave the key under the pot."]);
    }
  });

  it("the button that undoes, then redoes, « undo that » puts each set back where it was", async () => {
    const box = setup({ model: saying("REPLACE b1: Rosa, the plumber comes at 11.", "REPLACE b2: Leave the key with Luc.") });
    const doc = box.start(note());
    await box.ask("Change 9 to 11 in the first paragraph");
    await box.ask("In the second paragraph, change the pot to Luc");
    await box.ask("Undo that");
    assert.deepEqual(statuses(box, doc), ["pending", "rejected,rejected"]);
    const at = box.events.length;
    box.docs.undo(doc.id, device.id);
    assert.deepEqual(statuses(box, doc), ["replaced", "pending,pending"]);
    assert.deepEqual(box.events.slice(at).filter((e) => e.type === "changes").map((e) => e.changeSet.changes[0].status), ["pending", "replaced"], "there is always something to accept");
    box.docs.redo(doc.id, device.id);
    assert.deepEqual(statuses(box, doc), ["pending", "rejected,rejected"]);
  });

  it("what was accepted meanwhile, or no longer fits the text, does not wait again", async () => {
    const box = setup({ model: saying("REPLACE b1: Rosa, the plumber comes at 11.", "REPLACE b2: Leave the key with Luc.") });
    const doc = box.start(note());
    await box.ask("Change 9 to 11 in the first paragraph");
    const { changeSetId } = await box.ask("In the second paragraph, change the pot to Luc");
    box.docs.settle(doc.id, changeSetId, { accept: [box.docs.changeSets(doc.id)[1].changes[0].id] }, device.id);
    assert.doesNotMatch((await box.ask("Undo that")).text, /waits/);
    assert.deepEqual(statuses(box, doc), ["replaced", "accepted,rejected"]);
    assert.equal(texts(box.docs.get(doc.id))[0], "Rosa, the plumber comes at 11.");
  });

  it("what the person refused by hand since does not wait again, however far back « undo that » goes", async () => {
    const box = setup({ model: saying("REPLACE b1: Rosa, the plumber comes at 11.\nREPLACE b2: Leave the key with Max.", "INSERT AFTER b2: See you.", "INSERT AFTER b1: He is on time.") });
    const doc = box.start(note());
    await box.ask("Change 9 to 11 and the pot to Max");
    await box.ask("Add a last line");
    const m = await box.ask("Add a sentence after the first paragraph");
    const last = box.docs.changeSets(doc.id).find((set) => set.id === m.changeSetId);
    box.docs.settle(doc.id, last.id, { reject: [last.changes.find((c) => /at 11/.test(c.after)).id] }, device.id);
    const waits = () => box.docs.changeSets(doc.id).flatMap((set) => set.changes.filter((c) => c.status === "pending").map((c) => c.after));
    await box.ask("Undo that");
    assert.deepEqual(waits(), ["Leave the key with Max.", "See you."]);
    await box.ask("Undo that");
    assert.deepEqual(waits(), ["Leave the key with Max."]);
  });

  it("the same words in two places: only the one refused by hand stays refused", async () => {
    const sheet = { kind: "sheet", sheets: [{ id: "s", name: "Sheet1", rows: [["Rent", 0], ["Food", 0], ["Bus", 5]].map((row) => row.map((value) => ({ value }))), charts: [] }] };
    const slide = (id, title) => ({ id, layout: "content", title, bullets: ["Later"], notes: "", author: "user" });
    for (const [content, asked, first, second] of [
      [{ kind: "text", blocks: [p("b_a", "Day: open"), p("b_b", "Day: open"), p("b_c", "So long")] }, ["Change both days to Friday", "Change So long to See you"], "REPLACE b1: Day: Friday\nREPLACE b2: Day: Friday", "REPLACE b3: See you"],
      [{ kind: "text", blocks: [p("b_a", "One"), p("b_b", "Two"), p("b_c", "So long")] }, ["Change the text: a line of stars under each of the first two", "Change So long to See you"], "INSERT AFTER b1: Stars\nINSERT AFTER b2: Stars", "REPLACE b3: See you"],
      [sheet, ["Change the rent and the food to 9", "Change the bus to 6"], "CELL B1: 9\nCELL B2: 9", "CELL B3: 6"],
      [{ kind: "slides", slides: [slide("s_a", "Day"), slide("s_b", "Day"), slide("s_c", "Bye")] }, ["Change both days to Friday on the first two slides", "Change the title of the third slide to See you"], "REPLACE s1: Friday | Later\nREPLACE s2: Friday | Later", "REPLACE s3: See you | Later"],
    ]) {
      const box = setup({ model: saying(first, second) });
      const doc = box.start(content);
      await box.ask(asked[0]);
      const m = await box.ask(asked[1]);
      const sets = () => box.docs.changeSets(doc.id);
      const changes = sets().find((set) => set.id === m.changeSetId).changes;
      assert.equal(changes.length, 3, asked[0]);
      box.docs.settle(doc.id, m.changeSetId, { reject: [changes[0].id] }, device.id);
      await box.ask("Undo that");
      assert.deepEqual(sets()[0].changes.map((c) => c.status), ["rejected", "pending"], asked[0]);
    }
  });

  it("the open document, given again as an attachment, is read with what waits", async () => {
    const model = saying("REPLACE b1: Rosa, the plumber comes at 11.", "At 11.");
    const box = setup({ model });
    const doc = box.start(note());
    await box.ask("Change 9 to 11 in the first paragraph");
    await box.ask("When does the plumber come?", { attachments: [{ kind: "doc", docId: doc.id, name: "Note" }] });
    assert.match(lastAsked(model), /comes at 11/);
    assert.doesNotMatch(lastAsked(model), /comes at 9/);
  });

  it("tried again, it still knows what was waiting; not what the person wrote over by hand", async () => {
    const model = saying("REPLACE b1: Rosa, the plumber comes at 11.", "REPLACE b2: Leave the key with Luc.");
    const box = setup({ model });
    const doc = box.start(note());
    await box.ask("Change 9 to 11 in the first paragraph");
    const m = await box.ask("In the second paragraph, change the pot to Luc");
    const again = async () => (box.engine.retry(m.id, device), box.ended(m.id));
    assert.match((await again()).text, /2 changes/);
    assert.deepEqual(statuses(box, doc), ["replaced", "rejected,rejected", "pending,pending"]);
    box.docs.apply(doc.id, box.docs.get(doc.id).revision, [{ op: "replace_block", blockId: "b_a", block: p("b_a", "Rosa, nobody comes.") }], { deviceId: device.id, author: "user" });
    assert.match((await again()).text, /one change\./);
    assert.match(lastAsked(model), /nobody comes/);
  });

  it("tried again while a later request waits: that one is not lost", async () => {
    const box = setup({ model: saying("REPLACE b1: Rosa, the plumber comes at 11.", "REPLACE b2: Leave the key with Luc.", "INSERT AFTER b2: Thank you.", "REPLACE b2: Leave the key with Max.") });
    const doc = box.start(note());
    await box.ask("Change 9 to 11 in the first paragraph");
    const second = await box.ask("In the second paragraph, change the pot to Luc");
    await box.ask("Add thanks at the end");
    const { revision } = box.docs.get(doc.id);
    box.engine.retry(second.id, device);
    await box.ended(second.id);
    assert.equal(box.docs.get(doc.id).revision, revision, "nothing of it waited any more: there is nothing to undo");
    assert.deepEqual(box.docs.changeSets(doc.id).at(-1).changes.map((c) => c.after), ["Rosa, the plumber comes at 11.", "Leave the key with Max.", "Thank you."]);
  });

  it("a file given again, with nothing open on the left, comes with what waits on it", async () => {
    const model = saying("REPLACE b1: The gate is green.", "REPLACE b2: It opens at 9.");
    const attachments = [{ kind: "file", path: "/ok/gate.txt", name: "gate.txt" }];
    const box = setup({ model, opened: { "/ok/gate.txt": { kind: "text", blocks: [p("b_g", "The gate is red."), p("b_h", "It opens at 8.")] } } });
    const { docId } = await box.ask("Change red to green in this file", { attachments });
    box.sessions.patch(box.session.id, { activeDocId: null });
    assert.equal((await box.ask("Change 8 to 9 in this file", { attachments })).docId, docId);
    assert.match(lastAsked(model), /gate is green/);
    assert.deepEqual(box.docs.changeSets(docId).at(-1).changes.map((c) => c.after), ["The gate is green.", "It opens at 9."]);
  });

  it("what was accepted stays accepted when the rest is taken in", async () => {
    const box = setup({ model: saying("REPLACE b1: Rosa, the plumber comes at 11.\nREPLACE b2: Leave the key with Luc.", "INSERT AFTER b2: Thank you.") });
    const doc = box.start(note());
    const first = await box.ask("Change 9 to 11, and the pot to Luc");
    box.docs.settle(doc.id, first.changeSetId, { accept: [box.docs.changeSets(doc.id)[0].changes[0].id] }, device.id);
    await box.ask("Add thanks at the end");
    assert.deepEqual(statuses(box, doc), ["accepted,replaced", "pending,pending"]);
  });

  it("what the person accepts or refuses meanwhile is not proposed again", async () => {
    for (const [choice, left] of [[{ accept: "all" }, "Luc."], [{ reject: "all" }, "Luc."]]) {
      let settle = () => undefined;
      const model = saying("REPLACE b1: Rosa, the plumber comes at 11.\nINSERT AFTER b2: Thank you.", () => (settle(), "REPLACE b2: Leave the key with Luc."));
      const box = setup({ model });
      const doc = box.start(note());
      const first = await box.ask("Change 9 to 11, and add thanks at the end");
      settle = () => box.docs.settle(doc.id, first.changeSetId, choice, device.id);
      await box.ask("In the second paragraph, change the pot to Luc");
      const last = box.docs.changeSets(doc.id)[1];
      assert.deepEqual(last.changes.map((c) => c.after.slice(-4)), [left], JSON.stringify(choice));
    }
  });

  it("a question is about the text to come too; what leaves is the text that was accepted, and it is said", async () => {
    const model = saying("REPLACE b1: See you on Sunday.", "On Sunday.");
    const box = setup({ model, connectors: [google()] });
    const doc = box.start(mail());
    await box.ask("Change Friday to Sunday in the first paragraph");
    await box.ask("Which day does it say?");
    assert.match(lastAsked(model), /See you on Sunday/);
    const sent = box.engine.send(box.session.id, { text: "Send it" }, device).assistant;
    const asked = await new Promise((resolve) => { const off = box.bus.on((e) => e.type === "approval" && (off(), resolve(e.approval))); });
    assert.match(asked.payloadPreview, /See you on Friday/);
    assert.match(box.sessions.getMessage(sent.id).text, /still wait for your yes: they are not in what leaves/);
    box.engine.stop(sent.id);
    box.docs.settle(doc.id, box.docs.changeSets(doc.id)[0].id, { accept: "all" }, device.id);
    const later = box.engine.send(box.session.id, { text: "Send it" }, device).assistant;
    await new Promise((resolve) => { const off = box.bus.on((e) => e.type === "approval" && (off(), resolve())); });
    assert.doesNotMatch(box.sessions.getMessage(later.id).text, /still wait/);
    box.engine.stop(later.id);
  });

  it("cells: the new formula is written from the number to come", async () => {
    const model = saying("CELL C2: 1300", "CELL D2: =C2-B2");
    const box = setup({ model });
    const doc = box.start(budget);
    await box.ask("Change the rent of 2026 to 1300");
    await box.ask("Add the gap between the two rents in D2");
    assert.match(lastAsked(model), /1300/);
    const [, set] = box.docs.changeSets(doc.id);
    assert.deepEqual(set.changes.map((c) => c.op.cells[0].cell.formula ?? c.op.cells[0].cell.value), [1300, "=C2-B2"]);
    assert.equal(set.changes[1].op.cells[0].cell.value, 100);
  });
});

describe("two edits of the same thing", () => {
  const replace = (id, text) => ({ op: { op: "replace_block", blockId: id, block: p(id, text) } });
  const insert = (id, afterId, text = id) => ({ op: { op: "insert_block", afterId, block: p(id, text) } });
  const drop = (id) => ({ op: { op: "delete_block", blockId: id } });
  const cell = (row, value) => ({ op: { op: "set_cells", sheetId: "s", cells: [{ row, col: 0, cell: { value } }] } });
  const slides = (op, id, title, afterId) => ({ op: { op, ...(op === "insert_slide" ? { afterId } : { slideId: id }), slide: { id, title } } });
  const short = (edits) => joined(edits).map(({ op }) => `${op.op.split("_")[0]} ${op.blockId ?? op.slideId ?? op.block?.id ?? op.slide?.id ?? op.cells?.[0].row ?? op.title ?? op.subject ?? ""}${op.block ? ` « ${op.block.runs[0].text} »` : op.slide ? ` « ${op.slide.title} »` : op.cells ? ` ${op.cells[0].cell.value}` : ""}`);
  for (const [name, edits, left] of [
    ["the later words stay", [replace("a", "one"), replace("b", "two"), replace("a", "three")], ["replace a « three »", "replace b « two »"]],
    ["a new paragraph is new with its last words", [insert("n", "a", "one"), replace("n", "two")], ["insert n « two »"]],
    ["new, then gone: nothing", [insert("n", "a"), drop("n")], []],
    ["new, then gone, with another one after it", [insert("n", "a"), insert("m", "n"), drop("n")], ["insert n « n »", "insert m « m »", "delete n"]],
    ["changed, then gone, with a new one after it", [replace("a", "one"), insert("n", "a"), drop("a")], ["insert n « n »", "delete a"]],
    ["changed, then gone", [replace("a", "one"), drop("a")], ["delete a"]],
    ["slides too", [slides("insert_slide", "x", "One", null), slides("replace_slide", "x", "Two"), slides("replace_slide", "y", "A"), slides("replace_slide", "y", "B")], ["insert x « Two »", "replace y « B »"]],
    ["a cell keeps its last value", [cell(1, 5), cell(2, 6), cell(1, 7)], ["set 1 7", "set 2 6"]],
    ["not once rows have moved: the address is another cell", [cell(1, 5), { op: { op: "insert_rows", sheetId: "s", at: 0, count: 1 } }, cell(1, 7)], ["set 1 5", "insert ", "set 1 7"]],
    ["the title and the subject", [{ op: { op: "set_title", title: "A" } }, { op: { op: "set_email", subject: "S" } }, { op: { op: "set_title", title: "B" } }, { op: { op: "set_email", subject: "T" } }], ["set B", "set T"]],
  ]) it(name, () => assert.deepEqual(short(edits), left));
});
