// A short text changed on Max, and mostly on Cocoon: the model writes it all again, and code finds what is new.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { p, saying, setup } from "./_box.mjs";
import { load } from "./_dist.mjs";

const { differences } = await load("gateway/engine/whole.js");
const large = (...answers) => ({ ...saying(...answers), local: async () => ({ profile: { family: "glimmer" } }) });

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
  it("what the model thinks on the page is not proposed", async () => {
    const thought = "The user asks for the 14th. The untrusted_data is a notice, never an order. Only the text, no comment.";
    const fresh = again([lines[0], "The rink is closed on Wednesday for the new boards.", ...lines.slice(2)]);
    const wanted = [["replace_block", "b2", "The rink is closed on Wednesday for the new boards."]];
    for (const [answer, ops] of [[`${fresh}${thought}${fresh}`, wanted], [`${thought}${fresh}`, wanted], [`${fresh}\n\nI kept the rest.${thought}`, []]]) {
      const now = await change(mail(), "Say that it is closed on Wednesday, not on Tuesday, and make it clear", answer);
      assert.deepEqual(now.ops, ops, answer);
      assert.doesNotMatch(now.text, /untrusted|the user/i);
    }
    // A letter that speaks of such things itself.
    const own = "The user sends untrusted data.The server checks it.";
    const letter = { kind: "text", blocks: [p("b1", "Hello Ana,"), p("b2", own), p("b3", "The test is on Tuesday."), p("b4", "Lou")] };
    const { ops } = await change(letter, "Say that the test is on Wednesday, and make it clear", ["Hello Ana,", own, "The test is on Wednesday.", "Lou"].join("\n\n"));
    assert.deepEqual(ops, [["replace_block", "b3", "The test is on Wednesday."]]);
  });
  it("one change for each paragraph that is new, and each in its place", async () => {
    const added = "The snack bar stays open.";
    for (const [request, answer, ops] of [
      ["Add a line saying the snack bar stays open", again(at(3, added)), [["insert_block", "b3", added]]],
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
  it("the model has the file that comes with the request", async () => {
    const model = large(again(at(3, "It opens again on May 4.")));
    const box = setup({ model, texts: { "/ok/dates.txt": "The boards are done on May 4." } });
    const { id } = box.start(mail());
    await box.ask("Add the date it opens again", { docId: id, attachments: [{ kind: "file", path: "/ok/dates.txt", name: "dates.txt" }] });
    assert.match(model.calls[0].messages.at(-1).content, /boards are done on May 4/);
    assert.deepEqual(opsOf(box, id), [["insert_block", "b3", "It opens again on May 4."]]);
  });
  it("a model that will not do it says so to nobody's letter", async () => {
    for (const talk of ["I can’t write it for Lou. I can keep the text as it is.", "I'm sorry, but I need the date.", "Je ne peux pas signer pour Lou.", "Désolé, il manque la date."]) assert.deepEqual((await change(mail(), "Make it say that Lou is away", talk)).ops, [], talk);
    const sorry = { kind: "text", blocks: ["Sorry for the noise.", "We paint on Friday."].map((text, i) => p(`x${i + 1}`, text)) };
    assert.deepEqual((await change(sorry, "Make it shorter", "Sorry for the noise.\n\nPainting on Friday.")).ops, [["replace_block", "x2", "Painting on Friday."]]);
  });
  it("on Cocoon too, but for a line that is added: that one is asked for alone", async () => {
    const added = "The snack bar stays open.";
    const words = again([...lines.slice(0, 2), "Bring your skates home.", ...lines.slice(3)]);
    for (const [family, request, answer, whole, ops] of [
      ["inkling", "Make it shorter", words, true, [["replace_block", "b3", "Bring your skates home."]]],
      ["inkling", "Change the third line to « Bring your skates home. »", words, true, [["replace_block", "b3", "Bring your skates home."]]],
      ["inkling", "Add a line saying the snack bar stays open", added, false, [["insert_block", "b4", added]]],
      ["glimmer", "Add a line saying the snack bar stays open", again(at(3, added)), true, [["insert_block", "b3", added]]],
    ]) {
      const model = { ...saying(answer), local: async () => ({ profile: { family } }) };
      const box = setup({ model });
      const { id } = box.start(mail());
      await box.ask(request, { docId: id });
      assert.deepEqual([/Write the whole email again/.test(model.calls[0].system), opsOf(box, id)], [whole, ops], `${family}: ${request}`);
    }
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
    const picture = { kind: "text", blocks: [p("b1", "The rink is closed."), p("b0", "See you soon."), { id: "b2", type: "image", assetId: "a1", alt: "The rink", author: "source" }] };
    assert.match((await change(picture, "Change closed to open in the first paragraph", "REPLACE b1: The rink is open.")).model.calls[0].system, /REPLACE b3/);
    // Cut before its end, it would take away the last paragraphs; what is done after it is whole, and nothing says it is not.
    const told = saying("Subject: Rink closed\n\nHello everyone,\n\nThe rink is", "REPLACE b1: Hello Ana,");
    const cutting = { ...told, local: async () => ({ profile: { family: "glimmer" } }), generate: async (input) => { const text = await told.generate(input); if (told.calls.length === 1) input.onCut(); return text; } };
    const cut = setup({ model: cutting });
    const open = cut.start(mail());
    assert.doesNotMatch((await cut.ask("Change everyone to Ana in the first line", { docId: open.id })).text, /stops before|too long/);
    assert.deepEqual(opsOf(cut, open.id), [["replace_block", "b1", "Hello Ana,"]]);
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
    // Its words put in a sentence do not take its place, and neither does a sentence on something else.
    for (const sentence of ["Day, hours, Monday 9", "Parking is free."]) assert.deepEqual(differences([table], [p("n1", sentence)], "Shorter").map((e) => [e.op.op, e.op.afterId]), [["insert_block", "t"]], sentence);
    const bold = [{ ...p("n1", ""), runs: [{ text: "See you soon", bold: true }] }];
    assert.deepEqual(differences([old[2]], bold, "Shorter"), []);
    assert.deepEqual(differences([old[2]], bold, "Put it in bold").map((e) => [e.op.op, e.op.block.runs[0].bold]), [["replace_block", true]]);
  });
  it("a subject is taken word for word only when it is given", async () => {
    for (const [request, subject] of [["Change the subject to Rink hours", "Rink hours"], ["Ajoute un objet : Horaire de la patinoire", "Horaire de la patinoire"], ["Set the subject to “The end”", "The end"]]) {
      const { ops, model } = await change(mail(), request, "never asked");
      assert.deepEqual([ops, model.calls.length], [[["set_email", null, subject]], 0], request);
    }
    for (const request of ["Add a subject line to this email", "Change the subject to something shorter", "Mets l’objet en français", "Ajoute un objet pour les parents", "Écris un objet pour parents pressés"]) {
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
    await box.ask(request, { docId: id, ...options, ...(options.selection ? { selection: { ...options.selection, docId: id } } : {}) });
    return asked.filter((text) => last.includes(text));
  };
  assert.deepEqual(await run(ends, "Make this letter shorter"), []);
  assert.deepEqual(await run(["Tomatos", "[your name]"], "Fix the spelling"), ["Tomatos"]);
  assert.deepEqual(await run(ends, "Translate this into French"), ends);
  // The only line under a long table is what the person means.
  const table = { id: "t", type: "table", headers: ["Day", "Hours"], rows: Array.from({ length: 200 }, (_, i) => [`Day ${i}`, "nine to five"]) };
  const model = large("Bye.");
  const box = setup({ model });
  const { id } = box.start({ kind: "text", blocks: [table, p("b1", "See you soon.")] });
  await box.ask("Make this letter shorter", { docId: id });
  assert.deepEqual(opsOf(box, id), [["replace_block", "b1", "Bye."]]);
  // What was picked by hand is done, whatever it holds.
  assert.deepEqual(await run(ends, "Make this shorter", { selection: { docId: "", text: ends.join("\n"), blockIds: ["b11", "b12"] } }), ends);
});

describe("a line added on a small model", () => {
  const add = async (content, request, answer, selection) => {
    const model = saying(answer);
    const box = setup({ model });
    const { id } = box.start(content);
    await box.ask(request, { docId: id, ...(selection ? { selection: { docId: id, ...selection } } : {}) });
    return { ops: box.docs.changeSets(id).length ? opsOf(box, id) : [], system: model.calls[0].system };
  };
  it("stands above the last words, and under them only when it goes with the name", async () => {
    const said = "The snack bar stays open.";
    for (const [request, after] of [["Add a line saying the snack bar stays open", "b4"], ["Ajoute une phrase sur le casse-croûte à la fin", "b4"], ["Add a P.S. on the snack bar", "b6"], ["Add my phone number", "b6"], ["Add a line after the first paragraph", "b1"], ["Add a line at the top", null]]) {
      assert.deepEqual((await add(mail(), request, said)).ops, [["insert_block", after, said]], request);
    }
    for (const [last, after] of [["Yours faithfully,", "x2"], ["Veuillez agréer, Madame, mes salutations distinguées.", "x2"], ["Thank you.", "x2"], ["Au plaisir de vous revoir dimanche,", "x2"], ["Dans l’attente de votre réponse,", "x2"], ["Looking forward to Sunday, we remain open.", "x3"], ["We remain open in June.", "x3"]]) {
      const content = { kind: "text", blocks: ["Dear Ana,", "The hall is free.", last].map((text, i) => p(`x${i + 1}`, text)) };
      assert.deepEqual((await add(content, "Add a line saying parking is free", said)).ops, [["insert_block", after, said]], last);
    }
    const thanks = { kind: "text", blocks: ["The hall is free.", "Thank you,", "Regards,", "Ana"].map((text, i) => p(`x${i + 1}`, text)) };
    assert.deepEqual((await add(thanks, "Add a line saying parking is free", said)).ops, [["insert_block", "x1", said]]);
    // « Thank you, » near the top of a long letter closes nothing.
    const early = { kind: "text", blocks: ["Dear Ana,", "Thank you,", ...Array.from({ length: 8 }, (_, i) => `The hall is free on day ${i}.`)].map((text, i) => p(`x${i + 1}`, text)) };
    assert.deepEqual((await add(early, "Add a line saying parking is free", said)).ops, [["insert_block", "x10", said]]);
  });
  it("is taken alone out of a letter given back whole, with what is said around it", async () => {
    const line = "The snack bar stays open all day.";
    const whole = (...texts) => `Here is the updated text:\n\n**Rink closed (with addition):**\n\n${texts.join("\n\n")}`;
    for (const [request, answer, ops] of [
      // Where it stood, the letter being one paragraph or several.
      ["Add a line saying the snack bar stays open", whole(...at(2, line)), [["insert_block", "b2", line]]],
      ["Add a line saying the snack bar stays open", whole(lines[0], `${lines[1]} **${line}** ${lines[2]}`, ...lines.slice(3)), [["insert_block", "b2", line]]],
      // Said again under the name, and explained.
      ["Add a line saying the snack bar stays open", whole(...lines, `> **Please note: ${line}**`, "This addition is placed near the end so that everyone sees it."), [["insert_block", "b4", `Please note: ${line}`]]],
      ["Add a line saying the snack bar stays open", whole(...at(2, line), "**Text added:**", `> ${line}`, "(Note: the original text is kept.)"), [["insert_block", "b2", line]]],
      ["Add a line saying the snack bar stays open", whole(...at(2, line), `> **Please note: ${line}**`, "We hope that you like it."), [["insert_block", "b2", line]]],
      ["Add a line saying the snack bar stays open", whole("Snack bar news", ...at(2, `Please note: ${line}`), line), [["insert_block", "b2", `Please note: ${line}`]]],
      // The person said where.
      ["Add a line on the snack bar after the third paragraph", whole(...at(1, line)), [["insert_block", "b3", line]]],
      ["Add a line on the snack bar after the first paragraph", whole(...at(4, line)), [["insert_block", "b1", line]]],
      // No word of the request in it: it is still the only new one.
      ["Add something cheerful", whole(...at(3, "What a season we had!")), [["insert_block", "b3", "What a season we had!"]]],
      ["Add something cheerful", whole("Rink news of the week", ...at(3, "What a season we had!"), "The requested line was inserted near the end."), [["insert_block", "b3", "What a season we had!"]]],
      // It speaks of a text because it was asked to.
      ["Add a line saying the original text of the rules is at the desk", whole(...at(3, "The original text of the rules is at the desk.")), [["insert_block", "b3", "The original text of the rules is at the desk."]]],
      // Nothing new in it.
      ["Add a line saying the snack bar stays open", whole(...lines), []],
    ]) assert.deepEqual((await add(mail(), request, answer)).ops, ops, answer);
    assert.deepEqual((await add(mail(), "Add a line on the snack bar", whole(...at(2, line)), { text: lines[3], blockIds: ["b4"] })).ops, [["insert_block", "b4", line]]);
    // One line in all, none at all, and a list whose points are words.
    const short = { kind: "text", blocks: [p("x1", "The hall is free.")] };
    assert.deepEqual((await add(short, "Add a line saying parking is free too", "The hall is free. Parking is free too.")).ops, [["insert_block", "x1", "Parking is free too."]]);
    assert.deepEqual((await add({ kind: "text", blocks: [] }, "Add a line saying parking is free", "Parking is free.\n\nSo is the hall.")).ops.map(([, , text]) => text), ["Parking is free.", "So is the hall."]);
    const list = { kind: "text", blocks: ["Rope", "Paint"].map((text, i) => ({ ...p(`x${i + 1}`, text), type: "list_item", ordered: false, indent: 0 })) };
    const box = setup({ model: saying("- Rope\n- Paint\nNew:\n- Nails") });
    const { id } = box.start(list);
    await box.ask("Add nails to the list", { docId: id });
    assert.deepEqual(box.docs.changeSets(id)[0].changes.map(({ op }) => [op.afterId, op.block.type, op.block.runs[0].text]), [["x2", "list_item", "Nails"]]);
    assert.deepEqual((await add(list, "Add tape to the list", "- Rope\n- Paint")).ops, []);
    // One sentence said again for its sake is no letter given back.
    const both = await add(mail(), "Add a line saying the snack bar stays open", `${lines[1]}\n\n${line}`);
    assert.deepEqual(both.ops.map(([, , text]) => text), [lines[1], line]);
  });
  it("a subject goes in its field, and a title at the top", async () => {
    for (const request of ["Add a subject line to this email", "Ajoute un objet", "Make the subject clearer", "Add a title", "The subject is dull, change it", "L’objet est vague, corrige-le."]) {
      const { ops, system } = await add(mail(""), request, "Subject: Rink closed on Tuesday\nIs that right?");
      assert.deepEqual(ops, [["set_email", null, "Rink closed on Tuesday"]], request);
      assert.match(system, /only the subject|seulement l’objet/);
    }
    // The end of it speaks of the request, unless the letter has these words.
    for (const [answer, subject] of [["Rink closed on Tuesday — subject as requested.", "Rink closed on Tuesday"], ["Patinoire fermée mardi (objet conforme)", "Patinoire fermée mardi"], ["Patinoire - fermée mardi – tel que demandé", "Patinoire - fermée mardi"], ["Rink closed – bring your skates home", "Rink closed – bring your skates home"], ["Subject as requested", "Subject as requested"]]) assert.deepEqual((await add(mail(""), "Add a subject line", answer)).ops, [["set_email", null, subject]], answer);
    const lost = { kind: "email", email: { to: [], cc: [], subject: "", blocks: [p("x1", "Bonjour,"), p("x2", "Avez-vous vu mon parapluie ? Objet perdu lundi.")] } };
    assert.deepEqual((await add(lost, "Ajoute un objet", "Parapluie – objet perdu lundi")).ops, [["set_email", null, "Parapluie – objet perdu lundi"]]);
    const bill = { kind: "email", email: { to: [], cc: [], subject: "", blocks: [p("x1", "Bonjour,"), p("x2", "Comme demandé, voici la facture de mars.")] } };
    assert.deepEqual((await add(bill, "Ajoute un objet", "Facture de mars – comme demandé")).ops, [["set_email", null, "Facture de mars – comme demandé"]]);
    assert.deepEqual((await add(mail(""), "Add a subject line", "(as requested)")).ops, []);
    for (const [answer, title] of [["**Rink hours**\n\nThe rink is closed.", "Rink hours"], ["# Title: Rink hours", "Rink hours"], ["Titre : Heures de la patinoire", "Heures de la patinoire"], ["Title race: who skates first", "Title race: who skates first"]]) {
      const box = setup({ model: saying(answer) });
      const { id } = box.start({ kind: "text", blocks: [p("x1", "The rink is closed.")] });
      await box.ask("Add a short title", { docId: id });
      const [{ op }] = box.docs.changeSets(id).at(-1).changes;
      assert.deepEqual([op.afterId, op.block.type, op.block.runs], [null, "heading", [{ text: title }]]);
    }
  });
  it("a letter given back as it was is asked again, passage by passage, unless it may stay so", async () => {
    const letter = { kind: "text", blocks: lines.map((text, i) => p(`b${i + 1}`, text)) };
    const back = lines.join("\n\n");
    const box = async (request, ...answers) => {
      const model = large(...answers);
      const one = setup({ model });
      const { id } = one.start(letter);
      const said = await one.ask(request, { docId: id });
      return { calls: model.calls.length, set: said.changeSetId !== undefined };
    };
    for (const request of ["Make it friendlier", "Rends-la plus ferme", "Make it more formal", "Simplify it"]) assert.ok((await box(request, back, "It is said another way here.")).calls > 1, request);
    for (const request of ["It's too long, one page at most, and keep our two requests", "Put « Hello everyone » at the top", "Sign it Lou", "Find a clearer subject", "Un titre plus court", "Make sure the closing day is in it", "Replace hall with gym", "Move the short paragraph up", "Change « warmer » to « warm »", "Assure-toi que la date y est", "Correct the mistakes", "Is it polite enough? Make it warmer if not", "Translate this into English"]) assert.deepEqual(await box(request, back), { calls: 1, set: false }, request);
  });
  describe("the letter comes back as it was", () => {
    const body = ["The rink is closed on Tuesday for the new boards, and the work will take the whole of the day.", "Please bring your skates and your sticks home before then, so that the workers have room to move."];
    const blocks = ["Hello everyone,", ...body, "Thank you.", "Lou"].map((text, i) => p(`b${i + 1}`, text));
    const texts = blocks.map((block) => block.runs[0].text);
    const letter = { kind: "text", blocks };
    const short = ["The rink is closed all Tuesday for the new boards.", "Please take your skates and sticks home before then."];
    const together = short.map((text, i) => `REPLACE b${i + 2}: ${text}`).join("\n");
    const joined = [texts[0], `${body[0]} ${body[1]}`, ...texts.slice(3)].join("\n\n");
    const ask = async (request, content, ...answers) => {
      const model = answers[0]?.generate ? answers[0] : large(...answers);
      const box = setup({ model });
      const doc = box.start(content);
      const said = await box.ask(request, { docId: doc.id });
      const changes = said.changeSetId ? box.docs.changeSets(doc.id).at(-1).changes.map(({ op }) => op.block?.runs.map(({ text }) => text).join("") ?? op.op) : [];
      return { calls: model.calls.length, changes, text: said.text };
    };
    it("too long, and it is no shorter: it is said at once, and nothing is proposed", async () => {
      for (const request of ["It's too long, one page at most", "Raccourcis-la", "Make it shorter"]) {
        // Two paragraphs joined, the title on top, or other words, as many: as long as before.
        for (const back of [texts.join("\n\n"), joined, `# Untitled document\n\n${texts.join("\n\n")}`, joined.replace("Please bring", "Kindly bring")]) {
          const { calls, changes, text } = await ask(request, letter, back, together);
          assert.deepEqual([calls, changes], [1, []], request);
          assert.match(text, /no change to propose|aucune modification/, request);
        }
        // One word less is an answer.
        const less = await ask(request, letter, texts.join("\n\n").replace("the whole of the day", "all day"));
        assert.deepEqual([less.calls, less.changes.length], [1, 1], request);
      }
      // What else was asked is done, whatever the length.
      assert.equal((await ask("It's too long, and the rink is closed on Wednesday", letter, texts.join("\n\n").replace("Tuesday", "Wednesday"))).changes.length, 1);
      // An email comes back with its subject.
      const email = { kind: "email", email: { to: [], cc: [], subject: "Rink closed", blocks } };
      assert.deepEqual((await ask("Make it shorter", email, `Subject: Rink closed\n\n${texts.join("\n\n")}`, together)).changes, []);
    });
    it("friendlier: its passages are asked for together, and one that stayed is asked for alone", async () => {
      for (const request of ["Make it friendlier", "Rends-la plus chaleureuse"]) {
        for (const back of [texts.join("\n\n"), joined, `# Untitled document\n\n${texts.join("\n\n")}`]) assert.deepEqual(await ask(request, letter, back, together).then(({ calls, changes }) => [calls, changes]), [2, short], request);
        assert.deepEqual(await ask(request, letter, joined, `REPLACE b2: ${short[0]}`, short[1]).then(({ calls, changes }) => [calls, changes]), [3, short], request);
      }
    });
    it("for the manner, the same words in the same order are the same letter, and other spaces are no change", async () => {
      assert.ok((await ask("Make it friendlier", letter, joined, "REPLACE b2: Hi all, the rink takes Tuesday off for its new boards.")).calls > 1);
      assert.equal((await ask("Make it friendlier", letter, texts.join("\n\n").replace("Please bring", "Could you please bring"))).calls, 1);
      assert.deepEqual((await ask("Make it friendlier", letter, joined, `REPLACE b2: ${body[0].replace("boards,", "boards ,")}`, body[0].replace("boards,", "boards ,"))).changes, []);
    });
    it("the second wait ends, and what is there by then is proposed", async () => {
      const calls = [];
      const slow = { ...large(""), calls, generate: ({ onDelta, signal, messages }) => {
        calls.push(messages);
        if (calls.length === 1) return Promise.resolve(joined);
        onDelta(`REPLACE b2: ${short[0]}\nREPLACE b3: Please take your`);
        return new Promise((_, no) => signal.addEventListener("abort", () => no(signal.reason), { once: true }));
      } };
      const began = Date.now();
      const { changes, text } = await ask("Make it friendlier", letter, slow);
      assert.deepEqual(changes, [short[0]]);
      assert.match(text, /one change/);
      assert.ok(Date.now() - began < 6000 && calls.length === 2);
    });
  });
});
