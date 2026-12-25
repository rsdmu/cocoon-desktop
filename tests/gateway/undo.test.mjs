import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { device, letter, p, saying, setup } from "./_box.mjs";

describe("going back in words", () => {
  const first = (box, doc) => box.docs.get(doc.id).content.blocks[0].runs.map((r) => r.text).join("");
  const change = async () => {
    const model = saying("REPLACE b1: Hello Marie. See you Monday.");
    const box = setup({ model });
    const doc = box.start(letter);
    const m = await box.ask("Shorten the first paragraph", { docId: doc.id });
    const say = async (text, by = device) => {
      const { assistant } = box.engine.send(box.session.id, { text, docId: doc.id }, by);
      return (await box.ended(assistant.id)).text;
    };
    return { model, box, doc, set: m.changeSetId, say, now: () => first(box, doc) };
  };
  const [before, after] = ["Hello Marie. The meeting is on Monday. It will be very long. Please bring the report.", "Hello Marie. See you Monday."];
  it("leaves an older proposal, and does not take it back when told to redo", async () => {
    const { model, box, doc, set, say } = await change();
    assert.match(await say("Redo that"), /no change to go back to/);
    assert.match(await say("Undo that"), /no change to go back to/, "it was not proposed just now");
    assert.equal(box.docs.changeSets(doc.id)[0].changes[0].status, "pending");
    assert.equal(model.calls.length, 1);
  });
  it("takes back what was just proposed, without the model", async () => {
    const { model, box, doc, set, say } = await change();
    assert.equal(await say("Oops. Please undo that."), "Done: I took back what I proposed.");
    assert.deepEqual(box.docs.changeSets(doc.id).find((one) => one.id === set).changes.map((c) => c.status), ["rejected"]);
    assert.equal(model.calls.length, 1, "no model is needed");
  });
  it("undoes what was accepted, and brings it back", async () => {
    const { box, doc, set, say, now } = await change();
    box.docs.settle(doc.id, set, { accept: "all" }, device.id);
    assert.equal(now(), after);
    assert.equal(await say("Undo that"), "Done: the last change is undone.");
    assert.equal(now(), before);
    assert.equal(await say("Can you redo it?"), "Done: the change is back.");
    assert.equal(now(), after);
  });
  it("knows the longer forms, and « go back » to a place or a tone is no such thing", async () => {
    for (const text of ["undo the thing you just did", "Go back to the earlier version", "put it back the way it was, please", "Reviens à la version précédente", "remets la version originale", "Peux-tu annuler ça ?"]) {
      const { box, doc, set, say, now } = await change();
      box.docs.settle(doc.id, set, { accept: "all" }, device.id);
      assert.match(await say(text), /last change is undone|dernière modification est annulée/, text);
      assert.equal(now(), before, text);
    }
    const { box, doc, set, say, now } = await change();
    box.docs.settle(doc.id, set, { accept: "all" }, device.id);
    for (const text of ["go back to the last page", "Reviens à un ton plus doux"]) {
      await say(text);
      assert.equal(now(), after, text);
    }
  });
  it("goes back as many times as it is told, and says how many", async () => {
    const { box, doc, set, say, now } = await change();
    box.docs.settle(doc.id, set, { accept: "all" }, device.id);
    await say("What does it say?");
    for (const [id, text] of [["b_two", "One."], ["b_one", "Two."]]) box.docs.apply(doc.id, box.docs.get(doc.id).revision, [{ op: "replace_block", blockId: id, block: p(id, text) }], { deviceId: device.id, author: "user" });
    assert.equal(now(), "Two.");
    assert.match(await say("Undo the last 2 changes"), /last 2 changes/);
    assert.equal(now(), after);
    assert.match(await say("Annule les deux dernières modifications"), /dernière modification est annulée/);
    assert.equal(now(), before);
    assert.match(await say("Undo that"), /no change to go back to/);
    assert.match(await say("Rétablis les deux dernières modifications"), /2 modifications sont rétablies/);
  });
  it("leaves the rest to the model: other orders, other things to cancel, a device that may not write", async () => {
    const { model, box, doc, set, say, now } = await change();
    box.docs.settle(doc.id, set, { accept: "all" }, device.id);
    for (const [text, by] of [["Undo that and make it warmer", device], ["Annule la rencontre de lundi", device], ["Stop", device], ["Undo that", { ...device, scope: { ...device.scope, canEdit: false } }]]) {
      const calls = model.calls.length;
      await say(text, by);
      assert.equal(model.calls.length, calls + 1, text);
      assert.equal(now(), after, text);
    }
  });
});
