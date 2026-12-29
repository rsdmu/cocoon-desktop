import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { emptyContent } from "../../packages/shared/dist/index.js";
import { load } from "./_dist.mjs";

const { createDocs } = await load("gateway/docs.js");
const { createUploads } = await load("gateway/docs/uploads.js");
const { createBus } = await load("gateway/bus.js");
const { createVault } = await load("gateway/vault.js");
const { createSessions } = await load("gateway/sessions.js");
const { GatewayError } = await load("gateway/ports.js");

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-docs-")));
after(() => fs.rmSync(root, { recursive: true, force: true }));
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
let count = 0;

const p = (id, text) => ({ id, type: "paragraph", runs: [{ text }], author: "source" });
const h = (id, text) => ({ id, type: "heading", level: 1, runs: [{ text }], author: "source" });
const words = (doc) => doc.content.blocks.map((b) => b.runs[0].text);
const replace = (id, text) => ({ op: "replace_block", blockId: id, block: p(id, text) });
const insert = (afterId, id, text) => ({ op: "insert_block", afterId, block: p(id, text) });
const code = (name) => (error) => error instanceof GatewayError && error.code === name && !!error.words.fr;
const by = { deviceId: "dev", author: "user" };

/** Text files, one paragraph a line. Saving over one keeps a backup beside it. */
function fakeFiles() {
  const receipts = [];
  const read = (bytes, target) => ({
    title: "x",
    content: { kind: "text", blocks: bytes.toString().split("\n").map((t, i) => p(`b${i}`, t)) },
    warnings: [], sourcePath: target, sourceSha256: target && sha(bytes),
    assets: [{ id: "img", mime: "image/png", bytes: Buffer.from("png") }],
  });
  const write = (target, bytes) => {
    const old = fs.existsSync(target) ? fs.readFileSync(target) : null;
    const backupPath = old && `${target}.${receipts.length}.bak`;
    if (old) fs.writeFileSync(backupPath, old);
    fs.writeFileSync(target, bytes);
    const receipt = {
      targetPath: target, backupPath, revisionId: `r${receipts.length}`, previousSha256: old && sha(old),
      newSha256: sha(bytes), createdAt: new Date().toISOString(), summary: "", unsupportedWarnings: [],
    };
    receipts.push(receipt);
    return receipt;
  };
  const files = {
    opened: 0, gate: null, saves: [],
    async open(target) {
      files.opened += 1;
      await wait(5);
      if (target.endsWith(".pdf")) {
        return { title: "", content: { kind: "source", mime: "application/pdf", pages: [] }, warnings: [], sourcePath: target, sourceSha256: "0" };
      }
      return read(fs.readFileSync(target), target);
    },
    openUpload: async (_name, bytes) => read(bytes, null),
    async save(doc, input, expected) {
      files.saves.push({ input, expected });
      if (files.gate) await files.gate;
      const target = input.mode === "overwrite" ? input.path : path.join(root, `copy${files.saves.length}.${input.format}`);
      return write(target, Buffer.from(words(doc).join("\n")));
    },
    receipts: (target) => receipts.filter((r) => r.targetPath === target),
    restore: async (r) => write(r.targetPath, fs.readFileSync(r.backupPath)),
    render: async (doc, format, options) => ({ bytes: Buffer.from(format), mime: "x/y", fileName: `${doc.title}.${format}`, warnings: [], options }),
  };
  return files;
}

function setup(dir = path.join(root, `v${count++}`), keepHistoryDays = 90) {
  const vault = createVault({ dir, keeper: { masterKey: () => Buffer.alloc(32, 7) } });
  const bus = createBus();
  const events = [];
  bus.on((event) => events.push(event));
  const settings = { get: () => ({ locale: "fr", keepHistoryDays }) };
  const files = fakeFiles();
  const grants = {
    assert(target) {
      if (target.includes("secret")) throw new GatewayError("not_allowed", { en: "No", fr: "Non" });
      return target;
    },
  };
  let docs;
  const sessions = createSessions({
    vault, bus, settings,
    docSummary: (id) => {
      try {
        const d = docs.get(id);
        return { ...d, kind: d.content.kind, unsaved: d.revision !== d.savedRevision };
      } catch {
        return null;
      }
    },
    dropDoc: (id) => docs.close(id, sessions.sessionOfDoc(id) ?? ""),
  });
  const example = path.join(root, "Exemple.txt");
  fs.writeFileSync(example, "exemple");
  docs = createDocs({ vault, bus, files, grants, sessions, settings, examplePath: () => example });
  const session = sessions.create({ origin: "desktop" }).id;
  const start = (...blocks) => docs.start(session, { kind: "text", title: "T", content: { kind: "text", blocks } });
  const propose = (docId, ...ops) =>
    docs.propose({ docId, sessionId: session, messageId: "m_1", summary: "s", ops: ops.map((op) => ({ op })) });
  const statuses = (docId, setId) => docs.changeSets(docId).find((s) => s.id === setId).changes.map((c) => c.status);
  return { dir, vault, bus, events, files, sessions, docs, session, start, propose, statuses };
}

function textFile(name, text) {
  const target = path.join(root, name);
  fs.writeFileSync(target, text);
  return target;
}

test("a text that is written in day after day is not old, whatever the age of its conversation", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 0, 1) });
  const { docs, sessions, session, start } = setup(undefined, 30);
  let doc = start(p("a", "day 0"));
  const left = sessions.create({ origin: "desktop" }).id;
  for (let day = 1; day <= 40; day += 1) {
    t.mock.timers.tick(86_400_000);
    doc = docs.apply(doc.id, doc.revision, [replace("a", `day ${day}`)], by);
    sessions.sweep();
  }
  assert.deepEqual(words(docs.get(doc.id)), ["day 40"]);
  assert.deepEqual(sessions.list().map(({ id }) => id), [session], `the one that nobody used is gone: ${left}`);
  t.mock.timers.tick(31 * 86_400_000);
  sessions.sweep();
  assert.throws(() => docs.get(doc.id), code("not_found"), "and so is this one, once it is left for 31 days");
});

test("a write on an older revision is refused with the live document", () => {
  const { docs, start } = setup();
  const doc = start(p("a", "one"));
  const next = docs.apply(doc.id, doc.revision, [replace("a", "two")], by);
  assert.equal(next.revision, doc.revision + 1);
  assert.equal(next.content.blocks[0].author, "user");
  assert.throws(() => docs.apply(doc.id, doc.revision, [replace("a", "three")], by), (e) => {
    assert.ok(code("stale")(e));
    assert.deepEqual(words(e.doc), ["two"]);
    return true;
  });
  assert.throws(() => docs.apply(doc.id, undefined, [], by), code("stale"));
});

test("malformed and impossible ops change nothing", () => {
  const { docs, start } = setup();
  const doc = start(p("a", "one"));
  const wrong = [
    [{ op: "nothing" }], [{ op: "constructor" }], "x", [null],
    [{ op: "replace_block", blockId: "a", block: { id: "a", type: "paragraph", runs: "no" } }],
    [{ op: "set_title", title: " " }], [replace("a", "ok"), replace("zz", "no")], [insert(null, "a", "twin")],
  ];
  for (const ops of wrong) assert.throws(() => docs.apply(doc.id, doc.revision, ops, by), code("bad_request"));
  assert.deepEqual(docs.get(doc.id), doc);
  assert.throws(() => docs.get("../x"), code("not_found"));
});

test("undo, redo, and one step for edits that follow each other", async () => {
  const { docs, start } = setup();
  const doc = start(p("a", "0"), p("b", "0"));
  let live = doc;
  const edit = (id, text, who = by) => (live = docs.apply(doc.id, live.revision, [replace(id, text)], who));
  edit("a", "1");
  edit("a", "2");
  edit("b", "3");
  edit("b", "4", { deviceId: "dev", author: "cocoon" });
  assert.equal(live.content.blocks[1].author, "cocoon");
  assert.deepEqual(words(docs.undo(doc.id, "dev")), ["2", "3"]);
  assert.deepEqual(words(docs.undo(doc.id, "dev")), ["2", "0"]);
  assert.deepEqual(words(docs.undo(doc.id, "dev")), ["0", "0"]);
  assert.equal(docs.undo(doc.id, "dev").canUndo, false);
  live = docs.redo(doc.id, "dev");
  assert.deepEqual(words(live), ["2", "0"]);
  assert.equal(edit("a", "new").canRedo, false);
  await wait(1550);
  edit("a", "later");
  assert.deepEqual(words(docs.undo(doc.id, "dev")), ["new", "0"]);
});

test("an act sent as a step of its own is undone alone", () => {
  const { docs, start } = setup();
  const doc = start(p("a", "0"));
  let live = doc;
  const edit = (text, options) => (live = docs.apply(doc.id, live.revision, [replace("a", text)], by, options));
  const back = () => words(live = docs.undo(doc.id, "dev"))[0];
  edit("typed");
  edit("bold", { step: true });
  edit("italic", { step: true });
  edit("typed after");
  edit("typed on", { step: false });
  assert.deepEqual([back(), back(), back(), back()], ["italic", "bold", "typed", "0"]);
  assert.equal(live.canUndo, false);
  assert.equal(words(docs.redo(doc.id, "dev"))[0], "typed");
  assert.equal(words(docs.redo(doc.id, "dev"))[0], "bold");
});

test("what is dictated is one step, however long it takes, until another edit comes", async () => {
  const { docs, start } = setup();
  const doc = start(p("a", "0"), p("b", "0"));
  let live = doc;
  const edit = (id, text, options, hand = by) => (live = docs.apply(doc.id, live.revision, [replace(id, text)], hand, options));
  const back = () => words(live = docs.undo(doc.id, "dev"));
  edit("a", "One", { join: "v_1" });
  await wait(1550);
  // The words go where the cursor is: the next paragraph is still the same dictation.
  edit("b", "two", { join: "v_1" });
  assert.deepEqual(back(), ["0", "0"]);
  assert.equal(live.canUndo, false);

  edit("a", "One", { join: "v_2" });
  edit("a", "One two", { join: "v_3" });
  assert.deepEqual(back(), ["One", "0"]);
  edit("a", "typed");
  edit("a", "typed, said", { join: "v_2" });
  edit("a", "typed, said on", { join: "v_2" });
  assert.deepEqual(back(), ["typed", "0"]);
  edit("a", "mine", { join: "v_4" });
  edit("a", "yours", { join: "v_4" }, { ...by, deviceId: "other" });
  assert.deepEqual(back(), ["mine", "0"]);
});

test("undo is 100 deep in memory, 20 after a restart", () => {
  const one = setup();
  const doc = one.start(p("a", "0"), p("b", "0"));
  let live = doc;
  for (let i = 1; i <= 130; i++) live = one.docs.apply(doc.id, live.revision, [replace(i % 2 ? "a" : "b", `${i}`)], by);
  const two = setup(one.dir);
  assert.deepEqual({ ...two.docs.get(doc.id) }, { ...live });
  const depth = (docs) => {
    let steps = 0;
    while (docs.get(doc.id).canUndo) {
      docs.undo(doc.id, "");
      steps += 1;
    }
    return steps;
  };
  assert.equal(depth(two.docs), 20);
  assert.equal(depth(one.docs), 100);
});

test("a proposal never touches the document and drops what is impossible", () => {
  const { docs, start, propose, events } = setup();
  const doc = start(p("a", "one"), p("b", "two"));
  const set = propose(doc.id, replace("a", "ONE"), replace("zz", "x"), { op: "bad" }, replace("b", "two"), insert("a", "n", "new"));
  assert.deepEqual(set.changes.map((c) => [c.before, c.after, c.status]), [["one", "ONE", "pending"], ["", "new", "pending"]]);
  assert.deepEqual(docs.get(doc.id), doc);
  assert.equal(events.filter((e) => e.type === "changes").length, 1);
  assert.deepEqual(propose(doc.id, replace("zz", "x")).changes, []);
  assert.equal(docs.changeSets(doc.id).length, 1);
});

test("a change says where its words were read, before and after it is accepted, and after a restart", () => {
  const { dir, docs, session, start } = setup();
  const doc = start(p("a", "Name:"), p("b", "Town:"));
  const read = { sourcePath: "/ok/card.docx", fileName: "card.docx", location: "paragraph 2", excerpt: "Ana Ruiz" };
  const ops = [{ op: replace("a", "Name: Ana Ruiz"), sources: [read] }, { op: replace("b", "Town: Laval"), reason: "Asked.", sources: [] }];
  const set = docs.propose({ docId: doc.id, sessionId: session, messageId: "m_1", summary: "s", ops });
  const told = (one) => one.changes.map((change) => [change.sources, change.reason, change.status]);
  assert.deepEqual(told(set), [[[read], undefined, "pending"], [undefined, "Asked.", "pending"]]);
  assert.deepEqual(told(docs.settle(doc.id, set.id, { accept: "all" }, "d").changeSet), [[[read], undefined, "accepted"], [undefined, "Asked.", "accepted"]]);
  assert.deepEqual(told(setup(dir).docs.changeSets(doc.id)[0])[0][0], [read]);
});

test("accepting all is one undo step; undoing it puts the suggestions back", () => {
  const { docs, start, propose, statuses, events } = setup();
  const doc = start(p("a", "one"), p("b", "two"));
  const set = propose(doc.id, replace("a", "ONE"), insert("a", "n", "new"), insert("n", "m", "newer"));
  const done = docs.settle(doc.id, set.id, { accept: "all" }, "dev");
  assert.deepEqual(words(done.doc), ["ONE", "new", "newer", "two"]);
  assert.deepEqual(done.doc.content.blocks.map((b) => b.author), ["cocoon", "cocoon", "cocoon", "source"]);
  assert.ok(done.changeSet.changes.every((c) => c.status === "accepted"));
  const event = events.filter((e) => e.type === "doc").at(-1);
  assert.deepEqual(event.by, { deviceId: "dev", author: "cocoon" });
  assert.deepEqual(words(docs.undo(doc.id, "dev")), ["one", "two"]);
  assert.deepEqual(statuses(doc.id, set.id), ["pending", "pending", "pending"]);
  docs.redo(doc.id, "dev");
  assert.deepEqual(statuses(doc.id, set.id), ["accepted", "accepted", "accepted"]);
});

test("a refusal is one undo step too, and does not make a saved text unsaved", async () => {
  const { docs, session, propose, statuses } = setup();
  const doc = await docs.open(session, { path: textFile("r.txt", "un\ndeux") });
  const set = propose(doc.id, replace("b0", "UN"), replace("b1", "DEUX"));
  const refused = docs.settle(doc.id, set.id, { reject: "all" }, "dev").doc;
  assert.deepEqual([words(refused), refused.canUndo, refused.savedRevision], [words(doc), true, refused.revision]);
  const back = docs.undo(doc.id, "dev");
  assert.deepEqual([words(back), back.canUndo, back.savedRevision], [words(doc), false, back.revision]);
  assert.deepEqual(statuses(doc.id, set.id), ["pending", "pending"]);
  docs.redo(doc.id, "dev");
  assert.deepEqual(statuses(doc.id, set.id), ["rejected", "rejected"]);
  docs.undo(doc.id, "dev");
  // One taken and one refused together come back together.
  docs.settle(doc.id, set.id, { accept: [set.changes[0].id], reject: "all" }, "dev");
  assert.deepEqual(statuses(doc.id, set.id), ["accepted", "rejected"]);
  assert.deepEqual(words(docs.undo(doc.id, "dev")), words(doc));
  assert.deepEqual(statuses(doc.id, set.id), ["pending", "pending"]);
  docs.redo(doc.id, "dev");
  assert.deepEqual(statuses(doc.id, set.id), ["accepted", "rejected"]);
});

test("a suggestion that needs another waits for it, and goes with it", () => {
  const { docs, start, propose, statuses } = setup();
  const doc = start(p("a", "one"));
  const set = propose(doc.id, insert("a", "n", "new"), insert("n", "m", "newer"));
  const [first, second] = set.changes.map((c) => c.id);
  assert.throws(() => docs.settle(doc.id, set.id, { accept: [second] }, ""), code("stale"));
  docs.settle(doc.id, set.id, { reject: [first] }, "");
  assert.deepEqual(statuses(doc.id, set.id), ["rejected", "stale"]);
  assert.throws(() => docs.settle(doc.id, set.id, { accept: ["c_none"] }, ""), code("not_found"));
  assert.throws(() => docs.settle(doc.id, set.id, { accept: [second], reject: [second] }, ""), code("bad_request"));
});

test("editing a block makes its pending suggestion stale, and undoing that edit makes it fit again", () => {
  const { docs, start, propose, statuses, events } = setup();
  const doc = start(p("a", "one"), p("b", "two"));
  const set = propose(doc.id, replace("a", "ONE"), replace("b", "TWO"), insert("a", "n", "new"));
  events.length = 0;
  docs.apply(doc.id, doc.revision, [replace("a", "mine")], by);
  assert.deepEqual(statuses(doc.id, set.id), ["stale", "pending", "pending"]);
  assert.deepEqual(events.filter((e) => e.type === "changes").map((e) => e.changeSet.changes[0].status), ["stale"]);
  assert.throws(() => docs.settle(doc.id, set.id, { accept: [set.changes[0].id] }, ""), (e) => code("stale")(e) && e.doc.id === doc.id);
  docs.undo(doc.id, "");
  assert.deepEqual(statuses(doc.id, set.id), ["pending", "pending", "pending"]);
  docs.redo(doc.id, "");
  const done = docs.settle(doc.id, set.id, { accept: "all" }, "");
  assert.deepEqual(words(done.doc), ["mine", "new", "TWO"]);
  assert.deepEqual(statuses(doc.id, set.id), ["stale", "accepted", "accepted"]);
});

test("some accepted, some rejected; a second set on the same block becomes stale", () => {
  const { docs, start, propose, statuses } = setup();
  const doc = start(p("a", "one"), p("b", "two"));
  const old = propose(doc.id, replace("a", "older"));
  const set = propose(doc.id, replace("a", "ONE"), { op: "delete_block", blockId: "b" });
  const done = docs.settle(doc.id, set.id, { accept: [set.changes[0].id], reject: "all" }, "");
  assert.deepEqual(words(done.doc), ["ONE", "two"]);
  assert.deepEqual(statuses(doc.id, set.id), ["accepted", "rejected"]);
  assert.deepEqual(statuses(doc.id, old.id), ["stale"]);
});

test("the first sheet of a new spreadsheet has its name in the language of the person", () => {
  const { docs, session } = setup();
  assert.equal(docs.start(session, { kind: "sheet" }).content.sheets[0].name, "Feuille 1");
  assert.equal(emptyContent("sheet").sheets[0].name, "Sheet 1");
});

test("in a sheet, rows that move make the suggestions on them stale", () => {
  const { docs, session, propose, statuses } = setup();
  const sheet = { id: "s1", name: "A", charts: [], rows: [[{ value: 1 }], [{ value: 2 }]] };
  const doc = docs.start(session, { kind: "sheet", content: { kind: "sheet", sheets: [sheet] } });
  assert.equal(doc.title, "Feuille de calcul sans titre");
  const cells = (row, cell) => ({ op: "set_cells", sheetId: "s1", cells: [{ row, col: 0, cell }] });
  const total = propose(doc.id, cells(2, { value: null, formula: "=SUM(A1:A2)" }));
  const rows = propose(doc.id, { op: "insert_rows", sheetId: "s1", at: 0, count: 1 }, cells(0, { value: "Titre" }));
  assert.throws(() => docs.settle(doc.id, rows.id, { accept: [rows.changes[1].id] }, ""), code("stale"));
  const one = docs.settle(doc.id, total.id, { accept: "all" }, "").doc;
  assert.equal(one.content.sheets[0].rows[2][0].value, 3);
  assert.equal(one.content.sheets[0].rows[2][0].author, "cocoon");
  docs.undo(doc.id, "");
  const two = docs.settle(doc.id, rows.id, { accept: "all" }, "").doc;
  assert.equal(two.content.sheets[0].rows[0][0].value, "Titre");
  assert.deepEqual(statuses(doc.id, total.id), ["stale"]);
});

test("the title comes from the first heading until the person writes one", () => {
  const { docs, session } = setup();
  const doc = docs.start(session, { kind: "text" });
  assert.equal(doc.title, "Document sans titre");
  const named = docs.apply(doc.id, doc.revision, [{ op: "insert_block", afterId: null, block: h("h", "Rapport  annuel") }], by);
  assert.equal(named.title, "Rapport annuel");
  const own = docs.apply(doc.id, named.revision, [{ op: "set_title", title: "Le mien" }], by);
  const last = docs.apply(doc.id, own.revision, [{ op: "replace_block", blockId: "h", block: h("h", "Autre") }], by);
  assert.equal(last.title, "Le mien");
});

test("a file opened twice, even at once, is one document", async () => {
  const { docs, session, sessions, files, vault } = setup();
  const target = textFile("Lettre à Zoé.txt", "un\ndeux");
  const [one, two] = await Promise.all([docs.open(session, { path: target }), docs.open(session, { path: target })]);
  assert.equal(one.id, two.id);
  assert.equal((await docs.open(session, { path: target })).id, one.id);
  assert.equal(files.opened, 1);
  assert.equal(one.title, "Lettre à Zoé");
  assert.equal(one.revision, one.savedRevision);
  assert.equal(docs.asset(one.id, "img").bytes.toString(), "png");
  assert.throws(() => docs.asset(one.id, "constructor"), code("not_found"));
  assert.throws(() => docs.source(one.id), code("not_found"));
  docs.close(one.id, session);
  assert.equal(sessions.get(session).docs.length, 0);
  assert.equal(docs.get(one.id).id, one.id, "the record stays");
  assert.notEqual((await docs.open(session, { path: target })).id, one.id);
  await assert.rejects(docs.open(session, { path: "/secret" }), code("not_allowed"));
  await assert.rejects(docs.open("s_none", { path: target }), code("not_found"));
  sessions.remove(session);
  assert.deepEqual([vault.list("docs"), vault.list("docassets"), vault.list("docsof")], [[], [], []]);
});

test("a PDF keeps its bytes; uploads and examples open without a path", async () => {
  const { docs, session, events } = setup();
  const pdf = await docs.open(session, { path: textFile("a.pdf", "%PDF") });
  assert.deepEqual(docs.source(pdf.id), { bytes: Buffer.from("%PDF"), mime: "application/pdf" });
  assert.throws(() => docs.apply(pdf.id, 1, [insert(null, "n", "x")], by), code("not_allowed"));
  const { uploadId } = docs.putUpload("C:\\dossier\\Note.txt", Buffer.from("mot"));
  const note = await docs.open(session, { uploadId });
  assert.deepEqual([note.title, note.sourcePath, words(note)], ["Note", null, ["mot"]]);
  assert.equal((await docs.open(session, { exampleId: "x" })).title, "Exemple");
  await assert.rejects(docs.open(session, { uploadId: "up_none" }), code("not_found"));
  await assert.rejects(docs.open(session, {}), code("bad_request"));
  docs.close(note.id, session);
  assert.deepEqual(events.at(-1), { type: "doc_closed", sessionId: session, docId: note.id });
});

test("save writes, keeps what was typed meanwhile unsaved, and refuses a file changed since", async () => {
  const { docs, session, files } = setup();
  const target = textFile("s.txt", "un");
  const doc = await docs.open(session, { path: target });
  docs.apply(doc.id, 1, [replace("b0", "deux")], by);
  let open;
  files.gate = new Promise((done) => (open = done));
  const saving = docs.save(doc.id, { format: "txt", mode: "overwrite" });
  await wait(5);
  docs.apply(doc.id, 2, [replace("b0", "trois")], by);
  open();
  const saved = await saving;
  assert.equal(fs.readFileSync(target, "utf8"), "deux");
  assert.deepEqual([saved.doc.savedRevision, saved.doc.revision, saved.doc.savedPath, saved.fileName], [2, 3, target, "s.txt"]);
  await docs.save(doc.id, { format: "txt", mode: "overwrite" });
  assert.equal(fs.readFileSync(target, "utf8"), "trois");
  fs.writeFileSync(target, "ailleurs");
  await assert.rejects(docs.save(doc.id, { format: "txt", mode: "overwrite" }), (e) => code("stale")(e) && /another program/i.test(e.words.en));
  assert.equal(fs.readFileSync(target, "utf8"), "ailleurs");
  await docs.save(doc.id, { format: "docx", mode: "overwrite" });
  assert.equal(files.saves.at(-1).input.mode, "copy", "another format never goes over the source");
  for (const input of [null, { format: "exe", mode: "copy" }, { format: "txt", mode: "copy", path: "../x" }]) {
    await assert.rejects(docs.save(doc.id, input), code("bad_request"));
  }
  assert.equal((await docs.download(doc.id, "docx", true)).options.locale, "fr");
});

test("a file that another program changed opens as it is now, beside what was written in the one of before", async () => {
  const { docs, session } = setup();
  const target = textFile("r.txt", "un");
  const old = await docs.open(session, { path: target });
  docs.apply(old.id, 1, [replace("b0", "à moi")], by);
  fs.writeFileSync(target, "ailleurs");
  await assert.rejects(docs.save(old.id, { format: "txt", mode: "overwrite" }), code("stale"));
  const now = await docs.open(session, { path: target });
  assert.notEqual(now.id, old.id);
  assert.deepEqual([words(now), words(docs.get(old.id))], [["ailleurs"], ["à moi"]]);
  // It is the one that opens again, and it can be saved; a file that is gone opens nothing else.
  docs.apply(now.id, 1, [replace("b0", "ici")], by);
  await docs.save(now.id, { format: "txt", mode: "overwrite" });
  assert.equal((await docs.open(session, { path: target })).id, now.id);
  fs.rmSync(target);
  assert.ok([now.id, old.id].includes((await docs.open(session, { path: target })).id));
});

test("history mixes versions and files; restoring either can be undone", async () => {
  const { docs, session } = setup();
  const target = textFile("h.txt", "un");
  const doc = await docs.open(session, { path: target });
  docs.apply(doc.id, 1, [replace("b0", "deux")], by);
  await docs.save(doc.id, { format: "txt", mode: "overwrite" });
  const entries = docs.history(doc.id);
  assert.deepEqual(entries.map((e) => e.kind).sort(), ["file", "revision"]);
  const back = await docs.restore(doc.id, entries.find((e) => e.kind === "revision").id);
  assert.deepEqual(words(back), ["un"]);
  assert.deepEqual(words(docs.undo(doc.id, "")), ["deux"]);
  const file = await docs.restore(doc.id, entries.find((e) => e.kind === "file").id);
  assert.equal(fs.readFileSync(target, "utf8"), "un");
  assert.deepEqual([words(file), file.revision === file.savedRevision], [["un"], true]);
  assert.deepEqual(words(docs.undo(doc.id, "")), ["deux"]);
  await docs.save(doc.id, { format: "txt", mode: "overwrite" });
  assert.equal(fs.readFileSync(target, "utf8"), "deux");
  await assert.rejects(docs.restore(doc.id, "rev:none"), code("not_found"));
  await assert.rejects(docs.restore(doc.id, "file:none"), code("not_found"));
});

test("Word updates the same document and keeps the suggestions that still fit", () => {
  const { docs, session, propose, statuses } = setup();
  const word = (blocks, docId) => docs.fromWord({ sessionId: session, title: "Bail.docx", content: { kind: "text", blocks }, docId });
  const doc = word([p("w0", "un"), p("w1", "deux")]);
  assert.deepEqual([doc.title, doc.origin], ["Bail", "word"]);
  const set = propose(doc.id, replace("w0", "UN"), replace("w1", "DEUX"));
  const next = word([p("x7", "un"), p("w1", "2"), p("x9", "trois")], doc.id);
  assert.equal(next.id, doc.id);
  assert.deepEqual(next.content.blocks.map((b) => [b.id, b.author]), [["w0", "source"], ["w1", "user"], ["x9", "user"]]);
  assert.deepEqual(statuses(doc.id, set.id), ["pending", "stale"]);
  assert.equal(word(next.content.blocks, doc.id).revision, next.revision, "the same words are not a change");
});

test("an uploaded image becomes an asset of a text or an email; anything else is refused", () => {
  const { docs, session, start, dir } = setup();
  const png = Buffer.from("\x89PNG\r\n\x1a\n-rest", "latin1");
  const image = (id, assetId, alt = "") => ({ id, type: "image", assetId, alt, author: "user" });
  const put = (afterId, block) => ({ op: "insert_block", afterId, block });
  const text = start(p("a", "one"));
  const email = docs.start(session, { kind: "email" });
  for (const doc of [text, email]) {
    const { uploadId } = docs.putUpload("photo.txt", png);
    assert.equal(docs.asset(doc.id, uploadId).mime, "image/png", "shown before the edit is written");
    const next = docs.apply(doc.id, doc.revision, [put(null, image("i", uploadId))], by);
    assert.deepEqual(docs.asset(doc.id, uploadId), { bytes: png, mime: "image/png" });
    const fake = docs.putUpload("fake.png", Buffer.from("<svg/>")).uploadId;
    assert.throws(() => docs.asset(doc.id, fake), code("not_found"));
    assert.throws(() => docs.apply(doc.id, next.revision, [put("i", image("j", fake))], by), code("unsupported"));
    assert.throws(() => docs.apply(doc.id, next.revision, [put("i", image("j", "up_none"))], by), code("not_found"));
    assert.deepEqual(docs.get(doc.id), next);
    const swap = docs.putUpload("b", Buffer.from("RIFF1234WEBPVP8 ")).uploadId;
    docs.apply(doc.id, next.revision, [{ op: "replace_block", blockId: "i", block: image("i", swap) }], by);
    assert.equal(docs.asset(doc.id, swap).mime, "image/webp");
    assert.deepEqual(setup(dir).docs.asset(doc.id, uploadId).bytes, png, "kept for undo, after a restart too");
  }
});

test("uploads go to a private folder past the limit, and leave after a while", async () => {
  const uploads = createUploads({ memoryLimit: 4, keepMs: 40 });
  const one = uploads.put("a", Buffer.from("1234"));
  const two = uploads.put("../../b.txt", Buffer.from("5678"));
  assert.equal(two.name, "b.txt");
  const file = fs
    .readdirSync(os.tmpdir())
    .filter((name) => name.startsWith("cocoon-uploads-"))
    .map((name) => path.join(os.tmpdir(), name, two.uploadId))
    .find((candidate) => fs.existsSync(candidate));
  if (process.platform !== "win32") assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(`${uploads.get(one.uploadId).bytes}${uploads.get(two.uploadId).bytes}`, "12345678");
  await wait(80);
  assert.throws(() => uploads.get(two.uploadId), code("not_found"));
  assert.equal(fs.existsSync(file), false);
  assert.throws(() => uploads.put("a", Buffer.alloc(0)), code("bad_request"));
});
