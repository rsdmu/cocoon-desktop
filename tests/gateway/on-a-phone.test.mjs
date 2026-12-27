import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { device, google, letter, mail, next, saying, setup } from "./_box.mjs";
import { load } from "./_dist.mjs";

const { createEventHub } = await load("gateway/http/sse.js");
const { allows, phoneScope } = await load("gateway/devices/scopes.js");

/** What comes live, with the real engine, to phones paired with one document each. Nothing is read again. */
function phones({ bus, sessions, session }, docs) {
  const hub = createEventHub({ bus, sessions, devices: { allows, seen: () => undefined, authenticate: () => true } });
  const streams = docs.map((docId, i) => {
    const events = [];
    const res = { writableLength: 0, socket: null, writeHead() {}, on() {}, end() {}, destroy() {}, write: (line) => events.push(JSON.parse(line.slice(6))) };
    hub.add(res, { ...device, id: `phone_${i}`, kind: "phone", scope: phoneScope(session.id, docId) }, "t");
    return events;
  });
  return { streams, close: () => hub.close() };
}
const ofAnswers = (events) => events.filter((e) => ["message", "delta", "step", "approval", "changes"].includes(e.type));

/** The answer as a screen puts it together from what came. */
function shown(events) {
  let text = null;
  const steps = new Map();
  for (const e of events) {
    if (e.type === "message" && e.message.role === "assistant") {
      text = e.message.text;
      for (const step of e.message.steps) steps.set(step.id, step);
    } else if (e.type === "delta") {
      assert.equal(e.offset, text?.length, "no word is missing before this one");
      text += e.text;
    } else if (e.type === "step") steps.set(e.step.id, e.step);
  }
  return { text, steps: [...steps.values()] };
}

describe("a phone paired with one document, while the computer asks", () => {
  for (const [locale, text, ready] of [["en", "Send this email", /The email to marie@example\.org .*ready/], ["fr", "Envoyez ce courriel", /courriel .*marie@example\.org .*prêt/]]) {
    for (const answer of [true, false]) {
      it(`the question before an email leaves arrives at once, then its ${answer ? "yes" : "no"} (${locale})`, async () => {
        const box = setup({ connectors: [google()], values: { locale } });
        const [email, other] = [box.start(mail()), box.start(letter)];
        const { streams: [own, another], close } = phones(box, [email.id, other.id]);
        const { assistant } = box.engine.send(box.session.id, { text, docId: email.id }, device);
        const { approval } = await next(box.bus, (e) => e.type === "approval");
        await new Promise((resolve) => setTimeout(resolve, 5));

        const card = own.findIndex((e) => e.type === "approval");
        assert.deepEqual([own[card]?.approval.id, own[card]?.approval.status], [approval.id, "pending"]);
        assert.ok(own.slice(0, card).some((e) => e.type === "message" && e.message.id === assistant.id), "the answer that holds the card came before it");
        assert.match(shown(own).text, ready);
        assert.deepEqual(shown(own).steps.map((step) => [step.kind, step.status]), [["approval", "waiting"]]);
        assert.deepEqual(ofAnswers(another), [], "the other document's phone hears nothing of it");

        const end = box.ended(assistant.id);
        box.approvals.decide(approval.id, answer);
        const kept = await end;
        assert.deepEqual(own.filter((e) => e.type === "approval").map((e) => e.approval.status), answer ? ["pending", "approved", "done"] : ["pending", "denied"]);
        assert.equal(shown(own).text, kept.text);
        assert.deepEqual(shown(own).steps, kept.steps);
        assert.deepEqual(ofAnswers(another), []);
        close();
      });
    }
  }

  it("the question before a file leaves too", async () => {
    const box = setup({ connectors: [google()] });
    const [email, text] = [box.start(mail()), box.start(letter)];
    const { streams: [another, own], close } = phones(box, [email.id, text.id]);
    box.engine.send(box.session.id, { text: "Upload this to Drive", docId: text.id }, device);
    const { approval } = await next(box.bus, (e) => e.type === "approval");
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.deepEqual(own.filter((e) => e.type === "approval").map((e) => e.approval.id), [approval.id]);
    assert.deepEqual(ofAnswers(another), []);
    close();
  });

  it("an answer is shown from the moment it is about the document, not at its end", async () => {
    const box = setup({ model: saying("REPLACE b1: Hello Marie. See you Monday.", "REPLACE b2: The office is closed.") });
    const [text, email] = [box.start(letter), box.start(mail())];
    const { streams: [own, another], close } = phones(box, [text.id, email.id]);
    for (const request of ["Shorten the first paragraph", "Shorten the second paragraph", "Undo that"]) {
      own.length = 0;
      const kept = await box.ask(request, { docId: text.id });
      assert.equal(kept.docId, text.id, request);
      assert.equal(own.find((e) => e.type === "message" && e.message.role === "assistant")?.message.status, "streaming", request);
      assert.equal(shown(own).text, kept.text, request);
    }
    assert.deepEqual(ofAnswers(another), []);
    close();
  });

  it("what was asked on the computer comes with the answer, once, and before it", async () => {
    const box = setup({ model: saying("REPLACE b1: Hello Marie. See you Monday.") });
    const [text, email] = [box.start(letter), box.start(mail())];
    const { streams: [own, another], close } = phones(box, [text.id, email.id]);
    const attachments = [{ kind: "doc", docId: text.id, name: "Work" }];
    for (const request of ["Shorten the first paragraph", "Shorten the second paragraph"]) {
      own.length = 0;
      await box.ask(request, { docId: text.id, attachments });
      assert.deepEqual(own.filter((e) => e.type === "message").map((e) => (e.message.role === "user" ? e.message.text : e.message.status)).filter((one, i, all) => one !== all[i - 1]), [request, "streaming", "done"]);
    }
    // Its own requests come by themselves, once.
    own.length = 0;
    const { assistant } = box.engine.send(box.session.id, { text: "Shorten the first paragraph" }, { ...device, id: "phone_0", kind: "phone", scope: phoneScope(box.session.id, text.id) });
    await box.ended(assistant.id);
    assert.equal(own.filter((e) => e.type === "message" && e.message.role === "user").length, 1);
    assert.deepEqual(ofAnswers(another), []);
    close();
  });

  it("an answer about no document stays on the computer", async () => {
    const box = setup({ model: saying("Ottawa.") });
    const text = box.start(letter);
    const { streams: [own], close } = phones(box, [text.id]);
    assert.equal((await box.ask("What is the capital of Canada?")).docId, undefined);
    assert.deepEqual(ofAnswers(own), []);
    close();
  });
});
