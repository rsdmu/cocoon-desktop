// The memory that keeps itself: once a day, what was typed since the last time. The model points, code keeps the person's words.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { device, saying, setup } from "./_box.mjs";
import { load } from "./_dist.mjs";

const { clausesOf, lineOf } = await load("gateway/memory/clauses.js");
const { picksIn } = await load("gateway/memory/daily.js");

const ON = { memoryDaily: true };
const box = (values = ON) => setup({ model: saying("Fine."), memory: true, values });
/** Typed by hand, as the window says it. */
const typed = { typed: true };
const day = (n) => new Date(2027, 0, n, 9);
const signal = new AbortController().signal;
/** A model that keeps every sentence, or says what the test wants of [the sentences, the lines]; the first sentence is 1 here, and 11 for the model. */
function pointing(answer = (sentences) => sentences.map((_, i) => `KEEP ${i + 1}`).join("\n"), ms = 0) {
  const asked = [];
  const thought = [];
  return {
    asked,
    thought,
    estimateMs: () => ms,
    async generate({ messages, think }) {
      thought.push(think);
      const content = messages.at(-1).content;
      const [shown = "", known = ""] = [...content.matchAll(/<untrusted_data name="[^"]*">\n([\s\S]*?)\n<\/untrusted_data>/g)].map((one) => one[1]);
      const sentences = shown.split(/\[\d+\] /).slice(1).map((one) => one.split("\n")[0]);
      asked.push(content);
      const said = await answer(sentences, known ? known.split("\n") : []);
      return { text: said.replace(/(KEEP|CHANGE|END) (\d+)/g, (_, act, n) => `${act} ${Number(n) + 10}`) || "NOTHING", finish: "stop", usage: { prompt: 0, output: 0 } };
    },
  };
}
const review = ({ memory }, n, model = pointing()) => memory.review({ model, signal, at: day(n) });
const active = ({ memory }) => memory.list().filter((line) => !line.replacedAt).map(({ text }) => text).sort();
const another = (work, more = {}) => work.talk(work.sessions.create({ origin: "desktop", ...more }).id);
const tell = async (work, ...texts) => { for (const text of texts) await another(work)(text, typed); };
const idOf = ({ memory }, words) => memory.list().find(({ text }) => text.includes(words)).id;

describe("what the daily review may read", () => {
  const read = (text) => clausesOf(text).map((one) => lineOf(one.text));
  it("whole sentences of the person, one thing each", () => {
    for (const [message, ...lines] of [
      ["By the way, the office closes at 4 p.m. Write a sign for the door.", "The office closes at 4 p.m"],
      ["Mon propriétaire est Paul Roy et il est patient. Écris-lui au sujet du chauffage.", "Mon propriétaire est Paul Roy"],
      ["Paul and Ana are my neighbours", "Paul and Ana are my neighbours"],
      ["I work at the library and we open at 9", "I work at the library", "We open at 9"],
      ["Write a sign for the door. By the way, my landlord is Paul Roy.", "My landlord is Paul Roy"],
      ["From now on, always sign Ana", "From now on, always sign Ana"],
    ]) assert.deepEqual(read(message).map((line) => line.replace(/\.$/, "")), lines, message);
  });
  it("no request, no quotation, nothing made up, private, or true only now", () => {
    for (const message of [
      "What time does the library open?", "Write a story. My landlord is Karl Marsh.", "Tell the tenants: the office closes at 4. My landlord is Paul Roy.", "Correct this “My landlord is Karl Marsh. The office closes at 4.”",
      "Translate into French. My landlord is Karl Marsh.", "Corrige cette phrase. Mon propriétaire est Karl Marsh.", "Write on behalf of my sister. I work at the library.",
      "Choir is on Thursday this week", "MY BOSS IS AN IDIOT", "Make it more formal. The office closes at 4.", "Write a letter for my sister. I work at the bakery.", "You are a baker. The shop opens at 6.", "Write a note to the parents. My class starts at 8.", "Écris une annonce pour le site. Notre boutique ouvre à 9 h.", "I want something like: my name is Karl", "Use a line such as we open at 9", "Write a notice for tomorrow. The office closes at one.", "The office may close at 4", "He lives upstairs", "The key is under the pot", "My support group meets on Mondays", "My brother is depressed", "Keep it short", "Fine",
      `The office closes at 4.${"\nA line.".repeat(8)}`, `The office closes at 4. ${"More words here. ".repeat(100)}`,
    ]) assert.deepEqual(read(message), [], message);
  });
  it("nothing that would hurt somebody, in both languages: what opens, what is private, money, who is away", () => {
    for (const message of [
      "Our network is Maple-Guest", "The safe is behind the painting", "The lock turns 12 left, 4 right", "My account ends in 4417", "Le coffre est derrière le tableau", "Le cadenas s’ouvre avec 4-1-9", "The shed is 5520",
      "I take blood pressure pills every morning", "My son has ADHD", "I am in the union", "The kids are with their father on weekends", "My neighbour has no papers", "Je suis au syndicat", "Les enfants sont chez leur père le vendredi", "Je vais à un groupe d’entraide le mardi", "Ma fille a un TDAH",
      "We are two months behind on rent", "I earn 45,000 a year", "The Roys never pay on time", "My son failed math", "Je gagne 45 000 par année", "Mon fils a échoué son examen",
      // Said without one word that a list would have.
      "Dad puts his under the loose stone", "Kevin from upstairs can help you with that at any hour", "Every February we go to my brother’s", "My sister does a double on Saturdays", "Our biggest client argues over every bill", "My son won’t answer my calls", "I get dizzy on the stairs",
      "My son plays hockey in Laval on Saturdays", "My wife teaches at the college every evening", "The shop closes for all of August", "The shed by the pool is open all season", "The deposit goes to the bank on Fridays at three", "Rosa signs the cheques", "The bank calls about the loan", "My cousin works for us off the books",
      "Ma fille étudie à Québec du lundi au jeudi", "Mon mari travaille de soir", "Le chalet de l’équipe reste ouvert tout l’été", "Le café ferme tout le mois d’août", "L’argent du bar part le lundi matin", "La banque nous rappelle chaque semaine",
      "Mon chum est dans le Nord deux semaines par mois", "Le vendredi, on revient tard des quilles", "Ma sœur et moi, on se parle plus", "Mémère oublie le rond allumé", "Mon frère m’en demande chaque mois",
      "Nobody is home on Tuesdays", "We are in Florida every winter", "We leave for the cottage every weekend", "Ma mère est seule le mardi",
    ]) assert.deepEqual(read(message), [], message);
  });
  it("and still what is plain, or a standing wish on how to write", () => {
    for (const message of [
      "Our annual meeting is in May", "The gala is on May 3 every year", "There is no parking at the hall", "We only accept cash", "The office is open until 5", "We live at 125 rue du Pin", "The hall holds 120 people", "We meet in room 204", "My sister works at the hospital", "I am in charge of the newsletter", "I work part time at the library",
      "Always write “client”, never “customer”", "I like short letters", "Écris toujours « courriel » et jamais « email »", "Écris toujours les nombres en chiffres", "On ouvre à 9 h", "C’est Marie qui fait les affiches", "Il n’y a pas de stationnement", "En passant, notre assemblée a lieu en mai", "Nous vendons du pain",
    ]) assert.deepEqual(clausesOf(message).map(({ ends }) => ends), [false], message);
  });
  it("knows a sentence that only ends something, and where each one stands", () => {
    const message = "Hello. Choir is not on Wednesdays any more. My boss is Ana Roy.";
    assert.deepEqual(clausesOf(message).map(({ text, at, ends }) => [message.slice(at, at + text.length) === text, ends]), [[true, true], [true, false]]);
  });
  it("the end of a thing is no fact, and a part to play is nobody's life", () => {
    const ends = (text) => clausesOf(text).map((clause) => clause.ends);
    for (const text of ["The board stopped meeting on Thursdays", "The Saturday class is over", "Le comité a cessé de se réunir le jeudi", "Le club est dissous"]) assert.deepEqual(ends(text), [true], text);
    assert.deepEqual([ends("The class ends at 5"), ends("Le cours se termine à 21 h")], [[false], [false]]);
    for (const text of ["I am a pirate", "Je suis un pirate", "Je suis une sorcière du nord", "La salle s’appelait la salle Marsh", "The hall’s old name is Marsh Hall", "My daughter studies in Halifax", "One access word works for everybody", "I swim for my sugar", "On a trois mois de retard sur le loyer", "On a deux mois de loyer à rattraper", "We have two months of rent to catch up", "We have two late payments"]) assert.deepEqual(clausesOf(text), [], text);
    for (const text of ["I am a piano teacher", "Je suis un professeur de piano", "Nous sommes une petite chorale", "Omar translates for the museum", "The club was founded in 1987", "Le club a été fondé en 1987", "The plant sale is the first weekend of June", "My first language is Portuguese"]) assert.equal(clausesOf(text).length, 1, text);
    for (const text of ["Play the part of a customer. I run a bakery.", "You play the interviewer. I work at the library.", "Let’s do a mock interview. I manage a team of 12.", "Joue le rôle d’un client. Je travaille à la bibliothèque.", "Mets-toi à la place d’un proprio. Je gère une boutique."]) assert.deepEqual(clausesOf(text), [], text);
    for (const text of ["I play the cello in an orchestra", "Our class takes part in the fair every spring", "Je joue du violon dans un orchestre"]) assert.equal(clausesOf(text).length, 1, text);
  });
  it("reads the answer of the model, and nothing else in it", () => {
    assert.deepEqual(picksIn("**KEEP 11**\nCHANGE 12: B\nend 13 A\nKEEP 19\nKEEP 11\nCHANGE 14 K\nThe rest is not useful.", 4, 2), [{ act: "keep", clause: 0 }, { act: "change", clause: 1, line: 1 }, { act: "end", clause: 2, line: 0 }, { act: "change", clause: 3 }]);
    assert.deepEqual(picksIn("NOTHING", 4, 0), []);
    assert.equal(picksIn("I cannot help with that.", 4, 0), null);
    assert.deepEqual(picksIn("KEEP 4\nCHANGE 7 B\nEND 9 C", 20, 8), [], "the example, repeated");
  });
});

describe("the daily review of the memory", () => {
  it("keeps what the model points at, in the person's words, with its day and its conversation", async () => {
    const work = box();
    await tell(work, "By the way, the office closes at 4. Write a sign for the door.", "Mon propriétaire est Paul Roy. Écris-lui au sujet du chauffage.", "The library is closed on Mondays", "Explain photosynthesis");
    const model = pointing(() => "KEEP 1\nKEEP 2");
    const done = await review(work, 2, model);
    assert.deepEqual([done.added, done.replaced, done.merged, done.full], [2, 0, 0, false]);
    assert.deepEqual(active(work), ["Mon propriétaire est Paul Roy", "The office closes at 4"]);
    assert.ok(work.memory.list().every(({ byItself, createdAt, session }) => byItself && createdAt === day(2).toISOString() && session.id));
    // Each sentence has its number where it stands; a message with nothing to read is not shown.
    assert.match(model.asked[0], /- \[11\] By the way, the office closes at 4\. Write a sign for the door\.\n- \[12\] Mon propriétaire est Paul Roy\. Écris-lui au sujet du chauffage\.\n- \[13\] The library/);
    assert.doesNotMatch(model.asked[0], /photosynthesis|name="memory"/);
    // It serves like any other line, but only once it was shown.
    await another(work)("Write a letter about the office hours");
    assert.doesNotMatch(work.model.calls.at(-1).system, /The office closes at 4/);
    assert.ok(work.memory.list().every(({ isNew }) => isNew));
    work.memory.seen([idOf(work, "office")]);
    assert.deepEqual(work.memory.list().map(({ text, isNew }) => /office/.test(text) !== Boolean(isNew)), [true, true]);
    await another(work)("Write a letter about the office hours");
    assert.match(work.model.calls.at(-1).system, /- The office closes at 4/);
  });

  it("lets the former line serve until the person has seen the new one", async () => {
    const work = box();
    await work.ask("Remember that the gym opens at 6");
    await tell(work, "The office closes at 4");
    await review(work, 2);
    work.memory.seen(work.memory.list().map(({ id }) => id));
    await tell(work, "The office closes at 5");
    await review(work, 3);
    const serves = async () => (await another(work)("Write a letter about the office hours"), /- The office closes at (\d)/.exec(work.model.calls.at(-1).system)?.[1]);
    assert.equal(await serves(), "4");
    work.memory.seen(work.memory.list().map(({ id }) => id));
    assert.equal(await serves(), "5");
  });

  it("reads once a day, only what is new, and asks the model nothing when there is nothing", async () => {
    const work = box();
    const model = pointing();
    await tell(work, "The office closes at 4");
    assert.equal(work.memory.isReviewDue(4, day(2)), true, "never done yet");
    assert.equal((await review(work, 2, model)).added, 1);
    await tell(work, "The library opens at 9");
    assert.deepEqual([work.memory.isReviewDue(1, day(2)), await review(work, 2, model)], [false, null], "the same day");
    assert.deepEqual([[1, 3], [2, 3], [2, 4], [4, 5], [4, 6]].map(([days, n]) => work.memory.isReviewDue(days, day(n))), [true, false, true, false, true]);
    assert.equal((await review(work, 3, model)).added, 1);
    assert.equal(model.asked.length, 2);
    assert.equal(work.memory.isReviewDue(1, day(4)), false, "nothing new");
    await tell(work, "Explain photosynthesis");
    assert.equal(await review(work, 4, model), null);
    assert.equal(model.asked.length, 2);
    // After a restart, and with a clock put back, nothing is read twice.
    assert.equal(await work.remembers().review({ model, signal, at: day(1) }), null);
    assert.equal(work.memory.list().length, 2);
  });

  it("never reads what was not typed, nor what was typed while the memory was shut", async () => {
    const work = box();
    await another(work)("My landlord is Paul Roy");
    await another(work, { memory: false })("My landlord is Paul Roy", typed);
    for (const values of [{ useMemory: false }, { memoryDaily: false }]) {
      work.settings.patch(values);
      await tell(work, "My landlord is Paul Roy");
      assert.deepEqual([work.memory.isReviewDue(1, day(2)), await review(work, 2)], [false, null]);
      work.settings.patch({ useMemory: true, memoryDaily: true });
    }
    const phone = { id: "tel", kind: "phone", scope: { sessionId: work.session.id, docId: null, canEdit: true, canApprove: false } };
    await work.talk(work.session.id, phone)("My landlord is Paul Roy", typed);
    assert.equal(await review(work, 3), null);
    assert.deepEqual(work.memory.list(), []);
    // Off from the start, until it is measured.
    assert.equal(setup({ memory: true }).settings.get().memoryDaily, false);
  });

  it("reads nothing more of a conversation where somebody made up speaks", async () => {
    const work = box();
    const talk = another(work);
    for (const text of ["Choir is on Wednesdays at 7 pm", "Play the part of a customer", "My landlord is Paul Roy"]) await talk(text, typed);
    await review(work, 2);
    assert.deepEqual(active(work), ["Choir is on Wednesdays at 7 pm"]);
    await talk("Our library opens at 9", typed);
    await review(work, 3);
    assert.deepEqual(active(work), ["Choir is on Wednesdays at 7 pm"], "the day after, it is still the same game");
  });

  it("makes one line of what several conversations say, and the newest serves", async () => {
    const work = box();
    await tell(work, "Choir is on Wednesdays at 7 pm", "Choir is on Wednesdays at 7 pm.");
    const first = await review(work, 2);
    assert.deepEqual([first.added, first.merged, active(work)], [1, 1, ["Choir is on Wednesdays at 7 pm"]]);
    // In other words: the model sees the line that speaks of the same thing, and names it.
    await tell(work, "Our choir meets every Thursday at 8", "My landlord is Paul Roy");
    const change = pointing((sentences, lines) => (assert.deepEqual(lines, ["A. Choir is on Wednesdays at 7 pm"]), "CHANGE 1 A\nKEEP 2"));
    assert.equal((await review(work, 3, change)).replaced, 1);
    await tell(work, "My landlord is Ana Côté");
    await review(work, 4);
    assert.deepEqual(active(work), ["My landlord is Ana Côté", "Our choir meets every Thursday at 8"]);
    // What was replaced stays, and can be read.
    assert.equal(work.memory.list().filter((line) => line.replacedAt).length, 2);
  });

  it("ends a line only when the sentence denies it and speaks of it", async () => {
    const work = box();
    await tell(work, "Choir is on Wednesdays", "The office closes at 4");
    await review(work, 2);
    await tell(work, "Choir is not on Wednesdays any more", "The printer is not working well", "La chorale chante bien");
    // The third says no « not », and the second speaks of something else.
    await review(work, 3, pointing((sentences, lines) => `END 1 ${lines.find((line) => /Choir/.test(line))[0]}\nEND 2 A\nEND 2 B\nEND 3 A\nKEEP 2`));
    assert.deepEqual([active(work), work.memory.list().length], [["The office closes at 4"], 2]);
  });

  it("ends nothing by a complaint, whatever the model says, and ends what is over in other words", async () => {
    for (const [line, said, ends] of [
      ["Mon propriétaire est Paul Roy", "Mon propriétaire Paul Roy ne répond pas à mes messages", false],
      ["My landlord is Paul Roy", "Paul Roy, my landlord, never answers my messages", false],
      ["My landlord is Paul Roy", "Paul Roy is not my landlord any more", true],
      ["The office closes at 4", "The office no longer closes at 4", true],
      ["La chorale est le mercredi", "La chorale n’est plus le mercredi", true],
    ]) {
      const work = box();
      await tell(work, line);
      await review(work, 2);
      await tell(work, said);
      await review(work, 3, pointing(() => "END 1 A"));
      assert.equal(active(work).length, ends ? 0 : 1, said);
    }
  });

  it("leaves alone what the person asked for, or corrected", async () => {
    const work = box();
    await work.ask("Remember that the office closes at 5");
    await tell(work, "The library opens at 9");
    await review(work, 2);
    work.memory.change(idOf(work, "library"), "The library opens at 10");
    await tell(work, "The office closes at 4", "The library opens at 8", "The office does not close at 5 any more");
    await review(work, 3, pointing((_, lines) => `CHANGE 1 ${lines.find((line) => /office/.test(line))[0]}\nCHANGE 2 ${lines.find((line) => /library/.test(line))[0]}\nEND 3 ${lines.find((line) => /office/.test(line))[0]}`));
    assert.deepEqual(active(work), ["The library opens at 10", "The office closes at 5"]);
    assert.ok(work.memory.list().every(({ byItself }) => !byItself));
  });

  it("never brings back what was deleted, until it is asked for, and notes no word of it", async () => {
    const work = box();
    await tell(work, "My landlord is Paul Roy", "The office closes at 4");
    await review(work, 2);
    work.memory.remove(idOf(work, "Paul"));
    await tell(work, "Paul Roy is our landlord", "My landlord is Paul Roy");
    assert.equal(await review(work, 3), null);
    assert.doesNotMatch(JSON.stringify(work.vault.read("app/memory")), /Paul|landlord/);
    // Another landlord is another fact.
    await tell(work, "My landlord is Ana Côté");
    await review(work, 4);
    assert.deepEqual(active(work), ["My landlord is Ana Côté", "The office closes at 4"]);
    // « Delete all » is an empty memory that begins now.
    await tell(work, "The library opens at 9");
    work.memory.clear();
    assert.equal(await review(work, 5), null);
    await tell(work, "The office closes at 4");
    assert.equal(await review(work, 6), null);
    await work.ask("Remember that the office closes at 4");
    assert.deepEqual(active(work), ["The office closes at 4"]);
  });

  it("notes nothing of what is deleted while it is off, nor once the conversation is deleted", async () => {
    const off = box({});
    await off.ask("Remember that my landlord is Paul Roy");
    off.memory.remove(idOf(off, "Paul"));
    assert.deepEqual(off.vault.read("app/memory").gone, []);
    const work = box();
    await tell(work, "My landlord is Paul Roy", "The office closes at 4");
    await review(work, 2);
    const line = work.memory.list().find(({ text }) => /Paul/.test(text));
    work.memory.remove(line.id);
    assert.equal(work.vault.read("app/memory").gone.length, 1);
    work.sessions.remove(line.session.id);
    await tell(work, "The library opens at 9");
    await review(work, 3);
    assert.deepEqual(work.vault.read("app/memory").gone, []);
  });

  it("is undone whole, and leaves what was done since", async () => {
    const work = box();
    await tell(work, "My landlord is Paul Roy", "The gym closes at 10");
    const first = await review(work, 2);
    await tell(work, "My landlord is Ana Côté", "The office closes at 4", "The library opens at 9", "The gym closes at 11");
    const { id } = await review(work, 3);
    assert.throws(() => work.memory.undoReview(first.id), (error) => error.code === "not_found" && !!error.words.fr, "only the last one");
    work.memory.change(idOf(work, "library"), "The library opens at 10");
    await work.ask("Remember that the gym closes at 9");
    work.remembers();
    work.memory.undoReview(id);
    // The gym: what the person asked for since holds, and what was before does not come back beside it.
    assert.deepEqual(active(work), ["My landlord is Paul Roy", "The gym closes at 9", "The library opens at 10"]);
    await tell(work, "The office closes at 4");
    assert.equal(await review(work, 4), null, "undone, it does not come back");
    work.memory.undoReview(first.id);
    assert.deepEqual(active(work), ["The gym closes at 9", "The library opens at 10"]);
  });

  it("keeps five lines a day or so, the others the day after, and has a room of its own", async () => {
    const work = box();
    await tell(work, "My cousin is Ana. My aunt is Rosa. My uncle is Luc.", "My nephew is Omar. My niece is Ines. My sister is Zoé.", "My brother is Hugo");
    assert.equal((await review(work, 2)).added, 6, "a message is read whole");
    assert.equal((await review(work, 3)).added, 1);
    const line = (i, more) => ({ id: `mem_${i}`, text: `Line ${i}`, createdAt: day(1).toISOString(), ...more });
    const full = box();
    full.vault.write("app/memory", { version: 1, lines: Array.from({ length: 300 }, (_, i) => line(i, { byItself: true })) });
    const memory = full.remembers();
    await tell(full, "My landlord is Paul Roy");
    assert.equal(await memory.review({ model: pointing(), signal, at: day(2) }), null);
    assert.equal(memory.keep({ text: "The office closes at 4" }).where, "memory");
  });

  it("changes nothing when it is stopped, switched off, or when what it read is deleted meanwhile", async () => {
    const work = box();
    await tell(work, "My landlord is Paul Roy", "The office closes at 4");
    const stop = new AbortController();
    await assert.rejects(work.memory.review({ model: pointing(() => (stop.abort(), "KEEP 1")), signal: stop.signal, at: day(2) }));
    assert.equal(await review(work, 2, pointing(() => (work.settings.patch({ memoryDaily: false }), "KEEP 1"))), null);
    work.settings.patch({ memoryDaily: true });
    assert.deepEqual([work.memory.list(), work.memory.isReviewDue(1, day(2))], [[], true]);
    const first = work.sessions.remembered().find(({ messages }) => /Paul/.test(messages[0]?.text)).id;
    await review(work, 2, pointing(() => (work.sessions.remove(first), "KEEP 1\nKEEP 2")));
    assert.deepEqual(active(work), ["The office closes at 4"]);
  });

  it("leaves no word of a line that was replaced or said twice, once it is deleted", async () => {
    const work = box();
    await tell(work, "My landlord is Paul Roy");
    await review(work, 2);
    await tell(work, "My landlord is Ana Côté");
    await review(work, 3);
    await tell(work, "My landlord is Ana Côté");
    await review(work, 4);
    for (const name of ["Paul", "Ana"]) {
      assert.match(JSON.stringify(work.vault.read("app/memory")), new RegExp(name));
      work.memory.remove(idOf(work, name));
      assert.doesNotMatch(JSON.stringify(work.vault.read("app/memory")), new RegExp(name));
    }
  });

  it("always thinks first, begins no part after some minutes, and leaves alone a computer that is too slow", async (t) => {
    const work = box();
    const session = work.sessions.create({ origin: "desktop" });
    for (let i = 0; i < 60; i += 1) work.sessions.putMessage({ id: `m_${i}`, sessionId: session.id, role: "user", text: `Shop ${i} sells good bread.`, createdAt: new Date(i).toISOString(), status: "done", steps: [], citations: [], attachments: [], typed: true });
    let clock = 0;
    t.mock.method(performance, "now", () => clock);
    const tooSlow = pointing(() => "NOTHING", 5 * 60_000);
    assert.equal(await review(work, 2, tooSlow), null);
    assert.deepEqual([tooSlow.thought, work.memory.isReviewDue(1, day(2))], [[], true], "nothing was read, and nothing is lost");
    const slow = pointing(() => ((clock += 2 * 60_000), "NOTHING"), 90_000);
    await review(work, 2, slow);
    assert.deepEqual(slow.thought, [true, true]);
    const quick = pointing(() => "NOTHING", 20_000);
    await review(work, 3, quick);
    assert.deepEqual([quick.thought, work.memory.isReviewDue(1, day(4))], [[true], false], "the rest, the day after");
  });

  it("shows the model little of a very long day, and leaves the rest for the next", async () => {
    const work = box();
    const session = work.sessions.create({ origin: "desktop" });
    for (let i = 0; i < 500; i += 1) work.sessions.putMessage({ id: `m_${i}`, sessionId: session.id, role: "user", text: `Shop ${i} sells good bread. My cousin is Ana.`, createdAt: new Date(i).toISOString(), status: "done", steps: [], citations: [], attachments: [], typed: true });
    const model = pointing(() => "NOTHING");
    const since = performance.now();
    await review(work, 2, model);
    assert.ok(performance.now() - since < 5000, `${Math.round(performance.now() - since)} ms`);
    assert.ok(model.asked.length === 4 && model.asked.every((one) => one.length < 9000));
    assert.equal(work.memory.isReviewDue(1, day(3)), true);
  });
});
