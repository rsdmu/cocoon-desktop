import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { device, letter, p, saying, setup } from "./_box.mjs";
import { load } from "./_dist.mjs";

const { stepOf } = await load("gateway/engine/undo.js");
const asked = (want, texts) => assert.deepEqual(texts.map((text) => [text, stepOf(text)]), texts.map((text) => [text, want]));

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
  const type = (box, doc, id, text) => box.docs.apply(doc.id, box.docs.get(doc.id).revision, [{ op: "replace_block", blockId: id, block: p(id, text) }], { deviceId: device.id, author: "user" });
  const [before, after] = ["Hello Marie. The meeting is on Monday. It will be very long. Please bring the report.", "Hello Marie. See you Monday."];
  it("leaves an older proposal", async () => {
    const { model, box, doc, set, say } = await change();
    await box.ended(box.engine.send(box.session.id, { text: "What day is the meeting?", docId: doc.id }, device).assistant.id);
    model.calls.pop();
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
  it("goes all the way back when told so, and says how far", async () => {
    for (const text of ["Undo everything", "Go back to the original", "Remets la version originale", "Annule tout"]) {
      const { box, doc, set, say, now } = await change();
      box.docs.settle(doc.id, set, { accept: "all" }, device.id);
      for (const id of ["b_two", "b_one", "b_three"]) type(box, doc, id, `New ${id}.`);
      assert.match(await say(text), /last 4 changes are undone[\s\S]*as far back|4 dernières modifications sont annulées[\s\S]*plus loin/, text);
      assert.equal(now(), before, text);
      assert.deepEqual(box.docs.get(doc.id).content.blocks.map((one) => one.runs[0].text), letter.blocks.map((one) => one.runs[0].text), text);
    }
    const { box, doc, set, say } = await change();
    type(box, doc, "b_two", "Mine.");
    await box.ask("Shorten the first paragraph", { docId: doc.id });
    assert.match(await say("Undo everything"), /last change is undone/);
    const sets = box.docs.changeSets(doc.id);
    assert.deepEqual(sets.filter((one) => one.id !== set).flatMap((one) => one.changes.map((c) => c.status)), ["rejected"], "what waits goes too");
  });
  it("touches nothing when the request names a place or a version: only the person can pick it", async () => {
    const { model, box, doc, set, say, now } = await change();
    box.docs.settle(doc.id, set, { accept: "all" }, device.id);
    const { revision } = box.docs.get(doc.id);
    for (const text of ["Undo the change in paragraph 3", "Retourne à la version d’hier"]) assert.match(await say(text), /open History|ouvrez l’historique/, text);
    assert.deepEqual([box.docs.get(doc.id).revision, now(), model.calls.length], [revision, after, 1]);
  });
  it("« redo » with nothing to bring back is a request to write again", async () => {
    const { model, say } = await change();
    await say("Redo it");
    assert.equal(model.calls.length, 2);
  });
  it("goes back as many times as it is told, and says how many", async () => {
    const { box, doc, set, say, now } = await change();
    box.docs.settle(doc.id, set, { accept: "all" }, device.id);
    await say("What does it say?");
    for (const [id, text] of [["b_two", "One."], ["b_one", "Two."]]) type(box, doc, id, text);
    assert.equal(now(), "Two.");
    assert.match(await say("Undo the last 2 changes"), /last 2 changes/);
    assert.equal(now(), after);
    assert.match(await say("Annule les deux dernières modifications"), /dernière modification est annulée/);
    assert.equal(now(), before);
    assert.match(await say("Undo that"), /no change to go back to/);
    assert.match(await say("Rétablis les deux dernières modifications"), /2 modifications sont rétablies/);
  });
  it("a letter just written is whole: there is no step inside it", async () => {
    const model = saying("# The rink\n\nHello Ana,\n\nThe rink opens on May 4.\n\nRegards,\nLou");
    const box = setup({ model });
    const { docId } = await box.ask("Write a letter to Ana: the rink opens on May 4. I am Lou");
    const lines = () => box.docs.get(docId).content.blocks.length;
    const all = lines();
    assert.ok(all > 3);
    assert.equal(box.docs.get(docId).canUndo, false);
    assert.match((await box.ask("Undo that")).text, /no change to go back to/);
    assert.equal(lines(), all);
    // What the person writes is one, before and after.
    type(box, { id: docId }, box.docs.get(docId).content.blocks[1].id, "Dear Ana,");
    assert.match((await box.ask("Undo that")).text, /last change is undone/);
    assert.equal(lines(), all);
  });
  it("a line changed by the person while the letter is written stays a step of its own", async () => {
    const parts = ["# The rink\n\nHello Ana,\n\n", "The rink opens on May 4.\n\n", "It closes in July.\n\nRegards,\n"];
    const { now: clock } = Date;
    const box = setup({ model: { ready: () => true, dispose: async () => undefined, generate: async ({ onDelta }) => {
      onDelta(parts[0]);
      const { docId } = box.sessions.get(box.session.id).messages.at(-1);
      type(box, { id: docId }, box.docs.get(docId).content.blocks[0].id, "Our rink");
      onDelta(parts[1]);
      Date.now = () => clock() + 60_000;
      onDelta(parts[2]);
      return parts.join("");
    } } });
    const { docId } = await box.ask("Write a letter to Ana: the rink opens on May 4").finally(() => { Date.now = clock; });
    const texts = () => box.docs.get(docId).content.blocks.map((b) => b.runs[0].text);
    const all = texts();
    assert.equal(all[0], "Our rink");
    box.docs.undo(docId, device.id);
    assert.deepEqual([texts()[0], texts().includes("The rink opens on May 4.")], ["Our rink", false], "what came after is one step, a minute long");
    box.docs.undo(docId, device.id);
    assert.equal(texts()[0], "The rink");
    assert.equal(box.docs.get(docId).canUndo, false);
  });
  it("after an answer that changed nothing, takes nothing back and says so", async () => {
    const idle = setup({ model: saying("REPLACE b1: Hello Marie. See you Monday.", "Nothing to change.") });
    const one = idle.start(letter);
    const { changeSetId } = await idle.ask("Shorten the first paragraph", { docId: one.id });
    idle.docs.settle(one.id, changeSetId, { accept: "all" }, device.id);
    assert.match((await idle.ask("Correct the spelling in the second paragraph", { docId: one.id })).text, /no change to propose/);
    assert.match((await idle.ask("Undo that", { docId: one.id })).text, /changed nothing in this document/);
    assert.equal(idle.docs.get(one.id).content.blocks[0].runs[0].text, after);
    // Asked once more, or for the changes by their number, it goes back.
    const first = () => idle.docs.get(one.id).content.blocks[0].runs[0].text;
    assert.match((await idle.ask("Undo that", { docId: one.id })).text, /last change is undone/);
    assert.equal(first(), before);
    const none = async () => void (await idle.ask("Correct the spelling in the second paragraph", { docId: one.id }));
    await none();
    assert.match((await idle.ask("Redo that", { docId: one.id })).text, /change is back/);
    await none();
    assert.match((await idle.ask("Undo the last 2 changes", { docId: one.id })).text, /undone/);
    assert.equal(first(), before);
    // Every answer to a phone tied to the document names it: a question there is no request that failed.
    idle.docs.redo(one.id, device.id);
    const phone = { ...device, kind: "phone", scope: { docId: one.id, canEdit: true } };
    const say = async (text) => (await idle.ended(idle.engine.send(idle.session.id, { text }, phone).assistant.id)).text;
    await say("What day is the meeting?");
    assert.match(await say("Undo that"), /last change is undone/);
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

describe("what a request to go back asks for", () => {
  const back = (times, way = "undo") => ({ way, times });
  it("the last change, in the usual ways to say it", () => {
    asked(back(1), ["undo", "Undo that", "Oops. Please undo that!", "Can you undo it?", "undo the thing you just did", "Never mind, undo", "No, wait, please undo it", "put it back the way it was, please", "Go back to the earlier version", "Go back", "Revert my last change",
      "annule", "Peux-tu annuler ça ?", "annule ça stp", "Annule la dernière modification", "Reviens en arrière", "Reviens à la version précédente", "annule tes changements"]);
    asked(back(1, "redo"), ["Redo", "redo that", "Can you redo it?", "Rétablis la modification"]);
  });
  it("as many as it says, in digits or in words, and only when changes are counted", () => {
    asked(back(3), ["Undo my last three changes", "undo the last 3 changes", "undo 3 times", "Annule les trois dernières modifications", "Go back three steps"]);
    asked(back(2), ["Undo that twice", "annule les deux derniers changements"]);
    asked(back(2, "redo"), ["Rétablis les deux dernières modifications"]);
  });
  it("all of them", () => {
    asked(back("all"), ["Undo everything", "Undo all your changes", "Annule tout", "annule toutes tes modifications", "Go back to the original", "Remets la version originale", "Go back to the first version", "Reviens à la première version", "Go back to the version from the start", "Reviens à la version du début"]);
  });
  it("a place, a passage or a version is not the last change", () => {
    asked("elsewhere", ["Undo the change in paragraph 3", "Undo the bold in line 4", "Undo the 2 % raise", "Restore the old text of paragraph 2", "Undo the change to section 2", "Undo the title change", "Undo what you did to the first paragraph",
      "Undo the last sentence", "Restore the original price", "Undo it, not the title though", "Retourne à la version d'hier", "annule le changement au titre", "Remets l'ancien titre"]);
  });
  it("the start may be the top of the page", () => {
    asked(null, ["Go back to the start", "Go back to the beginning", "Return to the start please", "Reviens au début", "Retourne au début svp"]);
  });
  it("the rest is for the model", () => {
    asked(null, ["Redo the introduction", "Redo the last paragraph", "Redo it in French", "Undo that and make it warmer", "Annule la rencontre de lundi", "cancel the Thursday visit", "go back to the last page", "Reviens à un ton plus doux", "Restore some hope in the last lines", "Stop", "Return the keys by Friday"]);
  });
});
