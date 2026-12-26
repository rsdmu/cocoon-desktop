import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { device, p, saying, setup } from "./_box.mjs";

const LINE = "____________";
const text = (...lines) => ({ kind: "text", blocks: lines.map((line, i) => (Array.isArray(line) ? { id: `b${i}`, type: "table", headers: line[0], rows: line.slice(1), author: "source" } : p(`b${i}`, line))) });
const FORM = text("Permit to use the hall", `Name: ${LINE}  Phone: ${LINE}`, [["Email", ""], ["Allergies", ""]], [[`Town: ${LINE}`, `Province: ${LINE}`]], `Signature: ${LINE}`);
const ME = text("Name: Nadia Fortin", "Phone: 418 555-0123", "Email: nadia@example.org", "Address: 8 Pine Road, Lévis, QC G6V 2B3");
const file = (name) => ({ kind: "file", path: `/ok/${name}`, name });
const both = { attachments: [file("permit.docx"), file("me.docx")] };
const opened = { "/ok/permit.docx": FORM, "/ok/me.docx": ME, "/ok/letter.docx": text("Dear Omar,", "The hall is open."), "/ok/other.docx": text("Phone: 418 555-0199") };
const box = (more = {}) => setup({ model: { ...saying("A written answer."), ...more }, opened, texts: Object.fromEntries(Object.keys(opened).map((name) => [name, "The words of the file."])) });
const changes = ({ docs }, m) => docs.changeSets(m.docId).find((set) => set.id === m.changeSetId)?.changes ?? [];
const said = (work, m) => changes(work, m).map(({ before, after }) => [before, after]);
const words = ({ docs }, id) => docs.get(id).content.blocks.map((block) => (block.type === "table" ? [block.headers, ...block.rows] : block.runs.map((run) => run.text).join("")));

describe("a form", () => {
  it("is filled with what the file says, each answer with its place, and needs no model", async () => {
    const work = box({ ready: () => false });
    const m = await work.ask("Fill in this form with me.docx", both);
    assert.equal(m.status, "done");
    assert.deepEqual(said(work, m), [
      [`Name: ${LINE}  Phone: ${LINE}`, "Name: Nadia Fortin  Phone: 418 555-0123"],
      ["Email |", "Email | nadia@example.org"],
      [`Town: ${LINE} | Province: ${LINE}`, "Town: Lévis | Province: QC"],
    ]);
    const place = (n, excerpt) => ({ sourcePath: "/ok/me.docx", fileName: "me.docx", location: `paragraph ${n}`, excerpt });
    assert.deepEqual(changes(work, m).map(({ sources, op }) => [op.op, op.beside, sources]), [
      ["replace_block", undefined, [place(1, "Name: Nadia Fortin"), place(2, "Phone: 418 555-0123")]],
      ["set_table_cells", "Email", [place(3, "Email: nadia@example.org")]],
      ["set_table_cells", undefined, [place(4, "Address: 8 Pine Road, Lévis, QC G6V 2B3"), place(4, "Address: 8 Pine Road, Lévis, QC G6V 2B3")]],
    ]);
    assert.equal(m.text, "I propose 3 changes. Accept or reject them.\n\nI did not find an answer for these, so I left them empty: Allergies.\n\nLeft to you: Signature.");
    assert.deepEqual(m.steps.map((step) => [step.label.en, step.status]), [["Reading me.docx", "done"], ["Reading permit.docx", "done"], [`Looking for the answers of ${work.docs.get(m.docId).title}`, "done"]]);
    work.docs.settle(m.docId, m.changeSetId, { accept: "all" }, "dev");
    assert.deepEqual(words(work, m.docId), ["Permit to use the hall", "Name: Nadia Fortin  Phone: 418 555-0123", [["Email", "nadia@example.org"], ["Allergies", ""]], [["Town: Lévis", "Province: QC"]], `Signature: ${LINE}`]);
  });

  it("nothing is written before a yes, and the file of the form is not touched", async () => {
    const work = box();
    const m = await work.ask("Remplis ce formulaire avec mes informations", both);
    assert.deepEqual(words(work, m.docId)[1], `Name: ${LINE}  Phone: ${LINE}`);
    assert.equal(m.text, "Je propose 3 modifications. Acceptez-les ou refusez-les.\n\nJe n’ai pas trouvé de réponse pour ceci, je l’ai donc laissé vide : Allergies.\n\nÀ remplir par vous : Signature.");
    assert.equal(work.docs.get(m.docId).savedPath ?? null, null);
  });

  it("that is open on the left is filled there, whatever the order of the files", async () => {
    const work = box();
    const doc = work.start(FORM, "Permit");
    const m = await work.ask("Fill in the blanks from this file", { docId: doc.id, attachments: [file("me.docx")] });
    assert.deepEqual([m.docId, changes(work, m).length, work.model.calls.length], [doc.id, 3, 0]);
    const turned = await box().ask("Fill in this form", { attachments: [file("me.docx"), file("permit.docx")] });
    assert.match(turned.text, /^I propose 3 changes/);
  });

  it("alone says what it asks for, and takes the answers from the conversation", async () => {
    const work = box();
    const first = await work.ask("Fill in this form", { attachments: [file("permit.docx")] });
    assert.equal(first.text, "This form asks for: Name, Phone, Email, Allergies, Town, Province. Attach a file that holds the answers, or write them to me, like “Phone: 514 555-0100”.\n\nLeft to you: Signature.");
    assert.equal(first.changeSetId, undefined);
    const second = await work.ask("Phone: 418 555-0123\nMy town is Lévis.");
    assert.deepEqual(said(work, second), [[`Name: ${LINE}  Phone: ${LINE}`, `Name: ${LINE}  Phone: 418 555-0123`], [`Town: ${LINE} | Province: ${LINE}`, `Town: Lévis | Province: ${LINE}`]]);
    assert.deepEqual(changes(work, second).map(({ reason, sources }) => [reason, sources]), [["From your request.", undefined], ["From your request.", undefined]]);
    const third = await work.ask("My name is Nadia Fortin");
    assert.deepEqual(said(work, third)[0], [`Name: ${LINE}  Phone: ${LINE}`, "Name: Nadia Fortin  Phone: 418 555-0123"], "the answer that waits is kept");
    assert.equal(changes(work, third).length, 2);
    assert.equal(work.model.calls.length, 0);
  });

  it("keeps the places of answers that wait when more is added to the same line", async () => {
    const work = box();
    const doc = work.start(text(`Name: ${LINE}  Job: ${LINE}`, `Town: ${LINE}`), "Card");
    await work.ask("Fill in this form", { docId: doc.id, attachments: [file("me.docx")] });
    const m = await work.ask("My job is gardener");
    assert.deepEqual(changes(work, m).map(({ after, sources, reason }) => [after, sources?.length, reason]), [["Name: Nadia Fortin  Job: gardener", 1, "From your request."], ["Town: Lévis", 1, undefined]]);
  });

  it("two files that disagree leave the place empty, and say why", async () => {
    const work = box();
    const m = await work.ask("Fill in this form with these files", { attachments: [...both.attachments, file("other.docx")] });
    assert.match(m.text, /Your files give more than one answer, so I chose none: Phone \(418 555-0123 \/ 418 555-0199\)\./);
    assert.deepEqual(said(work, m)[0], [`Name: ${LINE}  Phone: ${LINE}`, `Name: Nadia Fortin  Phone: ${LINE}`]);
  });

  it("says whom an empty place is about, and what was told that has no place", async () => {
    const work = box();
    const doc = work.start(text(`Name: ${LINE}`, `Phone: ${LINE}`, `Emergency contact: ${LINE}`, `Phone: ${LINE}`), "Card");
    const m = await work.ask("Fill in this form, my wife's phone is 418 555-0177", { docId: doc.id, attachments: [file("me.docx")] });
    assert.equal(m.text, "I propose 2 changes. Accept or reject them.\n\nI found no place in this form for: wife's phone (418 555-0177).\n\nI did not find an answer for these, so I left them empty: Emergency contact, Phone (Emergency contact).");
  });

  it("an answer that is written in another way was used", async () => {
    const work = box();
    const doc = work.start(text(`First name: ${LINE}  Last name: ${LINE}`, `Date of birth (YYYY-MM-DD): ${LINE}`), "Card");
    const m = await work.ask("My name is Nadia Fortin and my date of birth is 3 May 1980", { docId: doc.id });
    assert.deepEqual([m.text, changes(work, m).map(({ after }) => after)], ["I propose 2 changes. Accept or reject them.", ["First name: Nadia  Last name: Fortin", "Date of birth (YYYY-MM-DD): 1980-05-03"]]);
  });

  it("the word of the person comes before the files", async () => {
    const work = box();
    const m = await work.ask("Fill in this form with me.docx, my phone is 418 555-0150", both);
    assert.equal(said(work, m)[0][1], "Name: Nadia Fortin  Phone: 418 555-0150");
    assert.deepEqual([changes(work, m)[0].reason, changes(work, m)[0].sources.length], ["From your request.", 1]);
  });

  it("is an ordinary request when no file has blanks, or when more is asked, and no form is opened for nothing", async () => {
    for (const [request, files] of [["Fill in this form", ["letter.docx", "me.docx"]], ["Fill in this form and send it to Omar", ["permit.docx", "me.docx"]], ["What does this form ask?", ["permit.docx"]]]) {
      const work = box();
      const m = await work.ask(request, { attachments: files.map(file) });
      assert.equal(m.steps.some((step) => /Looking for the answers/.test(step.label.en)), false, request);
      const steps = m.steps.map((step) => step.label.en);
      assert.equal(new Set(steps).size, steps.length, request);
      assert.ok(work.model.calls.length > 0, request);
    }
  });

  it("is not opened for a request that tells something it does not ask", async () => {
    const work = box();
    const m = await work.ask("Fill in this form, my car is blue", both);
    assert.deepEqual([m.changeSetId, m.steps.some((step) => /Looking for the answers/.test(step.label.en))], [undefined, false]);
    assert.deepEqual(work.sessions.get(work.session.id).docs, []);
  });

  it("with a file that holds no answer says so, and does not ask for a file", async () => {
    const m = await box().ask("Fill in this form", { attachments: [file("permit.docx"), file("letter.docx")] });
    assert.match(m.text, /^I did not find an answer for these, so I left them empty: Name, Phone, Email/);
  });

  it("an answer in the chat that no blank asks for is an ordinary request", async () => {
    const work = box();
    const doc = work.start(text(`Name: ${LINE}`, `Phone: ${LINE}`), "Card");
    const m = await work.ask("My town is Lévis", { docId: doc.id });
    assert.equal(m.steps.some((step) => /Looking for the answers/.test(step.label.en)), false);
    const plain = work.start(text("Dear Omar,", "My phone is new."), "Letter");
    assert.equal((await work.ask("My phone is 418 555-0123", { docId: plain.id })).steps.some((step) => /Looking for/.test(step.label.en)), false);
  });

  it("words chosen on the page are not the whole form", async () => {
    const work = box();
    const doc = work.start(FORM, "Permit");
    const m = await work.ask("Fill this in", { docId: doc.id, selection: { kind: "text", docId: doc.id, blockId: "b1", start: 0, end: 5, text: "Name:" } });
    assert.equal(m.steps.some((step) => /Looking for the answers/.test(step.label.en)), false);
  });

  it("a cell covered by a merged one is no place to write", async () => {
    const work = box();
    const open = work.files.open;
    work.files.open = async (target) => ({ ...(await open(target)), ...(target.endsWith("permit.docx") ? { halves: { b2: ["0:1"] } } : {}) });
    const m = await work.ask("Fill in this form with me.docx", both);
    assert.equal(changes(work, m).some(({ after }) => after.includes("nadia@")), false);
    assert.deepEqual(work.docs.halves(m.docId), { b2: ["0:1"] });
  });

  it("a phone fills with what was sent to the conversation, and never makes the computer read a file again", async () => {
    const work = box();
    await work.ask("What does this form ask?", both);
    const phone = { ...device, id: "ph", kind: "phone", scope: { sessionId: work.session.id, docId: null, canEdit: true, canApprove: false } };
    const { assistant } = work.engine.send(work.session.id, { text: "Fill in this form with me.docx" }, phone);
    const m = await work.ended(assistant.id);
    assert.equal(m.changeSetId, undefined);
    assert.equal(m.steps.some((step) => /Reading/.test(step.label.en)), false);
  });

  it("a phone paired with one document fills that one, and opens no other", async () => {
    const work = box();
    const doc = work.start(text(`Name: ${LINE}`, `Phone: ${LINE}`), "Card");
    work.files.openUpload = async () => ({ title: "permit.docx", warnings: [], sourcePath: null, sourceSha256: null, content: FORM });
    const { uploadId } = work.docs.putUpload("permit.docx", Buffer.from("x"));
    const phone = { ...device, id: "ph", kind: "phone", scope: { sessionId: work.session.id, docId: doc.id, canEdit: true, canApprove: false } };
    const { assistant } = work.engine.send(work.session.id, { text: "Fill in this form, my name is Nadia Fortin", attachments: [{ kind: "upload", uploadId, name: "permit.docx" }] }, phone);
    const m = await work.ended(assistant.id);
    assert.deepEqual([m.docId, said(work, m)], [doc.id, [[`Name: ${LINE}`, "Name: Nadia Fortin"]]]);
    assert.deepEqual(work.sessions.get(work.session.id).docs.map(({ id }) => id), [doc.id]);
  });

  it("blanks without a word beside them are left alone, and it is said", async () => {
    const work = box();
    const doc = work.start(text("Dear Omar.", LINE, LINE), "Card");
    const m = await work.ask("Fill in the blanks with me.docx", { docId: doc.id, attachments: [file("me.docx")] });
    assert.equal(m.text, "This form does not say what its blanks are for, so I filled in none.");
  });
});
