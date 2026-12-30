// PDF forms: what the assistant puts in their fields, then the same with real files and the real adapter.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { before, describe, it } from "node:test";
import { applyDocOps, pagesNow, putBack } from "../../packages/shared/dist/index.js";
import { device, google, next, p, root, saying, setup } from "./_box.mjs";
import { load, repoRoot } from "./_dist.mjs";

const { factsIn } = await load("gateway/engine/form/facts.js");
const { read } = await load("gateway/engine/compare/pieces.js");
const { docSource } = await load("gateway/engine/material.js");
const { fitting } = await load("gateway/engine/form/pdf.js");
const { createVault } = await load("gateway/vault.js");
const { createFiles } = await load("services/files/index.js");
const { createOffice } = await load("services/files/office.js");
const { AdapterBridge } = await load("adapterBridge.js");
const { resolveRuntimePaths } = await load("runtimePaths.js");
const { LocalBackupManager } = await load("localBackup.js");
const { PermissionStore } = await load("permissions.js");

const field = (label, more = {}) => ({ id: `${more.part ?? ""}.${label}`, page: 1, box: [0.1, 0.1, 0.2, 0.02], label, type: "text", value: "", ...more });
const pdf = (...fields) => ({ kind: "source", mime: "application/pdf", pages: [{ number: 1, text: fields.map((one) => one.label).join("\n"), ocr: false }], fields });
const text = (...lines) => ({ kind: "text", blocks: lines.map((line, i) => p(`b${i}`, line)) });
const ME = text("Name: Nadia Fortin", "Phone: 418 555-0123", "Email: nadia@example.org", "Address: 8 Pine Road, Lévis, QC G6V 2B3", "Emergency contact: Omar Haddad", "Emergency phone: 418 555-0177");
const file = (name) => ({ kind: "file", path: `/ok/${name}`, name });
const box = (form, me = ME) => setup({ model: { ...saying("A written answer."), ready: () => false }, opened: { "/ok/club.pdf": form, "/ok/me.docx": me } });
const asked = async (form, request = "Fill in this form with me.docx", me = ME) => {
  const work = box(form, me);
  const doc = await openIn(work, form);
  const m = await work.ask(request, { docId: doc.id, attachments: [file("me.docx")] });
  const changes = work.docs.changeSets(doc.id).find((set) => set.id === m.changeSetId)?.changes ?? [];
  return { work, doc, m, changes, said: changes.map(({ after }) => after), notes: m.text.split("\n\n").slice(changes.length ? 1 : 0) };
};
async function openIn(work, content) {
  work.files.openUpload = async () => ({ title: "club", content, warnings: [], sourcePath: null, sourceSha256: "" });
  return work.docs.open(work.session.id, { uploadId: work.docs.putUpload("club.pdf", Buffer.from("%PDF")).uploadId });
}

describe("a PDF form", () => {
  const contact = { part: "Emergency contact" };
  const club = () => pdf(
    field("Full name"), field("Phone", { most: 10 }), field("Town"), field("Province", { type: "choice", options: ["Ontario", "Québec"] }), field("Postal code", { most: 6 }),
    field("Newsletter", { type: "check" }), field("Name", contact), field("Phone", contact), field("Member already?", { type: "choice", options: ["Yes", "No"], boxes: [[0, 0, 0.1, 0.1], [0.2, 0, 0.1, 0.1]] }),
    field("Signature", { type: "signature" }), field("Date"), field("Received by", { part: "For office use only" }), field("File number", { value: "A-12", locked: true }),
  );

  it("is filled field by field, each answer with its place, as its field takes it", async () => {
    const { work, doc, m, changes, said, notes } = await asked(club());
    assert.deepEqual(said, ["Full name | Nadia Fortin", "Phone | 4185550123", "Town | Lévis", "Province | Québec", "Postal code | G6V2B3", "Name (Emergency contact) | Omar Haddad", "Phone (Emergency contact) | 418 555-0177"]);
    assert.deepEqual(changes.map(({ op }) => op.op), Array(7).fill("set_fields"));
    assert.deepEqual(changes[1].sources, [{ sourcePath: "/ok/me.docx", fileName: "me.docx", location: "paragraph 2", excerpt: "Phone: 418 555-0123" }]);
    assert.deepEqual(notes, ["Left to you: Newsletter, Member already?, Signature, Date."]);
    assert.ok(work.docs.get(doc.id).content.fields.every((one) => one.was === undefined), "nothing is written before a yes");
    work.docs.settle(doc.id, m.changeSetId, { accept: "all" }, device.id);
    const now = work.docs.get(doc.id).content.fields;
    assert.deepEqual(now.filter((one) => one.was !== undefined).length, 7);
    assert.deepEqual(now.filter((one) => ["check", "signature"].includes(one.type) || one.boxes || one.locked).map((one) => one.value), ["", "", "", "A-12"]);
  });

  it("names a wide box without words as the narrow one before it", async () => {
    const at = (x, width) => ({ box: [x, 0.3, width, 0.02] });
    const boat = pdf(field("Name", { box: [0.05, 0.25, 0.3, 0.02] }), field("Address", at(0.09, 0.1)), field("", { ...at(0.2, 0.38), id: "wide" }), field("City", at(0.6, 0.1)));
    const { changes, said, notes } = await asked(boat);
    assert.deepEqual([...said].sort(), ["Address | 8 Pine Road", "City | Lévis", "Name | Nadia Fortin"]);
    assert.deepEqual([changes.find(({ after }) => after.startsWith("Address")).op.fields[0].id, notes], ["wide", []]);
  });

  it("takes what is said in words, and keeps the answers that wait", async () => {
    const work = box(club());
    const first = await openIn(work, club());
    const m = await work.ask("My phone is 418 555-0100", { docId: first.id });
    const [change] = work.docs.changeSets(first.id).at(-1).changes;
    assert.deepEqual([change.after, change.reason, m.status], ["Phone | 4185550100", "From your request.", "done"]);
    const second = await work.ask("My town is Laval", { docId: first.id });
    assert.deepEqual(work.docs.changeSets(first.id).find((set) => set.id === second.changeSetId).changes.map(({ after }) => after), ["Phone | 4185550100", "Town | Laval"], "the answer that waits is kept");
  });

  it("does not ask again for what is answered, and says whom the next lines are about", async () => {
    const filled = pdf(field("Full name", { value: "Nadia Fortin" }), field("Phone"), field("Dog walker", { value: "Sam Lee" }), field("Phone", { id: "walker" }), field("Email"), field("Town"));
    const { said, notes } = await asked(filled);
    assert.deepEqual(said, ["Phone | 418 555-0123"]);
    assert.match(notes[0], /Phone \(Dog walker\), Email \(Dog walker\)/);
    const others = pdf(field("Dog walker", { value: "Sam Lee" }), field("Phone", { part: "Member" }), field("Lodge", { value: "no", part: "Member" }), field("Email", { part: "Member" }), field("Job", { locked: true, part: "Member" }), field("Parent", { type: "signature" }));
    const again = await asked(others);
    assert.deepEqual(again.said, ["Phone | 418 555-0123", "Email | nadia@example.org"], "a new title is about the person again, and « no » names nobody");
    assert.deepEqual(again.notes, ["Left to you: Parent."]);
  });

  it("says which answers do not fit, instead of cutting them", async () => {
    const { said, notes } = await asked(pdf(field("Full name", { most: 5 }), field("Email"), field("Town", { type: "choice", options: ["Laval", "Longueuil"] })));
    assert.deepEqual(said, ["Email | nadia@example.org"]);
    assert.deepEqual(notes, ["These answers do not fit in their field, so I left it empty: Full name (Nadia Fortin), Town (Lévis)."]);
  });

  it("filled in earlier gives its answers to another form", async () => {
    const old = pdf(field("Child's name", { value: "Zoé Fortin" }), field("Phone", { value: "418 555-0144", part: "Mother" }), field("Name", { value: "Nadia Fortin", part: "Mother" }), field("Consent", { type: "check", value: "on" }));
    const facts = factsIn(old, { sourcePath: "/ok/old.pdf", fileName: "old.pdf" }, "en");
    assert.deepEqual(facts.map(({ key, role, value, source }) => [key, role, value, source.location]), [["name", "child", "Zoé Fortin", "page 1"], ["phone", "mother", "418 555-0144", "page 1"], ["name", "mother", "Nadia Fortin", "page 1"]]);
    const { said } = await asked(pdf(field("Name", { part: "Mother" }), field("Phone", { part: "Mother" }), field("Name", { part: "Child", id: "c" })), "Fill in this form with me.docx", old);
    assert.deepEqual(said, ["Name (Mother) | Nadia Fortin", "Phone (Mother) | 418 555-0144", "Name (Child) | Zoé Fortin"]);
  });
});

describe("an answer in a field", () => {
  const choice = (...options) => ({ type: "choice", options });
  it("is one of its choices, or no longer than it holds", () => {
    for (const [one, key, value, wanted] of [
      [choice("ON", "QC"), "province", "Québec", "QC"], [choice("ON - Ontario", "QC - Québec"), "province", "Quebec", "QC - Québec"], [choice("Ontario"), "province", "Québec", null],
      [choice("Colombie-Britannique"), "province", "BC", "Colombie-Britannique"], [choice("small", "large"), "size", "Large", "large"], [choice("Yes", "No"), "province", "Peru", null], [choice("", "QC"), "province", "Québec", "QC"],
      [{ type: "text", most: 2 }, "province", "Québec", "QC"], [{ type: "text", most: 10 }, "phone", "(418) 555-0123", "4185550123"], [{ type: "text", most: 10 }, "phone", "418 555-0123 ext. 4", null],
      [{ type: "text", most: 6 }, "postal code", "G6V 2B3", "G6V2B3"], [{ type: "text", most: 7 }, "name", "Jean-Luc", null], [{ type: "text" }, "name", "Jean-Luc", "Jean-Luc"], [{ type: "text", most: 12 }, "phone", "418 555-0123", "418 555-0123"],
      [{ type: "text", label: "Born", most: 8 }, "birth date", "3 May 1980", null], [{ type: "text", label: "Born", most: 10 }, "birth date", "3 September 1980", "1980-09-03"], [{ type: "text", label: "Arrival", most: 10 }, "arrival", "3 September 2020", "2020-09-03"],
    ]) assert.equal(fitting({ box: [0, 0, 1, 0.02], ...one }, key, value), wanted, `${value} in ${JSON.stringify(one)}`);
  });
});

describe("the words of a form as it stands", () => {
  const page = (words, ...fields) => ({ kind: "source", mime: "application/pdf", pages: [{ number: 1, text: words, ocr: false }, { number: 2, text: "End", ocr: false }], fields });
  const now = (content, ...values) => pagesNow(applyDocOps(content, values.map(([id, value]) => ({ op: "set_fields", fields: [{ id, value }] })))).map((one) => one.text);
  it("hold the new answer in the place of the one before, else under the page", () => {
    const form = page("Phone | Town\n418 555-0123 | Lévis", field("Phone", { id: "p", value: "418 555-0123" }), field("Town", { id: "t", value: "Lévis" }), field("Email", { id: "e", page: 2 }));
    assert.deepEqual(now(form), ["Phone | Town\n418 555-0123 | Lévis", "End"]);
    assert.deepEqual(now(form, ["p", "418 555-0100"], ["e", "nadia@example.org"]), ["Phone | Town\n418 555-0100 | Lévis", "End\nEmail: nadia@example.org"]);
    assert.deepEqual(now(form, ["p", ""]), ["Phone | Town\n | Lévis", "End"]);
    const short = page("Question 5\nLévis library", field("Age", { id: "a", value: "5" }), field("Town", { id: "t" }));
    assert.equal(now(short, ["a", "6"], ["t", "Lévis"])[0], "Question 5\nLévis library\nAge: 6\nTown: Lévis", "words of the form that look like the answer stay");
    const twice = page("418 555-0123 | 418 555-0123", field("Home", { id: "a", value: "418 555-0123" }), field("Work", { id: "b", value: "418 555-0123" }));
    assert.equal(now(twice, ["b", "418 555-0199"])[0], "418 555-0123 | 418 555-0123\nWork: 418 555-0199");
  });
  it("say what is ticked and chosen, and the letters that the page does not draw", () => {
    const form = page("Nguyn", field("Name", { value: "Nguyễn" }), field("I agree", { type: "check", value: "on" }), field("Photos", { type: "check" }), field("Member", { type: "choice", options: ["Yes", "No"], boxes: [[0, 0, 1, 1], [0, 0, 1, 1]], value: "No" }), field("Seal", { type: "signature" }));
    assert.equal(now(form)[0], "Nguyn\nName: Nguyễn\n☒ I agree\nMember: No");
  });
  it("are what the assistant reads and what is compared", () => {
    const form = page("Name | Town", field("Town", { id: "t" }), field("I agree", { type: "check", value: "on" }));
    const content = applyDocOps(form, [{ op: "set_fields", fields: [{ id: "t", value: "Lévis" }] }]);
    assert.match(docSource({ id: "d", title: "Form", content }, "en").passages.map((one) => one.text).join("\n"), /Town: Lévis/);
    assert.match(JSON.stringify(read([content])), /Town: Lévis/);
  });
  it("an earlier copy of the form is told as what was written in this one", () => {
    const form = page("x", field("a", { id: "a", value: "1" }), field("b", { id: "b" }));
    const typed = applyDocOps(form, [{ op: "set_fields", fields: [{ id: "a", value: "2" }, { id: "b", value: "3" }] }]);
    const earlier = page("x", field("a", { id: "a", value: "1" }), field("b", { id: "b", value: "9" }));
    assert.deepEqual(putBack(typed, earlier).fields.map(({ value, was }) => [value, was]), [["1", undefined], ["9", ""]]);
  });
});

const MAKE = `
import sys
sys.path.insert(0, sys.argv[1])
from pathlib import Path
from pdf_forms import FormMaker
def form():
    m = FormMaker().say(50, 40, "Swimming club", 20).say(50, 80, "Member", 15)
    m.say(50, 105, "Full name").text("name", 50, 109).say(300, 105, "Phone").text("phone", 300, 109, 120, most=10)
    m.say(50, 145, "Town").text("town", 50, 149).say(300, 145, "Province").choice("prov", 300, 149, [("ON", "Ontario"), ("QC", "Quebec")])
    m.say(50, 200, "Emergency contact", 15).say(50, 220, "The person we call first").say(50, 245, "Name").text("name2", 50, 249).say(300, 245, "Phone").text("phone2", 300, 249, 120)
    return m.check("news", 50, 290).say(68, 300, "Send me the newsletter").say(50, 340, "Signature").signature("sign", 50, 344)
out = Path(sys.argv[2])
form().save(out / "club.pdf")
form().signature("seal", 300, 344, signed=True).save(out / "signed.pdf")
FormMaker().say(50, 100, "Pool rules").save(out / "rules.pdf")
FormMaker().say(50, 40, "Holiday request of the club").say(50, 100, "Notes").text("notes", 50, 104, 200, 60, flags=1 << 12, value="One Two").say(50, 200, "Province").choice("prov", 50, 204, [("ON", "Ontario"), ("QC", "Quebec")]).save(out / "notes.pdf")
`;

describe("a real PDF form", () => {
  let folder, make;
  before(() => {
    folder = path.join(fs.realpathSync(root), "real");
    fs.mkdirSync(folder, { recursive: true });
    const paths = resolveRuntimePaths(path.join(folder, "data"));
    const made = spawnSync(paths.pythonBin, ["-c", MAKE, path.join(repoRoot, "tests"), folder], { encoding: "utf8" });
    assert.equal(made.status, 0, made.stderr);
    make = (more = {}) => {
      const work = setup({ allowed: folder, model: { ...saying("A written answer."), ready: () => false }, ...more });
      const dataDir = path.join(folder, `data${Math.random()}`);
      const permissions = new PermissionStore(dataDir, []);
      permissions.grantPath(folder, "directory");
      const vault = createVault({ dir: path.join(dataDir, "vault"), keeper: { masterKey: () => Buffer.alloc(32, 7) } });
      Object.assign(work.files, createFiles({
        bridge: new AdapterBridge(paths), permissions, backups: new LocalBackupManager(dataDir, vault), settings: { get: () => ({ locale: "en", keepHistoryDays: 90, letterhead: { name: "", signature: "" } }) },
        grants: { assert: (one, mode) => permissions.assertPathAllowed(one, mode), saveFolder: () => folder }, host: { abilities: () => ({ pdf: false }) }, vault, dataDir,
      }));
      return work;
    };
  });
  const held = (doc) => Object.fromEntries(doc.content.fields.filter((one) => one.value).map((one) => [one.id, one.value]));
  const type = (work, doc, id, value) => work.docs.apply(doc.id, work.docs.get(doc.id).revision, [{ op: "set_fields", fields: [{ id, value }] }], { deviceId: "dev", author: "user" });

  it("goes to the Drive with its answers, and not as it was opened", async () => {
    const work = make({ connectors: [google()] });
    const form = path.join(folder, "club.pdf");
    const doc = await work.docs.open(work.session.id, { path: form });
    type(work, doc, doc.content.fields[0].id, "Nadia Fortin");
    const { assistant } = work.engine.send(work.session.id, { text: "Upload this to Drive", docId: doc.id }, device);
    const { approval } = await next(work.bus, (e) => e.type === "approval");
    const end = work.ended(assistant.id);
    work.approvals.decide(approval.id, true);
    await end;
    const [{ payload }] = work.acted;
    assert.deepEqual([payload.name, payload.mimeType], ["club.pdf", "application/pdf"]);
    const sent = path.join(folder, "sent.pdf");
    fs.writeFileSync(sent, Buffer.from(payload.contentBase64, "base64"));
    assert.deepEqual(held(await work.docs.open(work.session.id, { path: sent })), { [doc.content.fields[0].id]: "Nadia Fortin" });
  });
  it("opens with its fields, is filled, and the saved copy holds the answers; the file is untouched", async () => {
    const work = make();
    const form = path.join(folder, "club.pdf");
    const was = fs.readFileSync(form);
    fs.writeFileSync(path.join(folder, "me.txt"), "Name: Nadia Fortin\nPhone: 418 555-0123\nTown: Lévis\nEmergency contact: Omar Haddad");
    const m = await work.ask("Fill in this form with me.txt", { attachments: [{ kind: "file", path: form, name: "club.pdf" }, { kind: "file", path: path.join(folder, "me.txt"), name: "me.txt" }] });
    const doc = work.docs.get(m.docId);
    assert.deepEqual(doc.content.fields.map(({ label, part, type: kind }) => [label, part, kind]), [
      ["Full name", "Member", "text"], ["Phone", "Member", "text"], ["Town", "Member", "text"], ["Province", "Member", "choice"], ["Name", "Emergency contact", "text"], ["Phone", "Emergency contact", "text"],
      ["Send me the newsletter", "Emergency contact", "check"], ["Signature", "Emergency contact", "signature"],
    ]);
    work.docs.settle(m.docId, m.changeSetId, { accept: "all" }, device.id);
    type(work, doc, "news", "on");
    const { receipt } = await work.docs.save(m.docId, { format: "pdf", mode: "copy" });
    const wanted = { name: "Nadia Fortin", phone: "4185550123", town: "Lévis", name2: "Omar Haddad", news: "on" };
    assert.deepEqual(held(await work.docs.open(work.session.id, { path: receipt.targetPath })), wanted);
    assert.deepEqual(fs.readFileSync(form), was);
    const { bytes, fileName, warnings } = await work.docs.download(m.docId, "pdf", false);
    assert.deepEqual([bytes.subarray(0, 5).toString(), fileName, warnings], ["%PDF-", "club.pdf", []]);
    const word = (await work.docs.download(m.docId, "txt", false)).bytes.toString();
    assert.match(word, /Full name: Nadia Fortin/);
    assert.match(word, /☒ Send me the newsletter/);
  });

  it("without a change, is given back as it came", async () => {
    const work = make();
    for (const name of ["club.pdf", "rules.pdf", "signed.pdf"]) {
      const doc = await work.docs.open(work.session.id, { path: path.join(folder, name) });
      assert.deepEqual((await work.docs.download(doc.id, "pdf", false)).bytes, fs.readFileSync(path.join(folder, name)), name);
    }
  });

  it("saved over twice, and brought back to the first of the two, holds what that one held", async () => {
    const work = make();
    const own = path.join(folder, "own.pdf");
    fs.copyFileSync(path.join(folder, "club.pdf"), own);
    const doc = await work.docs.open(work.session.id, { path: own });
    type(work, doc, "name", "Nadia");
    type(work, doc, "town", "Lévis");
    await work.docs.save(doc.id, { format: "pdf", mode: "overwrite" });
    type(work, doc, "name", "Omar");
    type(work, doc, "town", "");
    await work.docs.save(doc.id, { format: "pdf", mode: "overwrite" });
    const last = work.docs.history(doc.id).find((entry) => entry.kind === "file");
    const back = await work.docs.restore(doc.id, last.id);
    assert.deepEqual(held(back), { name: "Nadia", town: "Lévis" });
    type(work, doc, "phone", "4185550123");
    await work.docs.save(doc.id, { format: "pdf", mode: "overwrite" });
    assert.deepEqual(held(await make().files.open(own)), { name: "Nadia", town: "Lévis", phone: "4185550123" });
  });

  it("that is signed can be read, and says why it is not filled", async () => {
    const work = make();
    const doc = await work.docs.open(work.session.id, { path: path.join(folder, "signed.pdf") });
    assert.equal(doc.content.fields, undefined);
    assert.match(doc.warnings.map((one) => one.en).join(), /signed. A change would cancel the signature/);
  });

  const filling = (json) => createOffice({ runPythonAdapter: async (_id, command, { path: target }) => {
    if (command === "pdf_form_write") fs.writeFileSync(target, "%PDF");
    return command === "pdf_form_write" ? { ok: !json.error, json } : { ok: true, json: { ok: true, result: {} } };
  } }, { root: folder, withFolder: (work) => work(folder) }).fillPdf(Buffer.from("%PDF"), { name: "Nguyễn" });

  it("holds the lines one typed, and a list put back to empty", async () => {
    const work = make();
    const own = path.join(folder, "lines.pdf");
    fs.copyFileSync(path.join(folder, "notes.pdf"), own);
    const doc = await work.docs.open(work.session.id, { path: own });
    type(work, doc, "notes", "One\nTwo");
    type(work, doc, "prov", "Quebec");
    await work.docs.save(doc.id, { format: "pdf", mode: "overwrite" });
    const next = make();
    const again = await next.docs.open(next.session.id, { path: own });
    assert.deepEqual(held(again), { notes: "One\nTwo", prov: "Quebec" });
    type(next, again, "prov", "");
    await next.docs.save(again.id, { format: "pdf", mode: "overwrite" });
    assert.deepEqual(held(await make().files.open(own)), { notes: "One\nTwo" });
  });

  it("tells of the answers that do not show in full", async () => {
    const { bytes, warnings } = await filling({ ok: true, result: { undrawn: ["Full name"] } });
    assert.equal(bytes.toString(), "%PDF");
    assert.deepEqual(warnings.map((one) => /: Full name\./.test(one.en) && /: Full name\./.test(one.fr)), [true]);
  });

  it("names the answer that it could not take, and writes nothing", async () => {
    const named = (e) => e.code === "unsupported" && /in “Town”/.test(e.words.en) && /dans « Town »/.test(e.words.fr);
    await assert.rejects(filling({ ok: false, error: { code: "PdfFormError", message: "The field « Town » could not be filled with « x »." } }), named);
    // An emoji is taken on some computers, and not on others.
    const work = make();
    const doc = await work.docs.open(work.session.id, { path: path.join(folder, "club.pdf") });
    type(work, doc, "town", "Lévis 😀");
    const out = await work.docs.download(doc.id, "pdf", false).catch((error) => error);
    if (out instanceof Error) assert.ok(named(out), out.message);
    else {
      fs.writeFileSync(path.join(folder, "emoji.pdf"), out.bytes);
      assert.deepEqual(held(await make().files.open(path.join(folder, "emoji.pdf"))), { town: "Lévis 😀" });
    }
  });
});
