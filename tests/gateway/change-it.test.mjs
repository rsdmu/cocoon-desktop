// « Change the document »: an answer given in doubt can be turned into a change, with the same request.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { budget, device, letter, saying, setup } from "./_box.mjs";
import { load } from "./_dist.mjs";

const ASKED = "Air out the first lines";
const refused = (work, code = "bad_request") => assert.throws(work, (error) => error.code === code, code);

describe("change the document, from its answer", () => {
  const opened = async ({ answers = ["It is short already.", "REPLACE b1: Hello Marie. See you Monday."], text = ASKED, content = letter, more = {} } = {}) => {
    const box = setup({ model: saying(...answers) });
    const doc = box.start(content);
    const first = await box.ask(text, { docId: doc.id, ...more });
    const press = (id = first.id, by = device) => box.engine.send(box.session.id, { text: "", changes: id }, by);
    const kept = (id) => box.sessions.getMessage(id);
    return { ...box, doc, first, press, kept };
  };

  it("is offered on an answer in doubt, and works on the same request as a change", async () => {
    const box = await opened();
    assert.deepEqual([box.first.text, box.first.mayChange, box.first.changeSetId], ["It is short already.", true, undefined]);
    const { user, assistant } = box.press();
    assert.deepEqual([user.text, assistant.docId, assistant.status], [ASKED, box.doc.id, "streaming"]);
    const done = await box.ended(assistant.id);
    const { messages, changeSets } = box.sessions.get(box.session.id);
    assert.deepEqual(messages.map((m) => m.role), ["user", "assistant", "assistant"], "the request is not written a second time");
    assert.equal(changeSets.find((set) => set.id === done.changeSetId).changes[0].status, "pending", "it is proposed, not done");
    assert.match(JSON.stringify(box.model.calls[1]), new RegExp(ASKED));
    assert.doesNotMatch(JSON.stringify(box.model.calls[1]), /short already/, "the answer that was not wanted is left out");
    assert.equal(done.mayChange, undefined);
  });
  it("is not offered when there is no doubt, or no document", async () => {
    for (const text of ["What day is the meeting?", "Shorten the first paragraph", "Thank you so much"]) assert.equal((await opened({ text })).first.mayChange, undefined, text);
    assert.equal((await setup({ model: saying("Fine.") }).ask(ASKED)).mayChange, undefined);
  });
  it("changes a sheet as a sheet", async () => {
    const box = await opened({ content: budget, answers: ["Food costs 420.", "CELL C3: 500"], text: "Food 500 from now on, bus the same" });
    assert.equal(box.first.mayChange, true);
    const done = await box.ended(box.press().assistant.id);
    const [change] = box.sessions.get(box.session.id).changeSets.find((set) => set.id === done.changeSetId).changes;
    assert.match(JSON.stringify(change), /500/);
  });
  it("is taken once, and every screen sees it go", async () => {
    const box = await opened();
    const { assistant } = box.press();
    assert.equal(box.kept(box.first.id).mayChange, undefined);
    assert.ok(box.events.some((e) => e.type === "message" && e.message.id === box.first.id && e.message.status === "done" && !e.message.mayChange));
    refused(() => box.press(), "busy");
    await box.ended(assistant.id);
    refused(() => box.press());
    assert.equal(box.sessions.get(box.session.id).messages.length, 3);
  });
  it("ends with the next message, with the document, and with this start of Cocoon", async () => {
    const later = await opened();
    await later.ask("What day is the meeting?");
    assert.equal(later.kept(later.first.id).mayChange, undefined);
    refused(() => later.press());
    const second = await later.ask("Even out the last lines", { docId: later.doc.id });
    refused(() => later.press());
    const again = await later.ended(later.engine.retry(later.first.id, device).assistant.id);
    assert.deepEqual([second.mayChange, again.mayChange, later.kept(second.id).mayChange], [true, undefined, undefined], "only the last answer has it");
    const closed = await opened();
    closed.docs.close(closed.doc.id, closed.session.id);
    assert.equal(closed.kept(closed.first.id).mayChange, undefined);
    refused(() => closed.press());
    const { settle } = await load("gateway/sessions/record.js");
    const data = { messages: [{ role: "assistant", status: "done", steps: [], mayChange: true }], approvals: [] };
    assert.equal(settle(data), true);
    assert.equal("mayChange" in data.messages[0], false);
  });
  it("is not offered when the document was closed before the answer ended", async () => {
    const box = await opened({ answers: ["On Monday.", () => (box.docs.close(box.doc.id, box.session.id), "It is short already.")], text: "What day is the meeting?" });
    const { assistant } = box.engine.send(box.session.id, { text: ASKED, docId: box.doc.id }, device);
    assert.equal((await box.ended(assistant.id)).mayChange, undefined);
  });
  it("is offered on an answer that the person stopped, and never on one that failed", async () => {
    const box = setup({ model: { ready: () => true, generate: ({ signal, onDelta }) => new Promise((_, no) => { onDelta("Well, "); signal.addEventListener("abort", () => no(new Error("stopped"))); }), dispose: async () => undefined } });
    const doc = box.start(letter);
    const { assistant } = box.engine.send(box.session.id, { text: ASKED, docId: doc.id }, device);
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual([box.engine.stop(assistant.id).status, box.sessions.getMessage(assistant.id).mayChange], ["stopped", true]);
    assert.equal((await opened({ answers: [() => { throw new Error("broken"); }] })).first.mayChange, undefined);
  });
  it("tries the change again as a change, on its own document", async () => {
    const box = await opened({ answers: ["It is short already.", "REPLACE b1: Hello Marie. See you Monday.", () => { throw new Error("broken"); }, "REPLACE b1: Hello Marie. Monday, then."], more: { docId: undefined } });
    const { assistant } = box.press();
    const done = await box.ended(assistant.id);
    const other = box.start(budget, "Other");
    assert.equal(box.sessions.get(box.session.id).activeDocId, other.id);
    const retried = async () => box.ended(box.engine.retry(assistant.id, device).assistant.id);
    assert.equal((await retried()).status, "failed");
    const again = await retried();
    assert.deepEqual([again.id, again.docId], [done.id, box.doc.id], "also after a try that failed");
    const { messages, changeSets } = box.sessions.get(box.session.id);
    assert.equal(messages.length, 3);
    assert.deepEqual(changeSets.map((set) => set.changes[0].status), ["rejected", "pending"]);
  });
  it("takes no words with it, and no answer of another conversation", async () => {
    const box = await opened();
    refused(() => box.engine.send(box.session.id, { text: "and warmer", changes: box.first.id }, device));
    refused(() => box.engine.send(box.session.id, { text: "", changes: 3 }, device));
    refused(() => box.press("m_other"));
    refused(() => box.engine.send(box.sessions.create({ origin: "desktop" }).id, { text: "", changes: box.first.id }, device));
    assert.equal(box.kept(box.first.id).mayChange, true, "a refusal takes nothing away");
  });
  it("a phone tied to another document cannot take it", async () => {
    const box = await opened();
    const phone = { id: "ph", kind: "phone", scope: { sessionId: box.session.id, docId: box.start(budget, "Other").id, canEdit: true, canApprove: false } };
    refused(() => box.press(box.first.id, phone), "not_allowed");
    assert.equal(box.kept(box.first.id).mayChange, true);
  });
});

it("a work wanted in a third language is not ordered in English or in French as well", async () => {
  const model = saying("Subject: Viernes\n\nHola Luc, nos vemos el viernes.");
  const { ask } = setup({ model });
  await ask("Write an email to Luc in Spanish: see you on Friday");
  await ask("Écris un courriel à Luc en espagnol pour vendredi");
  await ask("Write an email to Luc: see you on Friday");
  const [english, french, usual] = model.calls.map((call) => call.system);
  assert.match(english, /except what is asked for in another language/);
  assert.match(french, /sauf ce qui est demandé dans une autre langue/);
  assert.match(usual, /^Write in English\.$/m);
});
