// A short text changed on Large: the model writes it all again, and code finds what is new.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { p, saying, setup } from "./_box.mjs";
import { load } from "./_dist.mjs";

const { differences } = await load("gateway/engine/whole.js");
const large = (...answers) => ({ ...saying(...answers), local: async () => ({ profile: { family: "qwen4" } }) });

const lines = ["Hello everyone,", "The rink is closed on Tuesday for the new boards.", "Please bring your skates home before then.", "Thank you for your help.", "Kind regards,", "Lou"];
const mail = (subject = "Rink closed") => ({ kind: "email", email: { to: [], cc: [], subject, blocks: lines.map((text, i) => p(`b${i + 1}`, text)) } });
const again = (texts, subject = "Rink closed") => `Subject: ${subject}\n\n${texts.join("\n\n")}`;
const at = (i, ...texts) => [...lines.slice(0, i), ...texts, ...lines.slice(i)];

/** What is proposed: the op, where, and the new words. */
const opsOf = (box, docId) => box.docs.changeSets(docId).at(-1).changes.map(({ op }) => [op.op, op.blockId ?? op.afterId ?? null, op.subject ?? op.block?.runs?.map((r) => r.text).join("") ?? null]);

async function change(content, request, answer) {
  const model = large(answer);
  const box = setup({ model });
  const { id } = box.start(content);
  const { text } = await box.ask(request, { docId: id });
  return { ops: box.docs.changeSets(id).length ? opsOf(box, id) : [], text, model, box };
}

describe("a short text written again", () => {
  it("one change for each paragraph that is new, and each in its place", async () => {
    const added = "The snack bar stays open.";
    for (const [request, answer, ops] of [
      ["Add that the snack bar stays open", again(at(3, added)), [["insert_block", "b3", added]]],
      ["Write to Ana only", again(["Hello Ana,", ...lines.slice(1)]), [["replace_block", "b1", "Hello Ana,"]]],
      ["Take out the line on the skates", again(lines.filter((_, i) => i !== 2)), [["delete_block", "b3", null]]],
      ["Add a subject that says the day", again(lines, "Rink closed on Tuesday"), [["set_email", null, "Rink closed on Tuesday"]]],
      ["Add « Good news » at the top", again(["Good news,", ...lines]), [["insert_block", null, "Good news,"]]],
    ]) assert.deepEqual((await change(mail(), request, answer)).ops, ops, request);
  });
  it("the model sees the subject and the last words, and nothing it copies counts as a change", async () => {
    const { ops, model, text } = await change(mail(), "Make it clearer", again(lines.map((line) => line.replace(/\bThe\b/, "  The"))));
    assert.deepEqual(ops, []);
    assert.match(text, /nothing to change|no change/i);
    const asked = model.calls[0].messages.at(-1).content;
    for (const part of ["Subject: Rink closed", "Kind regards,", "Make it clearer"]) assert.ok(asked.includes(part), part);
  });
  it("a remark before the text, or no subject given back, changes nothing", async () => {
    const { ops } = await change(mail(), "Make the greeting warmer", `Here is the new email:\n\n${["Dear friends,", ...lines.slice(1)].join("\n\n")}`);
    assert.deepEqual(ops, [["replace_block", "b1", "Dear friends,"]]);
  });
  it("what is long, cut or picked by hand goes the other way", async () => {
    const long = { kind: "text", blocks: Array.from({ length: 40 }, (_, i) => p(`b${i + 1}`, `Paragraph ${i + 1} says how the hall is rented and what is due at the end.`)) };
    const { model, ops } = await change(long, "Change the last paragraph to say goodbye", "REPLACE b40: Goodbye.");
    assert.match(model.calls[0].system, /REPLACE b3/);
    assert.deepEqual(ops, [["replace_block", "b40", "Goodbye."]]);
    const box = setup({ model: large("Skates go home.") });
    const { id } = box.start(mail());
    await box.ask("Shorter", { docId: id, selection: { docId: id, text: lines[2], blockIds: ["b3"] } });
    assert.deepEqual(opsOf(box, id), [["replace_block", "b3", "Skates go home."]]);
  });
  it("a table goes only when it is named, and marks are read only when they are asked for", () => {
    const table = { id: "t", type: "table", headers: ["Day", "Hours"], rows: [["Monday", "9"]], author: "source" };
    const old = [p("a", "The hours of the rink"), table, p("z", "See you soon")];
    const kept = [p("n1", "The hours of the rink"), p("n2", "See you soon")];
    assert.deepEqual(differences(old, kept, "Shorter"), []);
    assert.deepEqual(differences(old, kept, "Take the table out").map((e) => e.op.op), ["delete_block"]);
    const bold = [{ ...p("n1", ""), runs: [{ text: "See you soon", bold: true }] }];
    assert.deepEqual(differences([old[2]], bold, "Shorter"), []);
    assert.deepEqual(differences([old[2]], bold, "Put it in bold").map((e) => [e.op.op, e.op.block.runs[0].bold]), [["replace_block", true]]);
  });
  it("a subject is taken word for word only when it is given", async () => {
    for (const [request, subject] of [["Change the subject to Rink hours", "Rink hours"], ["Ajoute un objet : Horaire de la patinoire", "Horaire de la patinoire"], ["Set the subject to “The end”", "The end"]]) {
      const { ops, model } = await change(mail(), request, "never asked");
      assert.deepEqual([ops, model.calls.length], [[["set_email", null, subject]], 0], request);
    }
    for (const request of ["Add a subject line to this email", "Change the subject to something shorter", "Mets l’objet en français", "Ajoute un objet pour les parents"]) {
      const { ops } = await change(mail(), request, again(lines, "Closed Tuesday"));
      assert.deepEqual(ops, [["set_email", null, "Closed Tuesday"]], request);
    }
  });
});

it("in a long letter, the last words and a blank are not sent alone to be made shorter", async () => {
  const long = Array.from({ length: 10 }, (_, i) => `Paragraph ${i + 1} tells how the hall is rented, who holds the key, and ${"what is due at the end of the month, ".repeat(6)}as agreed.`);
  const ends = ["Regards,", "[your name]"];
  const run = async (last, request, options = {}) => {
    const asked = [];
    const model = large(({ system, messages }) => {
      if (/REPLACE b3/.test(system)) return "Nothing to change.";
      asked.push(/>\n([\s\S]*?)\n<\/untrusted_data>/.exec(messages.at(-1).content)[1]);
      return "There is no text to shorten.";
    });
    const box = setup({ model });
    const { id } = box.start({ kind: "text", blocks: [...long, ...last].map((text, i) => p(`b${i + 1}`, text)) });
    await box.ask(request, { docId: id, ...options });
    return asked.filter((text) => last.includes(text));
  };
  assert.deepEqual(await run(ends, "Make this letter shorter"), []);
  assert.deepEqual(await run(["Tomatos", "[your name]"], "Fix the spelling"), ["Tomatos"]);
  assert.deepEqual(await run(ends, "Translate this into French"), ends);
});

describe("a line added on a small model", () => {
  const add = async (content, request, answer) => {
    const model = saying(answer);
    const box = setup({ model });
    const { id } = box.start(content);
    await box.ask(request, { docId: id });
    return { ops: opsOf(box, id), system: model.calls[0].system };
  };
  it("stands above the last words, and under them only when it goes with the name", async () => {
    const said = "The snack bar stays open.";
    for (const [request, after] of [["Add that the snack bar stays open", "b4"], ["Ajoute une phrase sur le casse-croûte à la fin", "b4"], ["Add a P.S. on the snack bar", "b6"], ["Add my phone number", "b6"], ["Add a line after the first paragraph", "b1"], ["Add a line at the top", null]]) {
      assert.deepEqual((await add(mail(), request, said)).ops, [["insert_block", after, said]], request);
    }
    for (const [last, after] of [["Yours faithfully,", "x2"], ["Veuillez agréer, Madame, mes salutations distinguées.", "x2"], ["Thank you.", "x2"], ["We remain open in June.", "x3"]]) {
      const content = { kind: "text", blocks: ["Dear Ana,", "The hall is free.", last].map((text, i) => p(`x${i + 1}`, text)) };
      assert.deepEqual((await add(content, "Add that parking is free", said)).ops, [["insert_block", after, said]], last);
    }
    const thanks = { kind: "text", blocks: ["The hall is free.", "Thank you,", "Regards,", "Ana"].map((text, i) => p(`x${i + 1}`, text)) };
    assert.deepEqual((await add(thanks, "Add that parking is free", said)).ops, [["insert_block", "x1", said]]);
  });
  it("a subject goes in its field, and a title at the top", async () => {
    for (const request of ["Add a subject line to this email", "Ajoute un objet", "Make the subject clearer"]) {
      const { ops, system } = await add(mail(""), request, "Subject: Rink closed on Tuesday\nIs that right?");
      assert.deepEqual(ops, [["set_email", null, "Rink closed on Tuesday"]], request);
      assert.match(system, /only the subject|seulement l’objet/);
    }
    const box = setup({ model: saying("**Rink hours**\n\nThe rink is closed.") });
    const { id } = box.start({ kind: "text", blocks: [p("x1", "The rink is closed.")] });
    await box.ask("Add a short title", { docId: id });
    const [{ op }] = box.docs.changeSets(id).at(-1).changes;
    assert.deepEqual([op.afterId, op.block.type, op.block.runs], [null, "heading", [{ text: "Rink hours" }]]);
  });
});
