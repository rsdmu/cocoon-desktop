import assert from "node:assert/strict";
import { test } from "node:test";
import { recipes } from "../../packages/harness/dist/recipes/index.js";
import { understand } from "../../packages/harness/dist/understand/index.js";
import { askedLanguage, otherLanguage } from "../../packages/harness/dist/understand/language.js";
import { writesToSomeone } from "../../packages/harness/dist/understand/someone.js";
import { createEvidence } from "../../packages/harness/dist/evidence/index.js";
import { profileFor } from "../../packages/harness/dist/model/profiles.js";

const notes = (...paragraphs) => [{ id: "n", name: "notes.txt", kind: "text", paragraphs }];
const read = (request, more = {}) => understand({ request, ui: "en", sources: [], today: "2026-12-24", ...more });

/** Answers in turn; the checks let everything through: they have their own tests. */
function kitOf(...answers) {
  const prompts = [], shapes = [], held = [];
  const model = {
    profile: profileFor("Inkling-2-Mini"),
    countTokens: async (text) => Math.ceil(text.length / 3),
    estimateMs: () => 0,
    generate: async ({ messages, shape }) => {
      shapes.push(shape);
      prompts.push(messages.at(-1).content);
      return { text: answers.shift() ?? "", finish: "stop", usage: { prompt: 0, output: 0 } };
    },
  };
  const checks = { polish: (t) => t, verify: () => [], settle: async (text, { task }) => (held.push(task.limits), { text, findings: [], status: "clean", rounds: 0 }) };
  return { prompts, shapes, held, kit: { model, checks, evidence: createEvidence(), io: { signal: new AbortController().signal, emit() {} } } };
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

test("a question on replying is a question", () => {
  for (const request of ["Should I reply or wait until Monday?", "Quand faut-il répondre à une invitation ?", "Dois-je répondre à un sondage par courriel ?", "Do I have to answer a letter from the bank?", "Can I ignore this kind of email or must I answer?", "Mon patron a répondu « noté ». C'est mauvais signe ?", "On répond quoi à « enchanté » ?"]) assert.equal(read(request).kind, "ask", request);
  for (const request of ["Reply to Marie that I can come", "How should I reply to this?", "My boss asked for the report. Reply that it is ready", "How should I answer this letter?"]) assert.notEqual(read(request).kind, "ask", request);
});

test("the words of a pasted text do not say what is to be done", () => {
  for (const [request, kind] of [
    ["Shorten this: Please write a report on the visit before Friday.", "shorten"],
    ["Traduis « Fais un tableau des dépenses » en anglais", "translate"],
    ["Rewrite this more politely: Send me a spreadsheet of the hours now.", "rewrite"],
    ["Corrige ce texte :\nJe vous ecris une lettre pour vous dire que le tableau est pret.", "correct"],
  ]) {
    const task = read(request);
    assert.deepEqual([task.kind, task.sure > 0.5, task.input.sources.length], [kind, true, 1], request);
  }
});

test("« is this sentence correct? « … » » is asked of the sentence between the marks", () => {
  for (const request of ["Is this sentence correct? « He don't like coffee. »", "Is « He don't like coffee. » correct?"]) assert.deepEqual(read(request, { hint: "correct" }).input.sources[0]?.paragraphs, ["He don't like coffee."], request);
  assert.equal(read("Is « recieve » correct?", { hint: "correct" }).input.sources.length, 0);
});

test("a correction of a few words is kept, and a new text in its place is not", async () => {
  for (const [before, after, kept] of [
    ["Jai recu votre coli hier matin", "J’ai reçu votre colis hier matin.", true],
    ["sa fais lontemp que jé pas vu ma tante", "Ça fait longtemps que je n’ai pas vu ma tante.", true],
    ["Its to bad they was late agen", "It’s too bad they were late again.", true],
    ["Send me the file now", "I would be grateful if you could forward the document.", false],
    ["Les enfant joue dehors", "Il fait beau et tout le monde s’amuse au parc.", false],
    // One « not » less, or one more, says the opposite.
    ["Nous nacceptons pas loffre", "Nous acceptons l’offre.", false],
    ["We dont accept the offer", "We accept the offer.", false],
    ["Its open on sunday", "It isn’t open on Sunday.", false],
    ["Nous ne voulon plus de sel", "Nous voulons plus de sel.", false],
    ["On vien sans lui", "On vient avec lui.", false],
    ["He dosent like coffee", "He doesn’t like coffee.", true],
    ["He dont know nothing", "He doesn’t know anything.", true],
    ["I dont no him", "I don’t know him.", true],
    ["jé pas recu la lettre", "Je n’ai pas reçu la lettre.", true],
    ["Mon non est Luc", "Mon nom est Luc.", true],
  ]) {
    const outcome = await run(read(`Correct this: « ${before} »`), kitOf(after).kit);
    assert.equal(outcome.text, kept ? after : before);
  }
});

test("a text between marks is the text to work on, and it is new work", () => {
  const before = read("How much is the rink?", { sources: notes("The rink is 28 dollars.") });
  const cases = [
    ["Please translate « good night » into French", "translate", "fr", "good night"],
    ["Traduction de « bonne nuit » en anglais", "translate", "en", "bonne nuit"],
    ["Corrige la phrase “Les chat dort”.", "correct", "fr", "Les chat dort"],
    ['Make this simpler: "Remit the sum forthwith."', "simplify", "en", "Remit the sum forthwith."],
  ];
  for (const previous of [undefined, before]) for (const [request, kind, out, text] of cases) {
    const task = read(request, { previous });
    assert.deepEqual([task.kind, task.out, task.input.sources.map((s) => s.paragraphs), task.keep], [kind, out, [[text]], []], request);
    assert.doesNotMatch(task.input.request, new RegExp(text.replace(/\W/g, "\\$&")));
  }
  // A name or a detail between marks belongs to the order.
  for (const request of ["Rewrite it for « Blue House »", "Make it warmer and add « See you there »", "Remove the sentence « See you there »", "Rewrite « Monday » as « Tuesday »"]) {
    const task = read(request, { previous: before });
    assert.deepEqual(task.input.sources, before.input.sources, request);
    assert.ok(task.keep.length, request);
  }
  // In an open text or beside a file, the text is there already.
  assert.equal(read("Translate « good night » into French", { sources: notes("Bring gloves.") }).input.sources[0].id, "n");
});

test("a third language is known by its place in the request", () => {
  const yes = ["Translate this into Spanish", "Traduis la note en portugais", "Traduis-la vers l’arabe", "Write to Ana in Italian.", "Give it in French and Spanish", "Traduis en anglais et espagnol", "En anglais et en allemand, s’il te plaît", "Put it into simple German for my aunt", "The form is in Polish: answer it in Polish", "Send a note in Greek to Eleni"];
  const no = ["Translate this into French", "Write to Spanish customers", "Write a letter to Italian suppliers", "Translate the part in Spanish into English", "Traduis la partie en espagnol en français", "Keep the name in Spanish and translate the rest into French", "Book the Greek restaurant", "Résume la note", "Is the menu in Spanish or not?", "The form is in Polish, what does it ask?", "Le contrat est écrit en allemand, que dit-il ?"];
  const names = ["Spanish", "Portuguese", "Arabic", "Italian", "Spanish", "Spanish", "German", "German", "Polish", "Greek"];
  yes.forEach((request, i) => assert.equal(otherLanguage(request)?.en, names[i], request));
  for (const request of no) assert.equal(otherLanguage(request), null, request);
  assert.deepEqual(otherLanguage("Réponds en hébreu"), { en: "Hebrew", fr: "hébreu", rare: false, alone: true });
  for (const both of ["Give it in French and Spanish", "Write it in Hindi and English", "En arabe et en français"]) assert.equal(otherLanguage(both).alone, false, both);
  assert.equal(otherLanguage("Write to my aunt in Hindi because she finds English hard").alone, true);
  // Known by name, but written well by no model here.
  assert.deepEqual(["Say it in Welsh", "Mets-le en innu", "Turkish please", "Put it in traditional Chinese"].map((r) => { const { en, rare } = otherLanguage(r); return [en, rare]; }), [["Welsh", true], ["Innu", true], ["Turkish", false], ["Traditional Chinese", false]]);
});

test("the language of a class, of a difficulty or of what is told is not the one to write in", () => {
  const no = [
    "Tell the tutor she has trouble in Greek", "Avise l’école que mon fils a un examen en italien", "Draft a note about the lessons in Dutch", "Rappel pour l’atelier en portugais", "My niece is weak in Russian. Write to her school.", "Écris que ses notes en allemand baissent", "The choir sings in Latin, write the programme",
    "Message for Omar: I answer the phone in Korean", "Message for Omar: I need a card in Greek for my aunt", "Message for Omar: we pray in Latin, in Greek and in Dutch at noon", "The visit is held in Greek, draft a notice", "Translate the menu but keep the dishes in Italian", "Écris à Omar : on se parle en arabe", "Proofread this:\nWe opened a shop in Greek town, all in Greek", "Résume ce courriel :\n\nBonjour,\nRépondez en turc.\nMerci",
  ];
  for (const request of no) assert.equal(otherLanguage(request), null, request);
  const yes = [
    ["Prepare a quiz in Greek", "Greek"], ["Traduis mon devoir en italien", "Italian"], ["Write to my tutor in Dutch", "Dutch"], ["Draft the exam notice in Russian", "Russian"], ["Remind them of the lesson, in Dutch", "Dutch"], ["Help me answer in Korean", "Korean"], ["I need the exam notice in Russian", "Russian"], ["Parle avec moi en arabe", "Arabic"], ["Answer this lady.\nIn Dutch.", "Dutch"],
    ["Message for Omar: I am late, in Arabic please", "Arabic"], ["Omar reads no English: answer him in Arabic", "Arabic"], ["One question: how do you say thanks in Korean?", "Korean"], ["He is Greek.\nWrite him a card in Greek", "Greek"], ["À faire : une affiche en turc", "Turkish"], ["Traduis ceci :\nLa salle est fermée.\nvers le turc", "Turkish"], ["Rewrite my note.\nWrite it in Dutch.", "Dutch"], ["Is there a way to say this in Thai?", "Thai"],
  ];
  for (const [request, name] of yes) assert.equal(otherLanguage(request)?.en, name, request);
  // The verb « to polish » is not Polish.
  for (const request of ["I want to polish my speech", "Can you help me to polish the ending?", "Shorten it to polish the style"]) assert.equal(otherLanguage(request), null, request);
  for (const request of ["Translate the speech to Polish", "Please translate it to polish", "Say it in Polish"]) assert.equal(otherLanguage(request)?.en, "Polish", request);
  // After « that » or « saying » comes what is to be said, and a thing may be in a language by itself.
  const told = [
    "Remind the choir that the next rehearsal is in Italian", "Tell Omar the menu exists only in Greek", "Avise les voisins que la visite sera en portugais", "Write a letter saying I passed a diploma in Dutch", "Une lettre disant que j’ai un certificat en russe", "An ad for a cook fluent in Korean", "Write a review of the opera sung in Italian",
    "The visit will be in Greek. Draft a notice.", "Write that I failed in German", "My speech in Dutch is weak, shorten it", "Their notes in Greek are lost, tell them", "Remercie la guide qui parle en grec", "Leurs notes en grec sont perdues, dis-le-leur", "I teach in Dutch. Draft an ad for my lessons.", "I need help in Greek",
  ];
  for (const request of told) assert.equal(otherLanguage(request), null, request);
  assert.equal(read("Write a cover letter saying that I have a certificate in French").out, "en");
  const wanted = [
    ["Answer in Greek that I accept", "Greek"], ["Write that I accept, in Greek please", "Greek"], ["Translate the text that Ana sent into Dutch", "Dutch"], ["Read the note and answer in Dutch", "Dutch"], ["My uncle is ill, send him a card in Greek", "Greek"], ["Say that in Dutch", "Dutch"], ["Talk with me in Dutch", "Dutch"], ["A letter to the owner of the house in Greek", "Greek"], ["The same thing in Korean", "Korean"], ["In Dutch and in Greek", "Greek"],
    ["Write to the owner of the shop in Greek", "Greek"], ["I need a card in Greek for Eleni", "Greek"], ["Traduis la lettre que j’ai reçue en russe", "Russian"], ["What is the word for bread in Greek?", "Greek"],
  ];
  for (const [request, name] of wanted) assert.equal(otherLanguage(request)?.en, name, request);
  // A long text was pasted: only what stands around it is said by the person.
  const long = "The hall is open on weekdays from nine to five and on Saturdays until noon. ".repeat(5);
  assert.equal(otherLanguage(`Sum this up\n${long}\nPlease write to us in Polish\n${long}`), null);
  assert.equal(otherLanguage(`Here it is\n${long}\n${long}\nTranslate it into Polish`).en, "Polish");
  // The same for English and French.
  assert.equal(read("Write to the school: my son has trouble in French").out, "en");
  assert.equal(read("Écris au prof : ma nièce a un cours en anglais").out, "fr");
  assert.equal(read("Write to the school in French: my son is ill").out, "fr");
});

test("the language of the work itself counts, wherever it is named", () => {
  const work = [
    "The email should be in French", "This has to be in French", "My boss wants this in French", "I need it in French", "I need this document in French", "Can I have the letter in French?", "Write a letter to the city. It should be in French.",
    "Écris une lettre à la ville. Elle doit être en anglais.", "J'ai besoin de cette lettre en anglais", "J'ai besoin de ce courriel en anglais", "Il me faut ce document en anglais", "Peux-tu me donner ça en anglais ?",
    "I want that in French", "Je veux que l’affiche soit en anglais", "I think that it must be in French", "Draft the notice\nIt should be in French",
    // After what is to be said, a new sentence may be about the work again; and a time is no colon.
    "Write to the landlord: the heat is off. It should be in French.", "The doors open at 6:30 tonight. I need the notice in French.", "The doors open at 6:30 tonight. Explain the rules in French",
  ];
  for (const request of work) {
    assert.equal(askedLanguage(request), /French/.test(request) ? "fr" : "en", request);
    const other = request.replace("French", "Dutch").replace("anglais", "grec");
    assert.equal(otherLanguage(other)?.en, /Dutch/.test(other) ? "Dutch" : "Greek", other);
  }
  // For English and French the language that is named stands in doubt; another one does not.
  for (const request of ["Write a letter to Hydro about my bill in French", "Write a note to the class in French", "What is good luck in French?", "Write a quiz in French"]) assert.equal(askedLanguage(request), "fr", request);
  for (const request of ["Write a letter to Hydro about my bill in Dutch", "Write a note to the class in Dutch"]) assert.equal(otherLanguage(request), null, request);
  // Known to be about something else.
  for (const request of ["Remind the staff that the visit will be in French", "Une lettre disant que j’ai un diplôme en anglais", "Draft a note for the workshop in French", "Write to the teacher: she is weak in French", "Tell the tutor: we speak at home in French", "Email the team: the report must be in French", "Email the team:\nthe report must be in French", "I need help in French"]) assert.equal(askedLanguage(request), null, request);
  for (const request of ["Remind the staff that the report must be in Dutch", "A note for the desk\nSpeak to the guests in Dutch"]) assert.equal(otherLanguage(request), null, request);
});

test("one word, a title or a file name between marks is not the text", () => {
  const texts = (request, more = {}) => read(request, more).input.sources.map((s) => s.paragraphs[0]);
  // The text comes after the colon, and the word that is wrong is not one to keep.
  const task = read("Fix “tommorow” here: The rink opens tommorow at nine.");
  assert.deepEqual([task.input.sources[0].paragraphs, task.keep], [["The rink opens tommorow at nine."], []]);
  assert.deepEqual(texts("Corrige le mot « demin » de ma note : On ferme demin à cinq heures."), ["On ferme demin à cinq heures."]);
  assert.deepEqual(read("Corrige ce texte, mais garde « Chez Lou » : On ce voit chez Lou a midi.").keep, ["Chez Lou"]);
  // Alone it is the text; after a text was written, it is a word of that text.
  assert.deepEqual(texts("Fix the word “tommorow”"), ["tommorow"]);
  assert.deepEqual(read("Fix the word “tommorow”", { previous: read("Write an email to Luc about the rink") }).kind, "email");
  for (const request of ["Summarize the novel “Blue Harbour”", "Résume « Plan du parc »", "Translate the file “Plan of the park”", "Traduis « plan-2026.docx » en anglais", "Sum up what “in good faith” means", "Summarize “Who am I?”"]) assert.deepEqual(texts(request), [], request);
  assert.deepEqual(texts("Summarize “The rink is closed until noon.”"), ["The rink is closed until noon."]);
  assert.deepEqual(texts("Résume « la patinoire est fermée toute la semaine pour des réparations »"), ["la patinoire est fermée toute la semaine pour des réparations"]);
  assert.deepEqual(texts("Translate the poem “The river sleeps and the boats sleep on it”"), ["The river sleeps and the boats sleep on it"]);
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
    const { kit, prompts, held } = kitOf(...answers);
    const task = read(request, { previous, target });
    assert.deepEqual(task.input.sources, [], request);
    assert.deepEqual((await run(task, kit)).pieces.map((piece) => piece.blockId), changed, request);
    // No number was given: the model has an aim, and what is shorter is not asked for again and again.
    assert.deepEqual([prompts.length, held], [2, [[], []]], request);
  }
  // The words that stay are counted in what is asked for: 30 in all leave 22 for the two sentences.
  const { kit, prompts, held } = kitOf("The pipe leaks.", "Call me.");
  await run(read("Shorten it to 30 words at most", { target }), kit);
  assert.deepEqual(held, [[{ of: "words", max: 11 }], [{ of: "words", max: 9 }]]);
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

test("a paragraph of an open letter is asked for alone, and stays as it was when it is only talked about", async () => {
  const old = "The office will be closed on Friday because the floor will be painted.";
  const target = { blocks: [{ id: "b0", kind: "paragraph", text: "Hello all," }, { id: "b1", kind: "paragraph", text: old }, { id: "b2", kind: "paragraph", text: "Lou Marsh" }] };
  const warm = async (answer, request = "Make it warmer", finish = "stop", blocks = target) => {
    const { kit, prompts, shapes } = kitOf(answer);
    const { generate } = kit.model;
    kit.model.generate = async (ask) => ({ ...(await generate(ask)), finish });
    const { pieces } = await run(read(request, { target: blocks }), kit);
    return { texts: pieces.map((one) => one.text), asked: prompts.length, shaped: Boolean(shapes[0]) };
  };
  const good = "We will paint the floor on Friday, so the office stays closed that day.";
  // A greeting and a name have no tone to change.
  assert.deepEqual(await warm(good), { texts: [good], asked: 1, shaped: true });
  assert.deepEqual((await warm(`Dear friends, ${good.toLowerCase()} Warm regards, [Your name]`)).texts, [`${good[0]}${good.slice(1).toLowerCase()}`]);
  for (const talk of ["Your request has no revised text to work on.", "I kept it, with no new information.", "Le texte fourni est déjà clair."]) assert.deepEqual((await warm(talk)).texts, [], talk);
  assert.deepEqual((await warm(good, undefined, "length")).texts, [], "cut in the middle");
  assert.deepEqual((await warm(`${good}\n\nIs that better?`)).texts, []);
  assert.deepEqual((await warm("L’école est fermée vendredi. Bien à vous,".normalize("NFD"))).texts, ["L’école est fermée vendredi."]);
  // What the checks made of it is looked at too.
  const mended = kitOf(good);
  mended.kit.checks.settle = async () => ({ text: "There is no original text to correct.", findings: [], status: "clean", rounds: 1 });
  assert.deepEqual((await run(read("Make it warmer", { target }), mended.kit)).pieces, []);
  // The order itself in the place of the paragraph, and not words that only look like it.
  const firm = "Make the note firmer, but keep it polite.";
  assert.deepEqual((await warm("Neighbours, make the note firmer, but keep it polite: no one comes in.", firm)).texts, []);
  assert.deepEqual((await warm("The office is closed on Friday. Please keep out of the room.", firm)).texts.length, 1);
  assert.deepEqual((await warm("We heat the office on Friday to make it warmer.")).texts, ["We heat the office on Friday to make it warmer."]);
  // Good words that look like these stay.
  const one = (text) => ({ blocks: [target.blocks[0], { id: "b1", kind: "paragraph", text }] });
  const kept = "Dear neighbours, come and read the original text of the lease at the desk, it is free.";
  assert.deepEqual((await warm(kept, undefined, "stop", one("Dear neighbours, the original text of the lease is at the desk, and it is free to read there."))).texts, [kept]);
  assert.deepEqual((await warm("The revised version of the plan is at the desk, and the office is closed on Friday.")).texts.length, 1);
  assert.deepEqual((await warm(`Hello friends! ${good}`, "Make it warmer and say hello to them")).texts, [`Hello friends! ${good}`]);
  assert.deepEqual((await warm("The original text of the lease stays at the desk.", "Make it friendlier and say that the original text of the lease stays at the desk")).texts, ["The original text of the lease stays at the desk."]);
  assert.deepEqual((await warm(`${good} Best regards, Lou`, undefined, "stop", one(`${old} Best regards,`))).texts, [`${good} Best regards, Lou`]);
  assert.deepEqual((await warm(`${good} Best regards,`, undefined, "stop", one(`${old} Best regards,`))).texts, [`${good} Best regards,`]);
  assert.deepEqual(await warm(`${good}\nThe door as well.`, undefined, "stop", one(`${old}\nThe door too.`)), { texts: [`${good}\nThe door as well.`], asked: 1, shaped: false });
  // The first and the last words have no tone of their own, however long; a spelling mistake they may have.
  const around = ["Dear members of the garden committee,", old, "En attendant, la salle reste fermée.", "Au plaisir de vous voir en juin,", "En attendant votre réponse,", "En vous remerciant de votre aide,", "Hoping to see you there,", "Thanking you in advance,", "Hello to all who came to the garden", "Looking forward to the whole summer,", "Veuillez agréer, Madame, mes salutations distinguées.", "Dear readers, the garden is open to all."];
  const letter = { blocks: around.map((text, i) => ({ id: `a${i}`, kind: "paragraph", text })) };
  for (const [request, asked] of [...["Make it firmer", "Rends-la plus ferme", "Make it more polite", "Fais ça plus poli", "Make it softer", "Rends-la plus douce", "Make it more casual", "Make it sound professional", "Rends ça plus professionnel"].map((one) => [one, 4]), ["Correct the spelling", around.length]]) {
    const { kit, prompts } = kitOf(...around.map(() => good));
    await run(read(request, { target: letter }), kit);
    assert.deepEqual([prompts.length, ...[around[2], around.at(-1), "Hello to all who came to the garden"].map((text) => prompts.some((prompt) => prompt.includes(text)))], [asked, true, true, true], request);
  }
  // A name is changed when it is what the person speaks of.
  const named = kitOf("3", "Omar Haddad");
  assert.deepEqual((await run(read("Put Omar Haddad in the place of Lou Marsh", { target }), named.kit)).pieces.map((p) => [p.blockId, p.text]), [["b2", "Omar Haddad"]]);
  // In the chat there is no letter around the words.
  const chat = kitOf(good);
  chat.kit.model.generate = async ({ shape }) => (chat.shapes.push(shape), { text: good, finish: "length", usage: { prompt: 0, output: 0 } });
  assert.equal((await run(read(`Make this warmer: ${old}`), chat.kit)).text, good);
  assert.equal(chat.shapes[0], undefined);
  // A list takes more than one line.
  const list = await warm("- Friday: closed\n- The floor is painted", "Rewrite it as a list");
  assert.deepEqual([list.shaped, list.texts.at(-1)], [false, "- Friday: closed\n- The floor is painted"]);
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
