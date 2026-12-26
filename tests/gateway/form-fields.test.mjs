// The fields of a PDF form: the only thing of a source that can be written.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyDocOps, describeOp, DocOpError, opsConflict, opTarget, parseContent, parseDocOps } from "../../packages/shared/dist/index.js";
import { device, setup } from "./_box.mjs";
import { load } from "./_dist.mjs";

const { createPacker, unpack } = await load("gateway/docs/pack.js");
const { joined } = await load("gateway/engine/waiting.js");

const field = (id, more = {}) => ({ id, page: 1, box: [0.1, 0.2, 0.3, 0.02], label: id, type: "text", value: "", ...more });
const fields = () => [
  field("Name"),
  field("Phone", { most: 12 }),
  field("Health", { lines: true, part: "Child" }),
  field("Consent", { type: "check" }),
  field("Town", { type: "choice", options: ["Laval", "Longueuil"] }),
  field("Paid by", { type: "choice", options: ["Cash", "Card"], boxes: [[0.1, 0.5, 0.02, 0.02], [0.2, 0.5, 0.02, 0.02]], value: "Cash" }),
  field("Signature", { type: "signature" }),
  field("File number", { value: "A-12", locked: true }),
];
const form = (list = fields()) => ({ kind: "source", mime: "application/pdf", pages: [{ number: 1, text: "Registration", ocr: false }], fields: list });
const set = (id, value, beside) => ({ op: "set_fields", fields: [{ id, value }], ...(beside === undefined ? {} : { beside }) });
const refused = (why) => (e) => e instanceof DocOpError && e.reason === why;
const write = (content, ...ops) => applyDocOps(content, ops);
const of = (content, id) => content.fields.find((one) => one.id === id);

describe("the fields of a form", () => {
  it("writes the field named, keeps what the file holds, and leaves the rest as it was", () => {
    const before = form();
    const frozen = JSON.stringify(before);
    const after = write(before, set("Name", "Marie Roy"));
    assert.deepEqual(of(after, "Name"), field("Name", { value: "Marie Roy", was: "" }));
    assert.equal(after.fields[1], before.fields[1]);
    assert.equal(after.pages, before.pages);
    assert.equal(JSON.stringify(before), frozen);
    assert.equal(opTarget(set("Name", "x")), "Name");
    const twice = write(after, set("Name", "Marie Roi"));
    assert.equal(of(twice, "Name").was, "", "the file, not the answer before");
    assert.deepEqual(of(write(twice, set("Name", "")), "Name"), field("Name"), "back to the file: nothing to say");
  });

  it("takes only what the field can hold", () => {
    const now = (id, value) => of(write(form(), set(id, value)), id).value;
    assert.equal(now("Name", "Marie\nRoy"), "Marie Roy", "one line");
    assert.equal(now("Name", "Marie "), "Marie ", "the space before the next word, as one types");
    assert.equal(now("Health", "Peanuts\r\nMilk"), "Peanuts\nMilk");
    assert.equal(now("Phone", "514 555-0199"), "514 555-0199");
    assert.equal(now("Consent", "on"), "on");
    assert.equal(now("Town", "Laval"), "Laval");
    assert.equal(now("Paid by", "Card"), "Card");
    for (const [id, value, why] of [
      ["Phone", "514 555-0199 #2", "too_large"], ["Consent", "yes", "invalid"], ["Town", "Québec", "invalid"], ["Paid by", "", "invalid"],
      ["Signature", "Marie Roy", "locked"], ["File number", "A-13", "locked"], ["Fax", "x", "not_found"],
    ]) assert.throws(() => write(form(), set(id, value)), refused(why), `${id}: ${value}`);
    assert.equal(of(write(form(), set("Town", "Laval"), set("Town", "")), "Town").value, "", "a list can be left empty again");
  });

  it("can always put back what the file holds, even what its own rules would not take", () => {
    const odd = form([
      field("Town", { type: "choice", options: ["Laval"], value: "Québec" }), field("Code", { most: 3, value: "J8X 1A1" }),
      field("Name", { value: " Marie\nRoy " }), field("Paid by", { type: "choice", options: ["Cash"], boxes: [[0, 0, 0.1, 0.1]], value: "Cheque" }),
      field("Seal", { type: "signature", value: "M. Roy" }),
    ]);
    for (const [id, other] of [["Town", "Laval"], ["Code", "J8X"], ["Name", "Luc"], ["Paid by", "Cash"]]) {
      const changed = write(odd, set(id, other));
      assert.equal(of(changed, id).value, other);
      assert.deepEqual(write(changed, set(id, of(odd, id).value)), odd, id);
      assert.deepEqual(write(odd, set(id, of(odd, id).value)), odd, id);
    }
    assert.throws(() => write(odd, set("Seal", "M. Roy")), refused("locked"));
  });

  it("is for a form only", () => {
    const { fields: _none, ...scan } = form();
    assert.throws(() => write(scan, set("Name", "x")), refused("wrong_kind"));
    assert.throws(() => write({ kind: "text", blocks: [] }, set("Name", "x")), refused("wrong_kind"));
  });

  it("says the words of the form and the answer", () => {
    const said = (op) => describeOp(form(), op);
    assert.deepEqual(said(set("Phone", "514 555-0199")), { before: "Phone |", after: "Phone | 514 555-0199" });
    assert.deepEqual(said(set("Phone", "514 555-0199", "Mother: phone")), { before: "Mother: phone |", after: "Mother: phone | 514 555-0199" });
    assert.deepEqual(said(set("Consent", "on")), { before: "Consent | ☐", after: "Consent | ☒" });
    assert.deepEqual(said(set("Paid by", "Card")), { before: "Paid by | Cash", after: "Paid by | Card" });
  });

  it("conflicts with the same field only", () => {
    assert.equal(opsConflict(set("Name", "a"), set("Name", "b")), true);
    assert.equal(opsConflict(set("Name", "a"), set("Phone", "b")), false);
    assert.equal(opsConflict({ op: "set_title", title: "x" }, set("Name", "b")), false);
  });

  it("is read from outside with its limits", () => {
    assert.deepEqual(parseDocOps([{ ...set("Name", "x\u0000y", "Name"), evil: 1 }]), [set("Name", "xy", "Name")]);
    assert.deepEqual(parseContent(form()), form());
    const filled = write(form(), set("Name", "Marie"));
    assert.deepEqual(parseContent(filled), filled, "with what the file holds");
    for (const bad of [set("", "x"), set("Name", 5), set("Name", "x", 5), { op: "set_fields", fields: "all" }, { op: "set_fields" }]) {
      assert.throws(() => parseDocOps([bad]), refused("invalid"), JSON.stringify(bad));
    }
    assert.throws(() => parseDocOps([set("n".repeat(501), "x")]), refused("too_large"));
    for (const bad of [{ box: [0, 0, 1] }, { box: [0, 0, 1, 1, 1] }, { box: [0, 0, 1, "1"] }, { type: "button" }, { locked: false }, { most: 0 }, { page: -1 }]) {
      assert.throws(() => parseContent(form([field("Name", bad)])), (e) => e instanceof DocOpError, JSON.stringify(bad));
    }
    assert.throws(() => parseContent(form([field("Name"), field("Name")])), (e) => e instanceof DocOpError, "two of the same name");
  });
});

/** The form opened from a file, with its answers proposed, one change each. */
async function asked(...ops) {
  const box = setup();
  box.files.openUpload = async () => ({ title: "form", warnings: [], sourcePath: null, sourceSha256: null, content: form() });
  const { uploadId } = box.docs.putUpload("form.pdf", Buffer.from("%PDF"));
  const work = await box.docs.open(box.session.id, { uploadId });
  const { id: setId, changes } = box.docs.propose({ docId: work.id, sessionId: box.session.id, messageId: "m", summary: "s", ops: ops.map((op) => ({ op })) }) ?? { changes: [] };
  const now = () => box.docs.get(work.id);
  return {
    box, changes, now,
    values: () => now().content.fields.filter((one) => one.was !== undefined).map((one) => `${one.id}: ${one.value}`),
    statuses: () => box.docs.changeSets(work.id).find((one) => one.id === setId).changes.map((c) => c.status).join(),
    settle: (choice) => box.docs.settle(work.id, setId, choice, device.id),
    write: (...own) => box.docs.apply(work.id, now().revision, own, { deviceId: "dev", author: "user" }),
    undo: () => box.docs.undo(work.id, "dev"),
    redo: () => box.docs.redo(work.id, "dev"),
  };
}

describe("the answers to a form, each accepted or refused alone", () => {
  it("leaves the others waiting", async () => {
    const it = await asked(set("Name", "Marie Roy"), set("Phone", "514 555-0199"), set("Town", "Laval"), set("Consent", "on"));
    const [name, phone, town] = it.changes;
    assert.deepEqual(it.changes.map((c) => c.after), ["Name | Marie Roy", "Phone | 514 555-0199", "Town | Laval", "Consent | ☒"]);
    it.settle({ accept: [phone.id] });
    it.settle({ reject: [name.id] });
    assert.equal(it.statuses(), "rejected,accepted,pending,pending");
    assert.deepEqual(it.values(), ["Phone: 514 555-0199"]);
    it.write(set("Consent", "on"));
    assert.equal(it.statuses(), "rejected,accepted,pending,stale", "only the field a person wrote in");
    it.settle({ accept: [town.id] });
    it.undo();
    assert.deepEqual(it.values(), ["Phone: 514 555-0199", "Consent: on"], "undo takes one answer back");
  });

  it("does not propose what is there, what does not fit, nor a signature", async () => {
    const it = await asked(set("Paid by", "Cash"), set("Phone", "514 555-0199 at night"), set("Signature", "Marie Roy"), set("File number", "B"), set("Fax", "1"), set("Name", "Marie"));
    assert.deepEqual(it.changes.map((c) => c.after), ["Name | Marie"]);
  });

  it("that wait while more is asked: a field written twice is one change", () => {
    const edits = joined([set("Name", "Mary"), set("Phone", "514"), set("Name", "Marie")].map((op) => ({ op })));
    assert.deepEqual(edits.map(({ op }) => op), [set("Name", "Marie"), set("Phone", "514")]);
  });

  it("goes back field by field, what is typed in one being one step", async () => {
    const it = await asked();
    for (const text of ["M", "Ma", "Marie"]) it.write(set("Name", text));
    it.write(set("Phone", "514"));
    it.undo();
    assert.deepEqual(it.values(), ["Name: Marie"]);
    it.undo();
    assert.deepEqual(it.values(), []);
    it.redo();
    assert.deepEqual(it.values(), ["Name: Marie"]);
  });

  it("nothing else of the document can be written", async () => {
    const it = await asked();
    const no = (code) => (e) => e.code === code;
    assert.throws(() => it.write({ op: "insert_block", afterId: null, block: { id: "b", type: "paragraph", runs: [] } }), no("not_allowed"));
    assert.throws(() => it.write(set("Signature", "Marie")), no("bad_request"));
    assert.throws(() => it.write(set("Name", "Marie"), set("Fax", "1")), no("bad_request"));
    assert.deepEqual(it.values(), [], "all or nothing");
  });
});

describe("a form on the disk", () => {
  it("keeps its pages once for all its versions, and comes back as it was", () => {
    const versions = [form()];
    for (const text of ["M", "Marie", "Marie Roy"]) versions.push(write(versions.at(-1), set("Name", text)));
    const { pool, pack } = createPacker();
    const packed = JSON.parse(JSON.stringify({ versions: versions.map(pack), pool }));
    assert.deepEqual(packed.versions.map((one) => unpack(one, packed.pool)), versions);
    assert.equal(packed.pool.filter((one) => one.pages).length, 1);
    assert.equal(packed.pool.length, 1 + form().fields.length + 3, "one more part for each answer");
  });

  it("still reads what was kept before there were fields", () => {
    const { fields: _none, ...scan } = form();
    assert.deepEqual(unpack({ kind: "source", whole: 0 }, [scan]), scan);
    const { pool, pack } = createPacker();
    assert.deepEqual(unpack(pack(scan), pool), scan);
    assert.deepEqual(unpack(pack(form([])), pool), form([]));
  });
});
