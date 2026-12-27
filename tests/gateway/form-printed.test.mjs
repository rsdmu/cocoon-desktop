// A PDF form without fields: what to write on it is said in the conversation, with the place of each answer.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { p, root, saying, setup } from "./_box.mjs";
import { load, repoRoot } from "./_dist.mjs";

const { createOffice } = await load("services/files/office.js");
const { AdapterBridge } = await load("adapterBridge.js");
const { resolveRuntimePaths } = await load("runtimePaths.js");

const blank = (label, more = {}) => ({ id: `${more.page ?? 1}:${label}`, page: 1, box: [0.1, 0.1, 0.2, 0.02], label, type: "text", value: "", ...more });
const printed = { kind: "source", mime: "application/pdf", pages: [{ number: 1, text: "Rowing club", ocr: false }] };
const text = (...lines) => ({ kind: "text", blocks: lines.map((line, i) => p(`b${i}`, line)) });
const ME = text("Name: Nadia Fortin", "Phone: 418 555-0123", "Emergency contact: Omar Haddad", "Emergency phone: 418 555-0177");
const CLUB = [blank("Full name"), blank("Phone:"), blank("Shoe size"), blank("Newsletter", { type: "check" }), blank("Name", { page: 2, part: "Emergency contact" }), blank("Phone", { page: 2, part: "Emergency contact" }), blank("Signature", { page: 2 }), blank("", { page: 2 })];
// A PDF that is opened is kept as it came: it has to be there.
const folder = path.join(fs.realpathSync(root), "printed-files");
fs.mkdirSync(folder, { recursive: true });
const at = (name) => path.join(folder, name);
fs.writeFileSync(at("club.pdf"), "%PDF");
const file = (name) => ({ kind: "file", path: at(name), name });
function box(blanks, opened = {}) {
  const contents = Object.entries({ "club.pdf": printed, "me.docx": ME, ...opened }).map(([name, content]) => [at(name), content]);
  const work = setup({ model: saying("A written answer."), allowed: folder, texts: Object.fromEntries(contents.map(([name]) => [name, "Some words."])), opened: Object.fromEntries(contents) });
  const looked = [];
  work.files.blanks = async (from) => {
    looked.push(from);
    return typeof blanks === "function" ? blanks(from) : blanks;
  };
  return { ...work, looked };
}
const ask = (work, request = "Fill in this form with me.docx", ...names) => work.ask(request, { attachments: (names.length ? names : ["club.pdf", "me.docx"]).map(file) });

describe("a form that is only printed", () => {
  it("gets its answers in words, page by page, each with its place, and is left as it is", async () => {
    const work = box(CLUB);
    const m = await ask(work);
    const [first, one, two, ...notes] = m.text.split("\n\n");
    assert.match(first, /^This form is only printed/);
    assert.equal(one, "**Page 1**\n- Full name: Nadia Fortin [1]\n- Phone: 418 555-0123 [2]");
    assert.equal(two, "**Page 2**\n- Name (Emergency contact): Omar Haddad [3]\n- Phone (Emergency contact): 418 555-0177 [4]");
    assert.deepEqual(notes, ["Left to you: Signature."]);
    assert.deepEqual(m.citations.map(({ fileName, location, excerpt }) => [fileName, location, excerpt])[1], ["me.docx", "paragraph 2", "Phone: 418 555-0123"]);
    assert.equal(m.citations.length, 4);
    assert.deepEqual([m.changeSetId, work.docs.get(m.docId).content.kind, work.model.calls.length], [undefined, "source", 0]);
    assert.deepEqual(work.looked, [at("club.pdf")]);
  });

  it("says to check each line before writing it", async () => {
    assert.match((await ask(box(CLUB))).text, /This is what to write on it\. Check each line against the form before you write it\.\n/);
  });

  it("gives once an answer that a page asks for several times, and says so", async () => {
    const HOME = { "me.docx": text("Name: Nadia Fortin", "City: Halifax", "Province: Nova Scotia", "Phone: 418 555-0123") };
    const said = async (...blanks) => (await ask(box([blank("Name"), ...blanks.map(([label, more], i) => blank(label, { id: `n${i}`, ...more }))], HOME))).text;
    const AGAIN = " (asked more than once on this page: check where it goes)";
    const twice = await said(["City"], ["Province"], ["CITY:"], ["Phone", { page: 2 }]);
    assert.ok(twice.includes(`- City: Halifax [2]${AGAIN}\n- Province: Nova Scotia [3]\n\n**Page 2**\n- Phone: 418 555-0123 [4]`), twice);
    assert.equal(twice.split("asked more than once").length, 2);
    assert.doesNotMatch(twice, /I did not find/);
    // A whole address asked twice: one line for each part of it.
    const address = [["Street Number and Name"], ["City or Town"], ["Province"]];
    const both = (await ask(box([blank("Name"), ...[...address, ...address].map(([label], i) => blank(label, { id: `n${i}` }))], { "me.docx": text("Name: Nadia Fortin", "Address: 8 Pine Road", "City: Halifax", "Province: Nova Scotia") }))).text.split("\n").filter((line) => line.startsWith("- "));
    assert.deepEqual(both, ["- Name: Nadia Fortin [1]", `- Street Number and Name: 8 Pine Road [2]${AGAIN}`, `- City or Town: Halifax [3]${AGAIN}`, `- Province: Nova Scotia [4]${AGAIN}`]);
    // Two titles tell them apart.
    const titled = await said(["City", { part: "Home address" }], ["City", { part: "Mailing address" }]);
    assert.match(titled, /- City \(Home address\): Halifax \[2\]/);
    assert.doesNotMatch(titled, /asked more than once/);
    // So do two pages.
    const paged = await said(["City", { part: "Home address" }], ["City", { part: "Mailing address", page: 2 }]);
    assert.match(paged, /- City: Halifax \[2\]\n\n\*\*Page 2\*\*\n- City: Halifax \[2\]/);
  });

  it("speaks French, and joins an answer of two lines", async () => {
    const work = box([blank("Nom"), blank("Adresse", { lines: true })], { "moi.docx": text("Nom : Zoé Côté", "Adresse : 8, rue du Pin, Lévis (Québec) G6V 2B3") });
    work.settings.patch({ locale: "fr" });
    const m = await ask(work, "Remplis ce formulaire avec moi.docx", "club.pdf", "moi.docx");
    assert.match(m.text, /^Ce formulaire est seulement imprimé.*Vérifiez chaque ligne sur le formulaire avant de l’écrire\.\n/);
    assert.match(m.text, /- Nom\u00a0: Zoé Côté \[1\]\n- Adresse\u00a0: 8, rue du Pin/);
  });

  it("under one title only, asks whoever fills it in, unless the title says whom", async () => {
    const under = async (part, file = ME) => (await ask(box([blank("Name", { part }), blank("Phone", { part })], { "me.docx": file }))).text;
    const MINE = "- Name: Nadia Fortin [1]\n- Phone: 418 555-0123 [2]";
    for (const title of ["Rowing club", "Riverside Library", "Membership form", ""]) assert.ok((await under(title)).includes(MINE), title);
    assert.match(await under("Emergency contact"), /Omar Haddad \[1\]\n.*418 555-0177/);
    assert.doesNotMatch(await under("Your doctor"), /Nadia|0123/);
  });

  it("says how far it looked in a long form", async () => {
    const long = (count) => ({ ...printed, pages: Array.from({ length: count }, (_, i) => ({ ...printed.pages[0], number: i + 1 })) });
    assert.match((await ask(box(CLUB, { "club.pdf": long(31) }))).text, /on the first 30 pages only\.$/);
    assert.doesNotMatch((await ask(box(CLUB, { "club.pdf": long(30) }))).text, /first 30/);
    const adapter = fs.readFileSync(path.join(repoRoot, "packages/adapters/office_python/cocoon_adapters/pdf_blanks.py"), "utf8");
    assert.match(adapter, /^MOST_PAGES = 30$/m);
  });

  it("says what is missing only when it knows what is asked", async () => {
    const m = await ask(box([blank("Full name"), blank("Phone"), blank("Email"), blank("Shoe size")]));
    assert.match(m.text, /I did not find an answer for: Email\.$/);
    assert.doesNotMatch(m.text, /Shoe/);
  });

  it("is looked for only when no file has fields, and an ordinary PDF gets an ordinary answer", async () => {
    const fields = { ...printed, fields: [blank("Full name"), blank("Phone")] };
    const filled = box(CLUB, { "club.pdf": fields });
    assert.ok((await ask(filled)).changeSetId);
    assert.deepEqual(filled.looked, []);
    for (const blanks of [[], [blank("Notes")], () => Promise.reject(new Error("unreadable"))]) assert.equal((await ask(box(blanks))).text, "A written answer.");
    // A place to sign, in a form printed for the rest.
    const signed = box(CLUB, { "club.pdf": { ...printed, fields: [blank("Signature", { type: "signature" })] } });
    assert.match((await ask(signed)).text, /only printed/);
    const notes = box(CLUB, { "club.pdf": { ...printed, fields: [blank("Notes")] } });
    assert.deepEqual([(await ask(notes)).text, notes.looked], ["A written answer.", []]);
    const other = box(CLUB);
    await ask(other, "What is this form for?");
    assert.deepEqual(other.looked, []);
  });

  it("an upload is read from its bytes", async () => {
    const work = box(CLUB);
    work.files.openUpload = async (name) => ({ title: "x", content: name.endsWith(".pdf") ? printed : ME, warnings: [], sourcePath: null, sourceSha256: "" });
    const up = (name) => ({ kind: "upload", uploadId: work.docs.putUpload(name, Buffer.from(`%PDF ${name}`)).uploadId, name });
    const m = await work.ask("Fill in this form with me.docx", { attachments: [up("club.pdf"), up("me.docx")] });
    assert.match(m.text, /- Full name: Nadia Fortin/);
    assert.equal(work.looked[0].toString(), "%PDF club.pdf");
  });

  it("a real file goes through the real adapter", async () => {
    const paths = resolveRuntimePaths(path.join(root, "printed"));
    const target = path.join(fs.realpathSync(root), "club.pdf");
    const make = "import sys; sys.path.insert(0, sys.argv[1]); from pathlib import Path; from pdf_forms import FormMaker; FormMaker().say(50, 40, 'Membership form', 20).say(50, 100, 'Full name: ____________________').say(50, 130, 'Phone: ____________________').save(Path(sys.argv[2]))";
    const made = spawnSync(paths.pythonBin, ["-c", make, path.join(repoRoot, "tests"), target], { encoding: "utf8" });
    assert.equal(made.status, 0, made.stderr);
    const office = createOffice(new AdapterBridge(paths), { root: folder, withFolder: (work) => work(folder) });
    const work = box(() => office.readBlanks(fs.readFileSync(target)));
    assert.match((await ask(work)).text, /\*\*Page 1\*\*\n- Full name: Nadia Fortin \[1\]\n- Phone: 418 555-0123 \[2\]/);
  });
});
