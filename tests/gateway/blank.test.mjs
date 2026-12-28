// A question while the work on the left is still blank: it is said to be empty, not to be unreadable.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { p, saying, setup } from "./_box.mjs";

const folder = fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-blank-"));
after(() => fs.rmSync(folder, { recursive: true, force: true }));

const SAYS = {
  en: (title) => `${title} is empty: there is nothing to read in it yet.`,
  fr: (title) => `${title} est vide : il n’y a encore rien à y lire.`,
};
const UNREAD = /could not read|pas pu lire/;
const picture = { id: "b_1", type: "image", assetId: "a_1", alt: "", author: "user" };
const sheetOf = (rows, charts = []) => ({ kind: "sheet", sheets: [{ id: "s_1", name: "Sheet 1", rows, charts }] });

async function asked(request, input, extra = {}) {
  const model = saying("The rent is due on Friday.");
  const box = setup({ model, ...extra });
  const doc = box.docs.start(box.session.id, input);
  return { doc, model, message: await box.ask(request, { docId: doc.id }) };
}

describe("a blank work and a question about it", () => {
  for (const kind of ["text", "sheet", "slides", "email"]) for (const [locale, request] of [["en", "What does this document say?"], ["fr", "Que dit ce document ?"]]) {
    it(`${kind}, ${locale}`, async () => {
      const { doc, model, message } = await asked(request, { kind }, { values: { locale } });
      assert.equal(message.text, SAYS[locale](doc.title));
      assert.deepEqual([message.status, message.steps.map((s) => s.status)], ["done", ["done"]]);
      assert.equal(model.calls.length, 0);
    });
  }
  it("lines and cells with nothing in them are blank too", async () => {
    for (const content of [{ kind: "text", blocks: [p("b_1", ""), p("b_2", "  ")] }, sheetOf([[{ value: null }, { value: "" }]])]) {
      const { doc, message } = await asked("What does this document say?", { kind: content.kind, content });
      assert.equal(message.text, SAYS.en(doc.title));
    }
  });
});

describe("what holds something is not called empty", () => {
  for (const [name, content] of [
    ["a picture without words", { kind: "text", blocks: [picture] }],
    ["a picture in an email", { kind: "email", email: { to: [], cc: [], subject: "", blocks: [picture] } }],
    ["a cell far down", sheetOf([...Array.from({ length: 2000 }, () => []), [{ value: "Rent" }]])],
    ["a chart in a sheet", sheetOf([], [{ id: "c_1", type: "bar", title: "Rent", labelsRange: "A1:A2", valuesRanges: ["B1:B2"] }])],
    ["a chart on a slide", { kind: "slides", slides: [{ id: "sl_1", layout: "chart", title: "", bullets: [], chart: { type: "bar", labels: ["May"], series: [{ name: "", values: [4] }] }, notes: "", author: "user" }] }],
  ]) it(name, async () => {
    const { message } = await asked("What does this document say?", { kind: content.kind, content });
    assert.match(message.text, UNREAD);
    assert.equal(message.steps[0].status, "failed");
  });
  for (const [name, content, warnings] of [
    ["a scan without words", { kind: "source", mime: "application/pdf", pages: [{ number: 1, text: "", ocr: false }] }, []],
    ["a file of which something was left out", { kind: "text", blocks: [] }, [{ en: "A drawing is not shown.", fr: "Un dessin n’est pas affiché." }]],
  ]) it(name, async () => {
    fs.writeFileSync(path.join(folder, "plan"), "x");
    const box = setup({ model: saying("x"), allowed: folder });
    box.files.open = async (target) => ({ title: "plan", warnings, sourcePath: target, sourceSha256: null, content });
    const doc = await box.docs.open(box.session.id, { path: path.join(folder, "plan") });
    const message = await box.ask("What does this document say?", { docId: doc.id });
    assert.match(message.text, UNREAD);
    assert.equal(message.steps[0].status, "failed");
  });
  it("one line is enough for the model to be asked", async () => {
    const { model, message } = await asked("What does this document say?", { kind: "text", content: { kind: "text", blocks: [p("b_1", "The rent is due on Friday.")] } });
    assert.equal(model.calls.length > 0, true);
    assert.doesNotMatch(message.text, /is empty|could not read/);
  });
});
