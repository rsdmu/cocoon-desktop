// « Put these invoices in a sheet »: one line for each, totals by formula, where each value was read, and what to check.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { device, p, root, saying, setup } from "./_box.mjs";
import { load } from "./_dist.mjs";

const { docFor, changesFor, opsOf } = await load("gateway/http/scope.js");
const { GatewayError } = await load("gateway/ports.js");
const { createBus } = await load("gateway/bus.js");
const { createDocs } = await load("gateway/docs.js");

const page = (...lines) => ({ kind: "source", mime: "application/pdf", pages: [{ number: 1, text: lines.join("\n"), ocr: false }] });
const roof = page("Toitures Belair inc.", "Invoice no. 2041", "Invoice date: 2026-04-03", "Bill to: Cedar Housing", "Subtotal | $500.00", "GST | $25.00", "QST | $49.88", "Total | $574.88");
const tools = page("Harbour Tools Ltd.", "Invoice no. 77", "Invoice date: 2026-04-05", "Bill to: Cedar Housing", "Subtotal | CA$100.00", "HST | CA$15.00", "Total | CA$115.00");
const host = page("Northwind Hosting LLC", "Invoice no. N-9", "Invoice date: 2026-04-09", "Bill to: Cedar Housing", "Total | US$40.00");
const folder = path.join(fs.realpathSync(root), "invoices");
fs.mkdirSync(folder, { recursive: true });

function box(contents, model = saying("| Item | Amount |\n|---|---|\n| One | 10 |")) {
  const at = Object.fromEntries(Object.entries(contents).map(([name, content]) => [path.join(folder, name), content]));
  const work = setup({ model, allowed: folder, opened: at, texts: Object.fromEntries(Object.keys(at).map((name) => [name, "Some words."])) });
  const open = work.files.open;
  work.files.open = async (target) => (at[target] instanceof Error ? Promise.reject(at[target]) : open(target));
  return work;
}
const file = (name) => ({ kind: "file", path: path.join(folder, name), name });
const send = (work, names, request = "Put these invoices in a spreadsheet") => work.ask(request, { attachments: names.map(file) });
const sheetOf = (work, m) => work.docs.get(m.docId).content.sheets[0];
const shown = (sheet) => sheet.rows.map((row) => row.map(({ value }) => value));

describe("invoices into a sheet", () => {
  it("one line for each, amounts as numbers, totals as formulas, and no model", async () => {
    const work = box({ "roof.pdf": roof, "tools.pdf": tools });
    const m = await send(work, ["roof.pdf", "tools.pdf"]);
    const sheet = sheetOf(work, m);
    assert.deepEqual(shown(sheet), [
      ["Date", "Seller", "Invoice no.", "Before tax", "GST/HST", "QST", "Total", "Currency", "File", "To check"],
      ["2026-04-03", "Toitures Belair inc.", "2041", 500, 25, 49.88, 574.88, "CAD", "roof.pdf", null],
      ["2026-04-05", "Harbour Tools Ltd.", "77", 100, 15, null, 115, "CAD", "tools.pdf", null],
      ["Total", null, null, 600, 40, 49.88, 689.88, "CAD"],
    ]);
    assert.deepEqual(sheet.rows[3].slice(3, 7).map(({ formula }) => formula), ["=SUM(D2:D3)", "=SUM(E2:E3)", "=SUM(F2:F3)", "=SUM(G2:G3)"]);
    assert.equal(m.text, "I made the sheet “Invoices”. The totals are formulas.");
    assert.equal(work.model.calls.length, 0);
    assert.deepEqual(m.steps.map(({ kind, status }) => [kind, status]), [["read", "done"], ["read", "done"]]);
  });

  it("each value says where it was read, and no total does", async () => {
    const work = box({ "roof.pdf": roof });
    const sheet = sheetOf(work, await send(work, ["roof.pdf"]));
    const from = { sourcePath: path.join(folder, "roof.pdf"), fileName: "roof.pdf", location: "page 1" };
    assert.deepEqual(sheet.rows[1][4].from, { ...from, excerpt: "GST | $25.00" });
    assert.deepEqual(sheet.rows[1].map((cell) => Boolean(cell.from)), [true, true, true, true, true, true, true, false, true, false]);
    assert.ok([...sheet.rows[0], ...sheet.rows[2]].every((cell) => !cell.from));
  });

  it("in French, for a French request", async () => {
    const work = box({ "toit.pdf": page("Toitures Belair inc.", "Facture no 2041", "Date : 3 avril 2026", "Facturé à : Coop du Parc", "Sous-total | 500,00 $", "TPS | 25,00 $", "TVQ | 49,88 $", "Total | 584,88 $") });
    const m = await send(work, ["toit.pdf"], "Mets ces factures dans une feuille de calcul");
    const [heads, line] = shown(sheetOf(work, m));
    assert.deepEqual(heads, ["Date", "Vendeur", "No de facture", "Avant taxes", "TPS/TVH", "TVQ", "Total", "Devise", "Fichier", "À vérifier"]);
    assert.match(line.at(-1), /^Le montant avant taxes et les taxes font 574,88\s\$, mais le total dit 584,88\s\$\.$/);
    assert.match(m.text, /^J’ai préparé la feuille «\s?Factures\s?»\. Les totaux sont des formules\.\n\nUne ligne contient quelque chose à vérifier/);
  });

  it("one total for each currency", async () => {
    const work = box({ "roof.pdf": roof, "host.pdf": host });
    const sheet = sheetOf(work, await send(work, ["roof.pdf", "host.pdf"]));
    assert.deepEqual(shown(sheet).slice(3).map((row) => [row[0], row[6], row[7]]), [["Total CAD", 574.88, "CAD"], ["Total USD", 40, "USD"]]);
    assert.equal(sheet.rows[4][6].formula, '=SUMIF(H2:H3,"USD",G2:G3)');
  });

  it("an invoice given twice is one line, with both files, and the answer says it", async () => {
    const work = box({ "roof.pdf": roof, "copy.pdf": roof, "tools.pdf": tools });
    const m = await send(work, ["roof.pdf", "copy.pdf", "tools.pdf"]);
    const rows = shown(sheetOf(work, m));
    assert.equal(rows.length, 4);
    assert.deepEqual([rows[1][8], rows[1][9], rows[3][6]], ["roof.pdf, copy.pdf", "Given more than once, counted once.", 689.88]);
    assert.ok(m.text.includes("Given more than once, and counted once:\n- roof.pdf + copy.pdf"));
  });

  it("two that may be the same keep both lines, and both are counted and told", async () => {
    const noNumber = page("Harbour Tools Ltd.", "Date: 2026-04-05", "Bill to: Cedar Housing", "Total | CA$115.00");
    const work = box({ "tools.pdf": tools, "slip.pdf": noNumber });
    const m = await send(work, ["tools.pdf", "slip.pdf"]);
    const rows = shown(sheetOf(work, m));
    assert.match(rows[2].at(-1), /^Perhaps the same invoice as line 2: the total counts both\./);
    assert.equal(rows[3][5], 230);
    assert.ok(m.text.includes("the total counts both:\n- tools.pdf + slip.pdf"));
  });

  it("the same number and total on two dates are two invoices, both counted and told", async () => {
    const bill = (day) => page("Harbour Tools Ltd.", "Invoice no. 001", `Invoice date: ${day}`, "Bill to: Cedar Housing", "Total | CA$500.00");
    for (const [locale, note, told] of [["en", /^Perhaps the same invoice as line 2/, "the total counts both:"], ["fr", /^Peut-être la même facture/, "le total compte les deux :"]]) {
      const work = setup({ model: saying("x"), values: { locale }, allowed: folder, opened: { [path.join(folder, "y1.pdf")]: bill("2025-01-05"), [path.join(folder, "y2.pdf")]: bill("2026-01-05") }, texts: { "y1.pdf": "words", "y2.pdf": "words" } });
      const m = await send(work, ["y1.pdf", "y2.pdf"], locale === "fr" ? "Mets ces factures dans une feuille de calcul" : undefined);
      const rows = shown(sheetOf(work, m));
      assert.equal(rows.length, 4);
      assert.equal(rows[3][3], 1000);
      assert.match(rows[2].at(-1), note);
      assert.ok(m.text.includes(`${told}\n- y1.pdf + y2.pdf`), m.text);
    }
  });

  it("an invoice and the one that corrects it keep both lines, and it is told", async () => {
    const bill = (total) => page("Harbour Tools Ltd.", "Invoice no. 9", "Invoice date: 2026-04-05", "Bill to: Cedar Housing", `Total | CA$${total}`);
    const work = box({ "nine.pdf": bill("115.00"), "nine-new.pdf": bill("230.00") });
    const m = await send(work, ["nine.pdf", "nine-new.pdf"]);
    const sheet = sheetOf(work, m);
    assert.match(sheet.rows[2].at(-1).value, /^Perhaps the same invoice as line 2: the total counts both\./);
    assert.match(m.text, /- nine\.pdf \+ nine-new\.pdf/);
  });

  it("a credit note is taken off the total, and an estimate is not in it", async () => {
    const credit = page("Harbour Tools Ltd.", "Credit note no. 77", "Date: 2026-04-08", "Bill to: Cedar Housing", "Subtotal | CA$20.00", "HST | CA$3.00", "Total | CA$23.00");
    const estimate = page("Harbour Tools Ltd.", "ESTIMATE", "Date: 2026-04-09", "Subtotal | CA$100.00", "HST | CA$15.00", "Total | CA$115.00");
    const work = box({ "tools.pdf": tools, "credit.pdf": credit, "estimate.pdf": estimate });
    const sheet = sheetOf(work, await send(work, ["tools.pdf", "credit.pdf", "estimate.pdf"]));
    assert.deepEqual(shown(sheet).map((row) => row.slice(3, 7)), [["Before tax", "GST/HST", "Total", "Currency"], [100, 15, 115, "CAD"], [-20, -3, -23, "CAD"], [null, null, null, null], [80, 12, 92, "CAD"]]);
    assert.deepEqual(sheet.rows.slice(1, 4).map((row) => row.at(-1).value), [null, "A credit note: its amounts are taken off the total.", "An estimate or an order, not an invoice: $115.00 is not counted."]);
  });

  it("amounts with two readings keep their line, empty, with both", async () => {
    const work = box({ "tools.pdf": tools, "row.pdf": page("Pine Rentals Inc.", "Invoice no. 4", "Subtotal GST QST Total", "1 112.04 55.60 110.93 1 278.57") });
    const sheet = sheetOf(work, await send(work, ["tools.pdf", "row.pdf"]));
    assert.equal(sheet.rows[2][6].value, null);
    assert.match(sheet.rows[2].at(-1).value, /Total: which one, \$1,278\.57 \/ \$278\.57\?/);
    assert.equal(shown(sheet)[3][6], 115);
  });

  it("the same rent every month is several invoices", async () => {
    const rent = (number, day) => page("Pine Rentals Inc.", `Invoice no. ${number}`, `Invoice date: ${day}`, "Bill to: Cedar Housing", "Total | CA$900.00");
    const work = box({ "may.pdf": rent("R-5", "2026-05-01"), "june.pdf": rent("R-6", "2026-06-01") });
    const rows = shown(sheetOf(work, await send(work, ["may.pdf", "june.pdf"])));
    assert.ok(!rows[0].includes("Before tax"), "a column where nothing was found would end in 0");
    assert.deepEqual([rows.length, rows[3][3], rows[2].at(-1)], [4, 1800, "Only the total was found, no tax."]);
  });

  it("a file that cannot be read keeps its line, with the reason", async () => {
    const locked = new GatewayError("unsupported", { en: "This file is protected by a password.", fr: "Ce fichier est protégé par un mot de passe." });
    const work = box({ "roof.pdf": roof, "locked.pdf": locked, "odd.pdf": new Error("boom"), "poem.pdf": page("Roses are red") });
    const m = await send(work, ["locked.pdf", "roof.pdf", "odd.pdf", "poem.pdf"]);
    const rows = shown(sheetOf(work, m));
    assert.deepEqual([1, 3, 4].map((i) => [rows[i][6], rows[i][8], rows[i][9]]), [[null, "locked.pdf", "This file is protected by a password."], [null, "odd.pdf", "This file could not be read."], [null, "poem.pdf", "No amount of an invoice found in this file."]]);
    assert.equal(rows[5][6], 574.88);
    assert.ok(m.text.includes("- locked.pdf: This file is protected by a password."));
    assert.equal(m.steps.filter((step) => step.status === "failed").length, 2);
  });

  it("a picture says to check its amounts, unless they add up", async () => {
    const seen = (content) => ({ ...content, pages: content.pages.map((one) => ({ ...one, ocr: true })) });
    const work = box({ "a.jpg": seen(roof), "b.jpg": seen(host) });
    const rows = shown(sheetOf(work, await send(work, ["a.jpg", "b.jpg"])));
    assert.deepEqual([rows[1].at(-1), rows[2].at(-1)], [null, "Read from a picture: check the amounts. Only the total was found, no tax."]);
  });

  it("files that are no invoices get the ordinary answer", async () => {
    const work = box({ "poem.pdf": page("Roses are red") });
    const m = await send(work, ["poem.pdf"]);
    assert.ok(work.model.calls.length > 0);
    assert.equal(m.steps.filter((step) => step.kind === "read").length, 1);
  });

  it("any other request gets the ordinary answer", async () => {
    const work = box({ "roof.pdf": roof }, saying("A roof."));
    await send(work, ["roof.pdf"], "Summarize these invoices");
    assert.ok(work.model.calls.length > 0);
  });

  it("reads the open invoice when none is attached", async () => {
    const work = box({});
    work.start({ kind: "text", blocks: ["Harbour Tools Ltd.", "Invoice no. 77", "Bill to: Cedar", "Total: CA$115.00"].map((text, i) => p(`b${i}`, text)) }, "Invoice 77");
    const m = await work.ask("Put this invoice in a spreadsheet");
    assert.equal(shown(sheetOf(work, m))[1][3], 115);
  });

  it("stops when it is stopped, and makes no sheet", async () => {
    const work = box({ "roof.pdf": roof });
    work.files.open = () => new Promise(() => undefined);
    const { assistant } = work.engine.send(work.session.id, { text: "Put these invoices in a spreadsheet", attachments: [file("roof.pdf")] }, device);
    const end = work.ended(assistant.id);
    await new Promise((r) => setTimeout(r, 20));
    work.engine.stop(assistant.id);
    assert.equal((await end).status, "stopped");
    assert.equal(work.sessions.get(work.session.id).docs.length, 0);
  });

  it("opens no other file once it is stopped", async () => {
    const names = Array.from({ length: 6 }, (_, i) => `roof-${i}.pdf`);
    const work = box(Object.fromEntries(names.map((name) => [name, roof])));
    const opened = [];
    let open = () => undefined;
    work.files.open = (target) => new Promise((done) => { opened.push(target); open = () => done({ title: "a", content: roof, warnings: [], sourcePath: target, sourceSha256: "x" }); });
    const { assistant } = work.engine.send(work.session.id, { text: "Put these invoices in a spreadsheet", attachments: names.map(file) }, device);
    const end = work.ended(assistant.id);
    await new Promise((r) => setTimeout(r, 20));
    work.engine.stop(assistant.id);
    open();
    await end;
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(opened.length, 2);
  });

  it("takes fifty files, and says how many when there are more", async () => {
    const names = Array.from({ length: 51 }, (_, i) => `n${i}.pdf`);
    const work = box(Object.fromEntries(names.map((name, i) => [name, page(`Shop number ${"abcdefghij"[i % 10]}${"klmnopqrst"[Math.floor(i / 10)]} inc.`, `Invoice no. ${100 + i}`, "Invoice date: 2026-04-03", "Total: CA$1.00")])));
    assert.throws(() => work.engine.send(work.session.id, { text: "Put these invoices in a spreadsheet", attachments: names.map(file) }, device), (e) => /50/.test(e.words.en) && /50/.test(e.words.fr));
    const sheet = sheetOf(work, await send(work, names.slice(0, 50)));
    assert.equal(sheet.rows.length, 52);
    assert.equal(sheet.rows.at(-1).find(({ formula }) => formula).value, 50);
  });
});

describe("invoices dropped in the window", () => {
  const drop = (work, name, content) => {
    const { uploadId } = work.docs.putUpload(name, Buffer.from(`%PDF ${name}`));
    work.files.openUpload = async (given, bytes) => ({ title: given, content, warnings: [], sourcePath: null, sourceSha256: null, given: bytes.toString() });
    return { kind: "upload", uploadId, name };
  };
  const kept = (work) => work.vault.list("docuploads");

  it("are kept with their sheet, and deleted with the conversation", async () => {
    const work = box({});
    const one = drop(work, "roof.pdf", roof);
    const m = await work.ask("Put these invoices in a spreadsheet", { attachments: [one] });
    assert.equal(sheetOf(work, m).rows[1][6].from.sourcePath, `upload:${one.uploadId}`);
    assert.equal(kept(work).length, 1);
    work.sessions.remove(work.session.id);
    assert.deepEqual(kept(work), []);
  });

  it("open again once Cocoon was started again, from the conversation alone, and never for a phone", async () => {
    const work = box({});
    const one = drop(work, "roof.pdf", roof);
    await work.ask("Put these invoices in a spreadsheet", { attachments: [one] });
    const { vault, files, sessions, settings, session } = work;
    const again = createDocs({ vault, bus: createBus(), files, grants: {}, sessions, settings, examplePath: () => "" });
    assert.deepEqual(again.getUpload(one.uploadId, session.id), { name: "roof.pdf", bytes: Buffer.from("%PDF roof.pdf") });
    assert.throws(() => again.getUpload(one.uploadId), { code: "not_found" });
    assert.throws(() => again.getUpload(one.uploadId, sessions.create({ origin: "desktop" }).id), { code: "not_found" });
    await assert.rejects(again.open(session.id, { uploadId: one.uploadId, kept: false }), { code: "not_found" });
    assert.equal((await again.open(session.id, { uploadId: one.uploadId })).title, "roof");
  });

  it("keeps nothing of a file that made no sheet", async () => {
    const work = box({});
    await work.ask("Put these invoices in a spreadsheet", { attachments: [drop(work, "poem.pdf", page("Roses are red"))] });
    assert.deepEqual(kept(work), []);
  });
});

describe("the source of a cell on a phone", () => {
  const phone = { narrow: true };
  const wide = { narrow: false };
  it("is the name of the file, and comes back whole when the phone changes the cell", async () => {
    const work = box({ "roof.pdf": roof });
    const m = await send(work, ["roof.pdf"]);
    const doc = work.docs.get(m.docId);
    const seen = docFor(phone, doc);
    assert.ok(!JSON.stringify(seen).includes(folder));
    assert.equal(docFor(wide, doc), doc);
    const cell = seen.content.sheets[0].rows[1][6];
    assert.equal(cell.from.sourcePath, "roof.pdf");
    const sheetId = doc.content.sheets[0].id;
    const [back] = opsOf(phone, doc, [{ op: "set_cells", sheetId, cells: [{ row: 1, col: 6, cell: { ...cell, bold: true } }, { row: 1, col: 5, cell: { value: 1, from: { ...cell.from, fileName: "/etc/other" } } }] }]);
    assert.equal(back.cells[0].cell.from.sourcePath, path.join(folder, "roof.pdf"));
    assert.equal(back.cells[1].cell.from, undefined);
    const set = { changes: [{ id: "c", op: { op: "set_cells", sheetId, cells: [{ row: 1, col: 6, cell: doc.content.sheets[0].rows[1][6] }] } }] };
    assert.ok(!JSON.stringify(changesFor(phone, set)).includes(folder));
  });
});
