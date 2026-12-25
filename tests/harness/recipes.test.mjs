import assert from "node:assert/strict";
import { test } from "node:test";
import { recipes } from "../../packages/harness/dist/recipes/index.js";
import { understand } from "../../packages/harness/dist/understand/index.js";
import { writesToSomeone } from "../../packages/harness/dist/understand/someone.js";
import { createEvidence } from "../../packages/harness/dist/evidence/index.js";
import { profileFor } from "../../packages/harness/dist/model/profiles.js";

const notes = (...paragraphs) => [{ id: "n", name: "notes.txt", kind: "text", paragraphs }];
const read = (request, more = {}) => understand({ request, ui: "en", sources: [], today: "2026-12-24", ...more });

/** Answers in turn; the checks let everything through: they have their own tests. */
function kitOf(...answers) {
  const prompts = [], shapes = [];
  const model = {
    profile: profileFor("Nanbeige4.3-3B"),
    countTokens: async (text) => Math.ceil(text.length / 3),
    estimateMs: () => 0,
    generate: async ({ messages, shape }) => {
      shapes.push(shape);
      prompts.push(messages.at(-1).content);
      return { text: answers.shift() ?? "", finish: "stop", usage: { prompt: 0, output: 0 } };
    },
  };
  const checks = { polish: (t) => t, verify: () => [], settle: async (text) => ({ text, findings: [], status: "clean", rounds: 0 }) };
  return { prompts, shapes, kit: { model, checks, evidence: createEvidence(), io: { signal: new AbortController().signal, emit() {} } } };
}
const run = (task, kit) => recipes.find((r) => r.kinds.includes(task.kind)).run(task, kit);

test("a request says its kind, its language and its limits", () => {
  const sources = notes("The garden opens on May 4. Bring gloves.");
  const cases = [
    ["Peux-tu traduire cette note en anglais?", "translate", "en"],
    ["Écris en anglais une lettre de remerciement au conseil", "letter", "en"],
    ["Summarize this in two sentences.", "summary", "en"],
    ["When does the garden open?", "docqa", "en"],
    ["Write an email to the supplier about the late order", "email", "en"],
    ["Raccourcis ce texte", "shorten", "en"],
  ];
  for (const [request, kind, out] of cases) {
    const task = read(request, { sources });
    assert.deepEqual([task.kind, task.out], [kind, out], request);
  }
  assert.deepEqual(read("Summarize this in two sentences.", { sources }).limits, [{ of: "sentences", min: 2, max: 2 }]);
  assert.deepEqual(read("Shorten this to under 100 words", { sources }).limits, [{ of: "words", max: 99 }]);
  assert.deepEqual(read("Résume en trois courtes puces", { sources }).limits, [{ of: "bullets", min: 3, max: 3 }]);
});

test("words for somebody else are a message; words for the person are not", () => {
  const yes = [
    "Tell my landlord the tap leaks", "ask marie if noon works", "Could you let the neighbours know the lift is out?", "The picnic is off. Remind the families.", "Send a thank-you note to Ana", "Send Luc a quick update on the roof", "Apologize to the Millers for the noise", "Write in French to Mr. Roy", "Write a short reminder for the choir",
    "Peux-tu avertir les parents que l’autobus est en retard ?", "Dis à luc que j’arrive", "Écris en anglais au gérant", "Envoie à Julie un petit mot de félicitations", "Relance le garage pour la facture", "Fais savoir à l’équipe que le bureau est fermé", "Prépare un message pour Mme Côté",
    // Without its capital a name is known by the message behind it.
    "tell omar I found his keys", "remind sofia to lock up", "write to omar: the keys are here", "let omar know", "demande à olivier si le four marche", "rappelle à sofia de fermer",
    "Text Omar the address", "Say sorry to Omar for the noise", "Wish Sofia good luck", "Souhaite un bon voyage à Sofia", "Ask Omar: should I lock up?",
  ];
  const no = [
    "Tell me about the notice", "Tell the story of the club", "Ask yourself what matters", "Let me know what is missing", "Invite list for the picnic", "Contact info of the bank", "Thank you", "Write to the point", "How do I tell my landlord that I am leaving?", "Send it to Paul", "What did you tell Ana?", "Message of the day",
    "Ask harder questions", "Warn drivers of ice", "Tell kids about the moon", "Ask children about bees", "Tell people that lie apart", "Write to learn: an exercise", "Tell Cocoon to wait", "tell cocoon to wait", "Ask Omar when he comes, or should I just go?",
    "Dis à haute voix", "Dites à combien on doit le vendre", "Demande à emporter : exemples", "Annonce à la télévision",
    "Dis-moi la date", "Rappelle les faits en deux lignes", "Écris à la fin que tout est payé", "Demande de congé", "Quand dire aux parents que c’est annulé ?", "Avise-moi si c’est faux",
  ];
  assert.deepEqual([yes.filter((text) => !writesToSomeone(text)), no.filter(writesToSomeone)], [[], []]);
  assert.equal(read("Tell the parents the picnic moves inside", { sources: notes("Picnic on June 6.") }).kind, "email");
  // Beside an open text it may be a change to that text.
  assert.notEqual(read("Tell the parents the picnic moves inside", { target: { blocks: [{ id: "b1", text: "Dear parents, see you at the picnic.", kind: "paragraph" }] } }).kind, "email");
});

test("every demand is counted, and what must stay out is known", () => {
  const { demands } = read("Write to the shop and ask for a refund. Don’t mention the first order.", { sources: notes("x") });
  assert.deepEqual(demands.map((d) => d.verb), ["do", "ask", "exclude"]);
});

test("a pasted text is material, not an order", () => {
  const task = read("Correct this: The team are meeting on Monday at nine");
  assert.equal(task.input.sources[0].paragraphs[0], "The team are meeting on Monday at nine");
  assert.equal(task.input.request, "Correct this");
});

test("a follow-up keeps what was asked before", () => {
  const first = read("Write an email to the club about the picnic", { sources: notes("Picnic on June 6.") });
  const next = read("Add that I bring the salad", { previous: first });
  assert.deepEqual([next.kind, next.demands.length, next.input.sources.length], ["email", 2, 1]);
  const blocks = [{ id: "b1", kind: "paragraph", text: "The picnic is on June 6 at the park and everyone is welcome to come." }];
  assert.equal(read("Shorter please", { previous: first, target: { blocks } }).kind, "shorten");
  assert.deepEqual([read("Now in French", { previous: first, target: { blocks } })].map((t) => [t.kind, t.out])[0], ["translate", "fr"]);
});

test("« shorter » works on the sentences, and on the open text alone", async () => {
  const long = "I am writing because the pipe above our kitchen has been leaking since Monday, and the water now reaches the cupboard.";
  const texts = ["Dear [name of the owner],", long, "[phone number]", "Warm regards,", "Please call me before Friday so that we can agree on a day for the repair, whatever the hour."];
  const target = { blocks: texts.map((text, i) => ({ id: `b${i}`, kind: "paragraph", text })) };
  const previous = read("How many members came?", { sources: notes("212 members came in May.") });
  for (const [request, answers, changed] of [
    ["Shorter please", ["The pipe above our kitchen leaks.", "Please call me before Friday."], ["b1", "b4"]],
    // What is not shorter is not taken.
    ["Shorter please", [`${long} Really.`, "Please call me before Friday."], ["b4"]],
    ["Raccourcis", ["The pipe above our kitchen leaks.", "Please call me before Friday."], ["b1", "b4"]],
    ["Make it simpler", ["The pipe leaks.", "Call me."], ["b1", "b4"]],
  ]) {
    const { kit, prompts } = kitOf(...answers);
    const task = read(request, { previous, target });
    assert.deepEqual(task.input.sources, [], request);
    assert.deepEqual((await run(task, kit)).pieces.map((piece) => piece.blockId), changed, request);
    assert.equal(prompts.length, 2, request);
  }
  // The words that stay are counted in what is asked for: 30 in all leave 22 for the two sentences.
  const { kit, prompts } = kitOf("The pipe leaks.", "Call me.");
  await run(read("Shorten it to 30 words at most", { target }), kit);
  assert.deepEqual(prompts.map((prompt) => Number(/at most (\d+) words\)/.exec(prompt)[1])), [9, 8]);
  // A blank has no mistake in it, and a small model would talk about it.
  const fixed = kitOf(texts[0], long, texts[3], texts[4]);
  await run(read("Correct the spelling", { target }), fixed.kit);
  assert.deepEqual([fixed.prompts.length, fixed.prompts.some((prompt) => prompt.includes("[phone number]"))], [4, false]);
  // One short line alone is what the person means, and a change of facts may need the file.
  const one = kitOf("See you Friday.");
  await run(read("Shorter please", { target: { blocks: [{ id: "b0", kind: "paragraph", text: "I will see you on Friday then." }] } }), one.kit);
  assert.equal(one.prompts.length, 1);
  assert.equal(read("Add how many members came", { previous, target }).input.sources.length, 1);
});

test("an answer quotes the passage itself, and says when there is none", async () => {
  const task = read("When does the garden open?", { sources: notes("The garden opens on May 4.", "Bring gloves.") });
  const outcome = await run(task, kitOf("It opens on May 4 [1].").kit);
  assert.equal(outcome.citations[0].quote, "The garden opens on May 4.");
  assert.equal((await run(task, kitOf("NONE").kit)).text, "The documents do not say.");
});

test("a reply marks what the notes do not answer", async () => {
  const task = read("Reply that I can come", { sources: [{ id: "m", name: "mail", kind: "mail", turns: [{ from: "Ana", text: "Can you come on Friday? Is parking free?" }] }] });
  const { kit, prompts } = kitOf("1: Yes, I can come.\n2: NONE", "Subject: Friday\n\nHello Ana,\n\nI can come. Parking: [to confirm].");
  const outcome = await run(task, kit);
  assert.equal(outcome.subject, "Friday");
  assert.match(prompts[1], /\[to confirm\]/);
  assert.equal(outcome.notes.length, 1);
});

test("totals are made without the model, and no filled cell is written over", async () => {
  const sources = [{ id: "s", name: "b.xlsx", kind: "sheet", sheets: [{ name: "Budget", rows: [["Item", "Cost"], ["Pens", "12"], ["Paper", "30"]] }] }];
  const total = await run(read("Add the totals", { sources }), kitOf().kit);
  assert.deepEqual(total.cells, [{ sheet: "Budget", ref: "B4", formula: "=SUM(B2:B3)" }]);
  const task = read("Put a formula that doubles the cost", { sources });
  assert.deepEqual((await run(task, kitOf("B2 =B3*2\nC2 =B2*2").kit)).cells, [{ sheet: "Budget", ref: "C2", formula: "=B2*2" }]);
});

test("the open text is read by the work that does not change it", async () => {
  const target = { blocks: [{ id: "b1", text: "The pool closes at 9 p.m. on Sunday.", kind: "paragraph" }] };
  for (const [request, hint] of [["Sum this up for the notice board", "summary"], ["What do you make of it?", "ask"], ["Tell the staff", "email"]]) {
    const { kit, prompts } = kitOf("Subject: Pool\n\nThe pool closes at 9 p.m. on Sunday.");
    await run(read(request, { target, hint }), kit);
    assert.match(prompts[0], /closes at 9 p\.m\./, hint);
  }
});

test("a general request keeps the file it came with", async () => {
  const { kit, prompts } = kitOf("Fine.");
  await run(read("Any thoughts?", { sources: notes("The roof leaks."), hint: "ask" }), kit);
  assert.match(prompts[0], /roof leaks/);
});

test("without a signature, a made-up name goes from the end of an email and no sentence does", async () => {
  const ends = async (end) => (await run(read("Write an email: the key is ready. I am Paul Roy.", { hint: "email" }), kitOf(`Subject: Key\n\nHello,\n\nThe key is ready.\n\n${end}`).kit)).pieces.map((p) => p.text).join("\n").split("ready.\n")[1];
  for (const [end, kept] of [
    ["Best regards,\nCocoon", "Best regards,"],
    ["Best regards,\nThe Office of Québec", "Best regards,"],
    ["Best regards,\nAna Lee\nCity Library", "Best regards,"],
    ["Bien cordialement,\n\nCocoon", "Bien cordialement,"],
    ["Warm regards, Cocoon", "Warm regards,"],
    ["See you soon,\nCocoon", "See you soon,"],
    ["Merci!\nBonne journée,\nCocoon", "Merci!\nBonne journée,"],
    ["Best regards,\nPaul Roy", "Best regards,\nPaul Roy"],
    ["Best regards,\nPaul Roy, Library Director", "Best regards,\nPaul Roy, Library Director"],
    ["Thank you.\nIt is at the desk until 5 p.m.\nPlease bring the old one.", "Thank you.\nIt is at the desk until 5 p.m.\nPlease bring the old one."],
    ["Best regards,\nP.S. The office closes at noon on Friday.", "Best regards,\nP.S. The office closes at noon on Friday."],
  ]) assert.equal(await ends(end), kept, end);
});

test("under its last words an email holds a name and a postscript, and nothing else of the model", async () => {
  const order = "Write an email to the members: the key is ready. I am Paul Roy, desk manager.";
  const signature = { closing: "Kindly,", name: "P. Roy" };
  const write = async (end, more = {}, settled) => {
    const { kit } = kitOf(`Subject: Key\n\nHello,\n\nThe key is ready.\n\n${end}`);
    if (settled) kit.checks.settle = async () => ({ text: `Hello,\n\nThe key is ready.\n\n${settled}`, findings: [], status: "clean", rounds: 1 });
    return (await run(read(order, { hint: "email", ...more }), kit)).pieces.map((p) => p.text).join("\n").split("ready.\n")[1];
  };
  for (const [end, kept] of [
    ["Cordialement,\n\n[Signature / Service des loisirs]", "Cordialement,"],
    ["See you at the desk.\n\n**[First and last name]**", "See you at the desk."],
    ["Best regards,\n\n---\n\n**Remarks:**\n- Tone: polite.\n- Nothing was added.", "Best regards,"],
    ["**Cordialement,**\n\nCordialement, Write an email to the members: the key is ready.", "**Cordialement,**"],
    ["Cordialement,\n\nCordialement, Voici une phrase corrigée pour le courriel", "Cordialement,"],
    ["Regards,\n\nRegards, Paul Roy", "Regards,\nPaul Roy"],
    ["Regards,\n\nRegards,", "Regards,"],
    ["Regards,\n[Name]\n\nP.S. The desk closes at noon.", "Regards,\nP.S. The desk closes at noon."],
    ["Thank you,\nPaul Roy\nDesk manager\n\nHere is a shorter one:\nHello, the key is ready.", "Thank you,\nPaul Roy\nDesk manager"],
    ["Regards,\nThe Member", "Regards,"],
    ["Regards,\nPaul Roy\nWrite an email to the members: the key is", "Regards,\nPaul Roy"],
    ["Regards,\n\nRegards, the key is ready. I am Paul Roy", "Regards,"],
    ["Sincerely,\nAna Lee\n\nP.-S. The desk closes at noon.", "Sincerely,\nP.-S. The desk closes at noon."],
    ["**Closing:** See you soon.\n\nFormule de fin :\n\nBest regards,", "See you soon.\nBest regards,"],
    // What looks like an end and is none.
    ["Thank you!\n\nBring the old key.\n\nThe closing: noon.\n\nRegards to your sister.\n\nIt is at the desk.", "Thank you!\nBring the old key.\nThe closing: noon.\nRegards to your sister.\nIt is at the desk."],
    ["The code is on the tag: [to confirm]\n\n[to confirm]", "The code is on the tag: [to confirm]\n[to confirm]"],
  ]) {
    assert.equal(await write(end), kept, end);
    assert.equal(await write("Regards,", {}, end), kept, `revised: ${end}`);
  }
  const { kit } = kitOf("Subject: Key\n\nHello Zoe,\n\nRegards,");
  const doubt = (start, end) => ({ check: "new-name", severity: "major", remedy: "tell", note: { en: "Who?", fr: "Qui ?" }, span: { start, end } });
  kit.checks.settle = async () => ({ text: "Hello Zoe,\n\nRegards,\nAna", findings: [doubt(6, 9), doubt(21, 24)], status: "usable", rounds: 2 });
  assert.deepEqual((await run(read(order, { hint: "email" }), kit)).findings.map((f) => f.span.start), [6], "a doubt about words that are gone is gone");
  assert.equal(await write("Regards,\nAna", { signature }), "Kindly,\nP. Roy");
  assert.equal(await write("See you soon.", { signature }), "See you soon.\nKindly,\nP. Roy");
});

test("under the last words of an email, what may have been asked for stays", async () => {
  const en = "Hello Zoe,\n\nThe pool opens at nine and the towels are free.\n\nRegards,\nSam Hill";
  const fr = "Bonjour Zoe,\n\nLa piscine ouvre à neuf heures et les serviettes sont gratuites.\n\nCordialement,\nSam Hill";
  const short = "Hi Zoe,\n\nPool at nine, free towels!\n\nThanks,\nSam Hill";
  const me = "I am Sam Hill, reach me at 418-555-0199 or sam@hill.example";
  const written = async (request, text) => (await run(read(request, { hint: "email" }), kitOf(`Subject: Pool\n\n${text}`).kit)).pieces.map((p) => p.text).join("\n");
  const flat = (text) => text.replace(/\n+/g, "\n").replace(/^- /gm, "");
  for (const [request, text] of [
    ["Write to Zoe about the pool, in English and then in French. I am Sam Hill", `${en}\n\n---\n\n${fr}`],
    ["Un courriel bilingue à Zoe sur la piscine, signé Sam Hill", `${fr}\n\n${en}`],
    // Nobody asked for the second language here: in doubt it stays.
    ["Write to Zoe about the pool. I am Sam Hill", `${en}\n\n${fr}`],
    ["Write two versions to Zoe about the pool, one stiff, one light. I am Sam Hill", `${en}\n\nLight version:\n\n${short}`],
    [`Write to Zoe about the pool. ${me}`, `${en}\nPhone: 418-555-0199\nsam@hill.example`],
    ["Écris à Zoe pour la piscine. Je suis Sam Hill, 418 555-0199", `${fr}\nTél. : 418 555-0199`],
    ["Écris à Zoe pour la piscine et joins le plan. Je suis Sam Hill", `${fr}\n\nP. J. : plan`],
    ["Write to Zoe about the pool, copy Al. I am Sam Hill", `${en}\n\ncc: Al\nEncl.: map`],
    ["Write to Zoe about the pool. I am Sam Hill", `${en}\n\nNote: the towels stay at the pool.`],
    ["Write three short reminders to Zoe about the pool. I am Sam Hill", `${en}\n\n${short}`],
    ["Écris quatre messages différents à Zoe pour la piscine, signés Sam Hill", `${fr}\n\n${fr}`],
    ["Write to Zoe about the pool: one stiff, one light. I am Sam Hill", `${en}\n\n${short}`],
    ["Écris à Zoe pour la piscine, une fois au « vous », puis en anglais. Je suis Sam Hill", `${fr}\n\n${fr}`],
    ["Write to Zoe about the pool, and the same to Omar. I am Sam Hill", `${en}\n\n${en.replace("Zoe", "Omar")}`],
    [`Write to Zoe about the pool. ${me}`, `${en}\n\nNote: for any request, write to sam@hill.example`],
    ["Write to Zoe about the pool, with the hours under my name, Sam Hill", `${en}\n\nOpen every day.\n\nFree for members.\n\nSummer Hours\n\nNine to five.`],
    ["I am Sam Hill. Write to Zoe about the pool, and put at the bottom: the changing rooms close at noon", `${en}\n\nThe changing rooms close at noon`],
  ]) assert.equal(await written(request, text), flat(text), request);
  assert.equal(await written(`Write to Zoe about the pool. ${me}`, `${en}\n\nRegards, reach me at 418-555-0199 or sam@hill.example`), `${flat(en)}\nreach me at 418-555-0199 or sam@hill.example`);
  // The same email a second time, and what led to it.
  assert.equal(await written("Write to Zoe about one of the three pools. I am Sam Hill", `${en}\n\n${short}`), flat(en));
  for (const lead of ["", "---\n\n", "Subject: Pool\n\n"]) assert.equal(await written("Write to Zoe about the pool. I am Sam Hill", `${en}\n\n${lead}${short}`), flat(en), lead);
  // Remarks between two languages go, the second language stays.
  assert.equal(await written("Un courriel bilingue à Zoe sur la piscine, signé Sam Hill", `${fr}\n\n**Remarques :**\n\n- Ton : poli.\n\n${en}`), `${flat(fr)}\n${flat(en)}`);
});

test("a translated sentence and a mended one are asked for as one bare line", async () => {
  const { kit, shapes } = kitOf("no line", "no line", "Ne pas ouvrir.");
  await run(read("Translate into French", { sources: notes("Do not open.") }), kit);
  assert.ok(shapes.slice(2).length && shapes.slice(2).every((s) => /root ::= \[\^/.test(s?.grammar ?? "")));
});

test("the sentences of a text are translated together, one numbered line for each", async () => {
  const text = "The gate opens at seven every single morning of the week. Please do not block the ramp with your bicycle at any time.";
  const good = kitOf("1: La barrière ouvre à sept heures.\n2: Ne bloquez pas la rampe.");
  const outcome = await run(read("Translate into French", { sources: notes(text) }), good.kit);
  assert.equal(outcome.text, "La barrière ouvre à sept heures. Ne bloquez pas la rampe.");
  assert.equal(good.prompts.length, 1);
  const lost = kitOf("1: La barrière ouvre.", "1: La barrière ouvre.", "La barrière ouvre à sept heures.", "Ne bloquez pas la rampe.");
  assert.equal((await run(read("Translate into French", { sources: notes(text) }), lost.kit)).text, "La barrière ouvre à sept heures. Ne bloquez pas la rampe.", "a line is missing: one by one");
});

test("a translated list keeps its lines and its marks", async () => {
  const text = "1. The gate opens at seven every morning.\n2. Please keep the ramp free for the wheelchairs\nand the strollers.\n\n- Dogs stay outside the fence.";
  const { kit, prompts } = kitOf("1: La barrière ouvre à sept heures.\n2: Gardez la rampe libre.\n3: Les chiens restent dehors.");
  const outcome = await run(read("Translate into French", { sources: notes(text) }), kit);
  assert.equal(outcome.text, "1. La barrière ouvre à sept heures.\n2. Gardez la rampe libre.\n\n- Les chiens restent dehors.");
  assert.match(prompts[0], /2: Please keep the ramp free for the wheelchairs and the strollers\./);
});

test("the excerpt of a source holds the figures said, not only its closest sentence", async () => {
  const short = "The rink index stood at 164.2 for all goods. For skates it stood at 195.3.";
  const one = await run(read("What was the index for skates? Cite it.", { sources: notes(short) }), kitOf("The rink index for skates, not all goods, was 195.3 [1].").kit);
  assert.equal(one.citations[0].quote, short);
  const filler = "The committee thanked the volunteers for their patience during the long winter season at the rink. ".repeat(5);
  const long = `${filler}The index stood at 164.2 for all goods. For skates it stood at 195.3. ${filler}`;
  const two = await run(read("What was the index for skates? Cite it.", { sources: notes(long) }), kitOf("The index for skates was 195.3 [1]. For all goods the index stood at 164.2 [1].").kit);
  assert.equal(two.citations[0].quote, "The index stood at 164.2 for all goods. For skates it stood at 195.3.");
});

test("a summary is not asked to say what the text lacks", async () => {
  for (const request of ["Summarize this", "Résume ce texte"]) {
    const { kit, prompts } = kitOf("Eighty orders came in June.");
    await run(read(request, { sources: notes("Eighty orders came in June."), hint: "summary" }), kit);
    assert.doesNotMatch(prompts.at(-1), /still to be set|reste à préciser/);
  }
});
