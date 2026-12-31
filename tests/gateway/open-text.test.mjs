// With a text open on the left: what is asked of it, what has nothing to do with it, and what was told long before.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { profileFor } from "../../packages/harness/dist/index.js";
import { letter, p, setup } from "./_box.mjs";
import { load } from "./_dist.mjs";

const { explainsAThing, foundNothing, isKnownAnywhere, isOfAnything, isOfWords, mayBeOfElsewhere } = await load("gateway/engine/asides.js");
const { goesOn, heldBy, standsAlone } = await load("gateway/engine/filesBefore.js");
const { decideJob } = await load("gateway/engine/intent.js");

const HEATING = "Dear Mr. Roy, the heating in our apartment has been broken since Monday. Please send somebody before Friday.";
const NOTE = { kind: "text", blocks: [p("b1", HEATING), p("b2", "We pay $1,150 on the first of each month.")] };
/** Cocoon Silk: with the text in view it says that the text is silent, unless `knows`; without it, it answers. */
const silk = (knows = false) => {
  const asked = [];
  const answer = (content) => (/heating in our/.test(content) && !knows ? "The passages do not answer the question. They say the heating is broken [1]." : knows ? "Since Monday [1]." : "Sixteen.");
  const generate = async ({ messages, kind }) => {
    if (kind === "write") asked.push(messages.map(({ content }) => content).join("\n"));
    return { text: answer(messages.at(-1).content), finish: "stop", usage: { prompt: 9, output: 9 } };
  };
  const words = async ({ messages, onDelta }) => { const text = "# Note\n\nThe printer is out of paper."; asked.push(messages.at(-1).content); onDelta(text); return text; };
  return { asked, ready: () => true, generate: words, dispose: async () => undefined, local: async () => ({ profile: profileFor("Inkling-2-Mini"), generate, countTokens: async (text) => Math.ceil(text.length / 4), estimateMs: () => 1 }) };
};
const textOf = (doc) => doc.content.blocks.map((block) => block.runs.map((run) => run.text).join("")).join("\n");

describe("a question beside the open text", () => {
  const held = heldBy(HEATING);
  const holds = (words) => held(words) > 0;
  it("on the words of a language, is not asked of the text", () => {
    for (const request of ["What is a synonym for « busy »?", "How do I spell « necessary »?", "Is it « fewer people » or « less people »?", "Comment s'écrit « accueil » ?", "Trouve un synonyme de « occupé ».", "Dit-on « des après-midi » ou « des après-midis » ?", "Is « irregardless » a real word?", "Is there another word for happy?", "Give me a stronger word than nice", "Un mot plus doux que vieux ?", "Does the word « irregardless » exist?", "« Malgré que », ça se dit ?", "Need another word for busy", "Is there an accent on « deja »?", "Est-ce qu'il y a un trait d'union dans « rendez-vous » ?", "What does « RSVP » mean?", "Que veut dire « RSVP » ?"]) assert.ok(isOfWords(request, holds), request);
    for (const request of ["What does « heating » mean?", "What does « RSVP » mean in this letter?", "What is a better word for « broken » in the first line?", "How is the plumber's name spelled?", "Is it Monday or Friday?", "Is there another word for broken?", "Is there a word missing?", "Is there an accent missing?"]) assert.ok(!isOfWords(request, holds), request);
  });
  it("of nothing in particular, is not asked of a draft", () => {
    for (const request of ["Give me three ideas for a team lunch.", "Suggest a title for a newsletter about spring.", "Donne-moi une façon gentille de refuser une invitation.", "How does cc differ from bcc?", "What's a good opening for a speech?", "Quelle serait une bonne accroche pour un discours ?", "Explique-moi ce qu'est un bail", "Comment congeler du fromage ?"]) assert.ok(isOfAnything(request, holds), request);
    for (const request of ["Give me two ideas for this letter.", "What would be a better opening for the letter?", "What's a good title for this?", "Explique-moi ce que dit la lettre", "Are pets allowed?", "Are snacks provided?", "How do I fix a broken radiator?", "How does it sound?", "Can I say it better?", "Is Friday soon enough?", "Give me three words that sum up the letter."]) assert.ok(!isOfAnything(request, holds), request);
  });
  it("is asked again without the text when the text says nothing, unless it points at something", () => {
    for (const request of ["How many ounces are in a pound?", "When was the Eiffel Tower built?", "Pourquoi les feuilles tombent-elles en automne ?", "How long does it take to boil an egg?"]) assert.ok(mayBeOfElsewhere(request, false, held), request);
    for (const request of ["When is the deadline?", "What time does she arrive?", "Is my tone right?", "Any typos?", "Quelle est la date limite ?", "Did I say it clearly?", "Who signs?", "By whom was this written?", "Was anything forgotten?", "Ai-je oublié quelque chose ?", "How many people are coming?", "Could Mr. Roy take offence?"]) assert.ok(!mayBeOfElsewhere(request, false, held), request);
    // « It » of the hour, or of what the request itself speaks of, and not « it » of the letter.
    for (const request of ["What time is it in Tokyo when it's noon here in Montreal?", "Is it safe or risky to reheat rice?", "My cat keeps sneezing, should I take it to the vet?", "My son hates math, how can I help him?", "Ça veut dire quoi, RSVP ?", "Je suis allergique aux noix, que puis-je mettre dans un gâteau ?", "Mon voisin fait du bruit la nuit, que faire ?", "Combien de temps se conserve le lait ouvert ?", "When do the clocks change?", "Thanks! Is it farther or further for distances?", "Which countries speak Portuguese?", "How many teaspoons go in a tablespoon?", "I always forget, how many feet are in a mile?", "Combien de pattes ont les araignées ?", "Rien à voir, mais quels pays parlent portugais ?", "Quand change-t-on l'heure ?", "Quand plante-t-on les tomates ?"]) assert.ok(mayBeOfElsewhere(request, false, held), request);
    for (const request of ["When is it?", "Is it ready to send?", "Is there a date on it?", "Is it polite or too blunt?", "Ça commence à quelle heure ?", "Est-ce que je suis trop direct ?", "Quand a lieu la fête ?", "What's the problem?", "Quand est mon rendez-vous ?", "Combien de temps dure la réunion ?", "When do classes start again?", "Which day works best?", "How many chairs are needed?", "Who should I contact?", "Is there a dress code?", "Are pets allowed?", "Do guests have to register?", "Combien coûtent les billets ?", "Qui vient ?", "Faut-il s'inscrire ?", "Is it signed or sealed?", "Is it Tuesday or Thursday?", "Is it formal or informal?", "Quand commencent les cours ?", "Quand part-on ?"]) assert.ok(!mayBeOfElsewhere(request, false, held), request);
    // A file that somebody wrote is held to more.
    assert.ok(!mayBeOfElsewhere("What is the penalty for a late payment?", true, held));
    assert.ok(mayBeOfElsewhere("How many cups are in a litre?", true, held));
    for (const nothing of ["The documents do not say.", "The provided passages do not answer the question. The closest thing is [1].", "Comment s’écrit « accueil » ? Les passages ne répondent pas à cette question.", "La salle n’est pas indiquée. [1] dit que la réunion est terminée.", "No. The passages do not mention it.", "It is Lima. The passages do not say so.", "Lima. The passages do not mention it [1].", "No. The passages do not mention [1] any accent."]) assert.ok(foundNothing(nothing), nothing);
    for (const answer of ["Four adults are needed [1]. The passages do not mention the printer.", "It was not repaired before Friday [1].", "No, the rent is due on Friday [1].", "Occupied."]) assert.ok(!foundNothing(answer), answer);
  });
  it("beside a file: what has the same answer everywhere is asked again when the file says nothing, and nothing else is", async () => {
    const RULES = "House rules. Rent is due on the first, by transfer. A late payment costs $25. Dogs are welcome if they are quiet. Guests use the spaces marked V. Les chiens sont les bienvenus.";
    const at = heldBy(RULES);
    for (const request of [
      "Explain what a mortgage is", "Can you explain in simple words what a black hole is?", "Three names for a goldfish", "I need a name for my goldfish", "How long does milk keep?", "How long do cooked eggs last in the fridge?", "What's the capital of Australia?", "What does it mean when someone says “break a leg”?", "“moot”, what does that mean?",
      "Explique-moi en mots simples ce qu’est un vaccin", "Qu’est-ce que l’inflation ?", "Il me faut un nom pour mon poisson rouge", "Combien de temps se garde le lait ?", "Les œufs se gardent combien de temps ?", "C’est quoi la capitale du Pérou ?", "Ça veut dire quoi « caduc » ?",
    ]) assert.ok(mayBeOfElsewhere(request, true, at) || isKnownAnywhere(request, at), request);
    for (const request of [
      "What's a late payment?", "What is the penalty?", "Explain the fine", "Explain what I must do before I get a kitten", "How long is the lease?", "How long does the contract last?", "How long should I keep the receipt?", "How long do our records keep?", "What does our capital of 2,000 cover?", "I need three points for this meeting",
      "C’est quoi la pénalité ?", "Combien de temps dure le bail ?", "Combien de temps garder les reçus ?", "Combien de temps se garde notre dossier ?", "Qu’est-ce que le préavis demandé ?", "Explique ce qu’est ce montant",
    ]) assert.ok(!isKnownAnywhere(request, at), request);
    // Not read at all: only what a thing is, and nothing after it.
    for (const request of ["Explain what a mortgage is", "Can you explain what a leap year is?", "Tell me what a black hole is", "Explique-moi ce qu’est une hypothèque", "Peux-tu m’expliquer ce qu’est un trou noir ?"]) assert.ok(explainsAThing(request, at), request);
    for (const request of ["Explain what a broken window leads to", "Explain what a visitor has to do", "Explain what a tenant is allowed to do", "Tell me what a new key is worth and who pays", "Explique ce qu’est une bonne raison de partir avant la fin", "Explique ce qu’un locataire doit faire", "Explain what a quiet animal is", "Explique-moi ce qu’est une pénalité ici", "Explique ce qu’est une pénalité là", "Explique ce qu’est un préavis dans ce règlement", "Explain what a penalty is here"]) assert.ok(!explainsAThing(request, at), request);
    // « V » is one letter, and it stands in the file.
    assert.ok(!standsAlone("What does V mean?", RULES));
    for (const [request, text, reads] of [["Explain what a mortgage is", /^Sixteen/, false], ["How long does milk keep?", /^Sixteen/, true], ["What is the penalty?", /do not answer/, true]]) {
      const model = silk();
      const file = "/ok/Letter.docx";
      const box = setup({ model, opened: { [file]: NOTE } });
      await box.docs.open(box.session.id, { path: file });
      const said = await box.ask(request);
      assert.match(said.text, text, request);
      // It is read first, but for « explain », which would explain the file.
      assert.equal(/heating in our/.test(model.asked[0]), reads, request);
    }
  });
  it("that yes or no would answer reads the draft first, whatever words it takes", async () => {
    const PICNIC = "You are invited to our summer picnic on Saturday, from noon to 4 p.m. at Elm Park. Hot dogs and lemonade are on us. Please leave pets at home.";
    const at = heldBy(PICNIC);
    for (const request of ["Can I bring my dog?", "Do I need an umbrella?", "Are bikes ok?", "Are cats accepted?", "Will there be a raffle?", "Is there wheelchair access?", "Can Marie come too?", "What do people wear?", "Which band plays first?", "What if I am late?", "Peut-on fumer ?", "Est-ce que les chats sont acceptés ?", "Y aura-t-il de la musique ?", "Un enfant de dix ans serait-il accepté ?", "On s'habille comment ?", "Les voisins sont invités aussi ?", "S'il neige, on annule ?", "If it snows, is it cancelled?", "Et mon chien, il peut venir ?", "The food is free?", "How many tables are there?", "C'est combien la soirée ?"]) {
      assert.ok(!isOfAnything(request, (words) => at(words) > 0), request);
      for (const isFile of [true, false]) assert.ok(!mayBeOfElsewhere(request, isFile, at), request);
    }
    // True or false wherever it is asked: the draft is read, and it may be asked again without it.
    for (const request of ["Can I freeze cooked rice?", "Do cats dream?", "Is a tomato a fruit?", "Is it rude to eat with your hands?", "Faut-il un visa pour aller au Japon ?", "Les serpents dorment-ils ?", "My cat keeps sneezing, should I take it to the vet?", "C'est quand la fête des Pères ?"]) {
      assert.ok(!isOfAnything(request, (words) => at(words) > 0), request);
      assert.ok(mayBeOfElsewhere(request, false, at), request);
    }
    const model = silk(true);
    const box = setup({ model });
    box.start({ kind: "text", blocks: [p("b1", PICNIC)] });
    await box.ask("Are cats accepted?");
    assert.match(model.asked.join("\n"), /leave pets at home/);
  });
  it("a rewriting whose first words say that something was not mentioned is kept", async () => {
    const model = silk();
    const own = await model.local();
    const box = setup({ model: { ...model, local: async () => ({ ...own, generate: async () => ({ text: "The letter did not mention the fee, and we would love to hear about it.", finish: "stop", usage: { prompt: 9, output: 9 } }) }) } });
    box.start({ kind: "text", blocks: [p("b1", "Your letter did not mention the fee. Tell us what it is.")] });
    const said = await box.ask("Say it more warmly, here in the chat");
    assert.match(said.text, /did not mention the fee/);
  });
  it("is answered as if nothing was open, at once or after the text was read", async () => {
    for (const [request, reads] of [["What is a synonym for « busy »?", 0], ["Give me three ideas for a team lunch.", 0], ["How many ounces are in a pound?", 1]]) {
      const model = silk();
      const box = setup({ model });
      box.start(NOTE);
      const said = await box.ask(request);
      assert.equal(said.text, "Sixteen.", request);
      assert.deepEqual([said.citations.length, model.asked.filter((one) => /heating in our/.test(one)).length], [0, reads], request);
    }
  });
  it("of the text itself, is answered from the text, and its silence is said", async () => {
    const knows = setup({ model: silk(true) });
    knows.start(NOTE);
    assert.equal((await knows.ask("Since when has the heating been broken?")).text, "Since Monday [1].");
    const silent = setup({ model: silk() });
    silent.start(NOTE);
    assert.match((await silent.ask("What is the phone number?")).text, /do not answer/);
  });
});

describe("work beside the open text", () => {
  const doc = { id: "d", title: "Note", content: NOTE };
  const job = (text) => decideJob({ text, doc, attachments: [] });
  it("a note with its own words, or a thank you to somebody, is a new text; a part of the letter is not", () => {
    for (const request of ["Write a two line note: the printer is out of paper.", "Écris un mot de deux lignes : l'imprimante n'a plus de papier.", "Write a one line thank you to a neighbour.", "Draft a short message saying we are closed", "I also need a note for the babysitter", "J'ai aussi besoin d'une affiche pour la vente"]) assert.equal(job(request), "write", request);
    for (const request of ["Add a note: the printer is out of paper", "Write a closing line", "Write a note at the end: call before 5", "Write one line to thank him", "Écris un post-scriptum sur la fenêtre brisée"]) assert.equal(job(request), "edit_text", request);
  });
  it("words for somebody whom the text does not name leave it as it is", async () => {
    for (const [request, made] of [["Now write two lines to our plumber to confirm Thursday morning.", true], ["Write to my sister that I will be late", true], ["Can you do a quick message to the plumber about the sink?", true], ["Write to Mr. Roy that we will call", false], ["Write to Mrs. Diaz instead", false], ["Write to my sister about it", false], ["Write to Ana only", false], ["Write to the tenants", false], ["Écris un objet pour parents pressés", false], ["Write a message to the tenants at the end of the letter", false]]) {
      const box = setup();
      const open = box.start(NOTE);
      const said = await box.ask(request);
      assert.equal(said.docId !== undefined && said.docId !== open.id, made, request);
      if (made) assert.equal(textOf(box.docs.get(open.id)), textOf({ content: NOTE }), request);
    }
  });
  it("a text on something else is a new one, and what is of the letter is proposed in the letter", async () => {
    for (const [request, made] of [["Write a haiku about snow.", true], ["Make a packing list for a weekend of camping.", true], ["Écris une phrase pour féliciter une collègue.", true], ["Write a conclusion.", false], ["Write a list of what is broken.", false], ["Make some changes to the tone.", false], ["Write a line to thank him.", false], ["Write a paragraph about parking.", false], ["Write a one paragraph review of a restaurant.", true], ["Écris des vœux pour une amie malade.", true], ["Add « Please bring your own chairs and a warm coat » at the end.", false]]) {
      const box = setup();
      const open = box.start(NOTE);
      const said = await box.ask(request);
      assert.equal(said.docId !== undefined && said.docId !== open.id, made, request);
      if (made) assert.equal(textOf(box.docs.get(open.id)), textOf({ content: NOTE }), request);
    }
  });
  it("a text that comes with the request is the one that is worked on", async () => {
    for (const request of ["Make this shorter: « I am writing to let you know that the meeting is over. »", "Raccourcis ceci : « Je vous écris afin de vous informer que la réunion est terminée. »", "Could this be shorter? « I would like to take this opportunity to thank you all. »", "Is « Me and him went to the store yesterday » correct?", "Mets « Le rapport a été rédigé par Sam » à la voix active."]) {
      const box = setup();
      const open = box.start(NOTE);
      const said = await box.ask(request);
      assert.equal(said.changeSetId, undefined, request);
      assert.equal(textOf(box.docs.get(open.id)), textOf({ content: NOTE }), request);
    }
    // Words to put in the letter, and words quoted from it: it is the letter that changes.
    const box = setup();
    const open = box.start(letter);
    const said = await box.ask("Make this shorter: « The meeting is on Monday. It will be very long. »");
    assert.equal(said.docId, open.id);
  });
});

describe("what was told long before in the conversation", () => {
  const talk = async (first, asked, between = ["What is a synonym for « busy »?", "How do I spell « necessary »?", "What does « RSVP » mean?", "Is it « fewer people » or « less people »?"]) => {
    const model = silk();
    const box = setup({ model, memory: true });
    for (const one of [first, ...between]) await box.ask(one);
    const from = model.asked.length;
    const message = await box.ask(asked);
    return { sent: model.asked.slice(from).join("\n"), message };
  };
  it("comes back with the request that needs it, and is not said to come from the memory", async () => {
    for (const [first, asked, line] of [
      ["I am organising the bake sale and I have 14 volunteers.", "If every volunteer brings 2 cakes, how many cakes will there be?", /- I am organising the bake sale and I have 14 volunteers\./],
      ["Swimming lessons cost 12 dollars a week for each child. Put that in one line.", "I have 2 children. What will 8 weeks cost me?", /- Swimming lessons cost 12 dollars/],
      ["Our club fee is 45 dollars a year for each person.", "A family of 3 is joining. What do they pay in all?", /- Our club fee is 45 dollars/],
      ["Nous avons choisi la salle Laurier pour l'assemblée.", "Dans quelle salle se tient l'assemblée, déjà ?", /- Nous avons choisi la salle Laurier/],
    ]) {
      const { sent, message } = await talk(first, asked);
      assert.match(sent, line, asked);
      assert.equal(message.used, undefined);
    }
  });
  it("what was to be forgotten stays so, and a secret goes in no text", async () => {
    const between = ["Forget what I said about the parking"];
    assert.doesNotMatch((await talk("The parking costs 14 dollars.", "How much is the parking?", between)).sent, /- The parking costs/);
    assert.match((await talk("The parking costs 14 dollars.", "How much is the parking?")).sent, /- The parking costs 14 dollars/);
    assert.doesNotMatch((await talk("The password of the club account is Maple-4471.", "Write a note on how to join the club account")).sent, /4471/);
  });
  it("an order, a question and a text that was brought are not told again", async () => {
    for (const first of ["Write a title for my bake sale with 14 volunteers", "How many volunteers does a bake sale need?", "Correct this: « The volunteers of the bake sale is 14. »"]) {
      const { sent } = await talk(first, "If every volunteer brings 2 cakes, how many cakes will there be?");
      assert.doesNotMatch(sent, /earlier conversations/, first);
    }
  });
  it("beside a note that has no word of the question, the note is not read; it is when it has one", async () => {
    for (const [told, asked, reads] of [
      ["Our hall holds 80 people.", "How many people can we invite to the hall?", 0],
      ["Our hall holds 80 people.", "Since when has the heating been broken?", 1],
      ["The visit is on Tuesday.", "Is this about the visit?", 1],
    ]) {
      const model = silk();
      const box = setup({ model });
      box.start(NOTE);
      await box.ask(told);
      const from = model.asked.length;
      await box.ask(asked);
      assert.equal(model.asked.slice(from).some((one) => /heating in our/.test(one)), reads > 0, asked);
    }
  });
  it("« write him two lines » is for somebody they told of, unless the open text is to somebody", async () => {
    const note = { kind: "text", blocks: [p("b1", "The printer is out of paper. Please refill the tray.")] };
    for (const [open, told, asked, leaves] of [
      [note, "Our coach is Mr. Delgado.", "Write him two lines to say practice is cancelled.", true],
      [note, "Mon propriétaire s'appelle M. Bélanger.", "Écris-lui deux lignes pour dire que le chauffage fonctionne.", true],
      [note, "Our coach is Mr. Delgado.", "Write two lines to our coach, to ask him to move practice to Monday.", true],
      [note, "Hello.", "Écris un mot à ma voisine pour la remercier de son aide", true],
      [note, "Hello.", "J'ai aussi besoin d'un rappel pour les bénévoles", true],
      [note, "Hello.", "Write a short line for my niece's graduation card", true],
      [note, "Hello.", "Write a line for the second paragraph", false],
      [note, "Hello.", "Write to the staff to tell them about it", false],
      [note, "The store closes on Sunday.", "Write to them that we are sorry.", false],
      [NOTE, "Our coach is Mr. Delgado.", "Write him that it is urgent.", false],
      // What is told first, then what is asked.
      [note, "Hello.", "Ms. Lin ordered 12 lamps at 30 dollars each. Write a line to confirm the order.", true],
      [note, "Hello.", "The tray is empty again. Write a line to say thank you.", false],
      [note, "Hello.", "Our coach is ill. Add a line to say so.", false],
    ]) {
      const box = setup({ model: silk() });
      const doc = box.start(open);
      await box.ask(told);
      const said = await box.ask(asked);
      assert.equal(said.docId !== doc.id, leaves, asked);
    }
  });
  it("beside a text with amounts of its own, « what do I pay? » is asked of it", async () => {
    const model = silk();
    const box = setup({ model });
    box.start(NOTE);
    await box.ask("Swimming lessons cost 12 dollars a week.");
    const from = model.asked.length;
    await box.ask("What do I pay in all?");
    assert.match(model.asked.slice(from).join("\n"), /heating in our/);
  });
  it("a thing of its own does not carry the last question with it", () => {
    const last = "Que veut dire « pi² » ?\n« pi² » désigne le nombre pi multiplié par lui-même.";
    for (const request of ["Un nom de chat ?", "Donne-moi un nom de chat, s'il te plaît", "Give me a cat name please", "Il me faut un nom de chat", "Ça se mange cru, le navet ?"]) assert.ok(!goesOn(request, last), request);
    for (const request of ["Et pour trois carrés ?", "Pourquoi ?", "Plus court", "Plus court, svp", "C'est vrai ?", "Un autre exemple ?"]) assert.ok(goesOn(request, last), request);
  });
});
