import { test } from "node:test";
import assert from "node:assert/strict";
import { createChecks } from "../../packages/harness/dist/check/index.js";
import { createEvidence } from "../../packages/harness/dist/evidence/index.js";

const evidence = createEvidence();
const checks = createChecks(evidence);
const brief = (kind, out, source, more = {}) => ({
  task: { kind, out, limits: [], demands: [], address: "vous", keep: [], ...more.task },
  sources: [{ n: 1, text: source }], facts: [], required: [], questions: [], terms: [], done: [], ...more, ...(more.task ? { task: { kind, out, limits: [], demands: [], address: "vous", keep: [], ...more.task } } : {}),
});
const ids = (draft, b) => checks.verify(draft, b).map((f) => f.check);
const NB = "\u00a0";
/** A model that gives these answers in turn; the judge always gets `judge`. */
const model = (answers, judge = "no") => ({
  calls: 0,
  profile: { maxInputTokens: 6000, maxOutputTokens: 1500 },
  countTokens: async (t) => Math.ceil(t.length / 3),
  estimateMs: () => 0,
  async generate(r) {
    this.calls++;
    const usage = { prompt: 1, output: 1 };
    if (r.topProbs) {
      const says = judge;
      return { text: says, finish: "stop", usage, probs: [{ token: says, p: 0.9, top: [{ token: says, p: 0.9 }] }] };
    }
    return { text: answers.shift() ?? "", finish: "stop", usage };
  },
});
const settle = (draft, b, m, finish = "stop") => checks.settle(draft, b, finish, { model: m, signal: new AbortController().signal });

test("French typography is put right once and for all", () => {
  const b = brief("letter", "fr", "x");
  const cases = [
    ["Bonjour ! Prêt ? Oui ; merci", "Bonjour! Prêt? Oui; merci"],
    ["Objet: réunion à 14:30", `Objet${NB}: réunion à 14${NB}h${NB}30`],
    ["Il coûte $1,234.50.", `Il coûte 1${NB}234,50${NB}$.`],
    ["Total: 25% et 12.5 %", `Total${NB}: 25${NB}% et 12,5${NB}%`],
    ['Le mot "ici" et «là»', `Le mot «${NB}ici${NB}» et «${NB}là${NB}»`],
    ["L'an dernier, à 2:30 p.m., oui", `L’an dernier, à 14${NB}h${NB}30, oui`],
    ["Voir https://a.ca/b?c=1:2 et a.b@c.ca", "Voir https://a.ca/b?c=1:2 et a.b@c.ca"],
    ["| a | b |\n|:---|---:|\n| 1 | 2 |", "| a | b |\n|:---|---:|\n| 1 | 2 |"],
    ["Ouvert de 8h à 10 h et de 13 h 30 à 15 h.", `Ouvert de 8${NB}h à 10${NB}h et de 13${NB}h${NB}30 à 15${NB}h.`],
    ["Il reste 10 hôtels.", "Il reste 10 hôtels."],
    ["Le 3 mars 2027 : 1 250 $", `Le 3 mars 2027${NB}: 1${NB}250${NB}$`],
  ];
  for (const [from, to] of cases) {
    assert.equal(checks.polish(from, b), to);
    assert.equal(checks.polish(to, b), to);
  }
  assert.equal(checks.polish("It costs 1 234,50 $ at 14 h 30 !", brief("letter", "en", "x")), "It costs $1,234.50 at 2:30 p.m.!");
});

test("what stands around the work goes, what belongs to it stays", () => {
  const b = brief("email", "en", "Tell Ana about lunch.");
  assert.equal(checks.polish("<think>hm</think>Here is the email:\n\nHi Ana,\n\nLunch is at noon.\n\nLet me know if you have questions.\n\n---\nLet me know if you'd like me to adjust the tone.", b), "Hi Ana,\n\nLunch is at noon.\n\nLet me know if you have questions.");
  assert.equal(checks.polish("Here is the plan for Monday: we meet at the office.", b), "Here is the plan for Monday: we meet at the office.");
  assert.equal(checks.polish("```\nHi Ana\n```", b), "Hi Ana");
  assert.equal(
    checks.polish("The pump cut demand by 38 percent [1]. This change is documented in passage [1].\n\n**Corrected sentence:** [1] [1]\n\n**Answer:**\nThe pump cut demand.\n\n*(Three-sentence constraint met; only passage [1] is cited as instructed.)*", b),
    "The pump cut demand by 38 percent [1].",
  );
  assert.equal(checks.polish("Answer: we meet at noon.", b), "Answer: we meet at noon.");
});

test("the request copied into the text goes, a line that only looks like it stays", () => {
  const asked = (request, out, source = "x") => ({ ...brief("rewrite", out, source), sources: [{ n: 0, text: request }, { n: 1, text: source }] });
  const move = asked("Mention that the parking is free and move the date to the top", "en");
  assert.equal(checks.polish("Hi all,\n\nRequest: Mention that the parking is free and move the date to the top.\n\nThe parking is free.", move), "Hi all,\n\nThe parking is free.");
  const say = asked("Dis aussi que la salle ferme à midi et enlève mon numéro", "fr");
  assert.equal(checks.polish("Bonjour,\n\n**Demande :** Dis aussi que la salle ferme à midi et enlève mon numéro.\n\nLa salle ferme à midi.", say), "Bonjour,\n\nLa salle ferme à midi.");
  // An email that asks for something in these words, a form that has them, a text that starts with the label.
  const chairs = asked("Write to the caretaker, we need ten more chairs in room 5 on Friday", "en");
  for (const good of ["Hi Sam,\n\nRequest: ten more chairs in room 5.\n\nThanks,", "Request: see below."]) assert.equal(checks.polish(good, chairs), good);
  const form = asked("Demande : remplacer le tapis de l’entrée", "fr", "Demande : remplacer le tapis de l’entrée\nDate : lundi");
  assert.match(checks.polish("Demande : remplacer le tapis de l’entrée\nDate : mardi", form), /tapis/);
});

test("figures: new, lost, of another currency", () => {
  const source = "The hall has 38 reserved seats and 37 free seats on March 4, 2027. The deposit is $4.";
  const b = brief("summary", "en", source);
  assert.deepEqual(ids("The hall has 38 reserved seats and 37 free seats on 2027-03-04.", b), []);
  assert.deepEqual(ids("The hall has 20 reserved seats and 18 free seats.", b), ["new-fact", "new-fact"]);
  assert.ok(ids("Le dépôt est de 400 €.", brief("translate", "fr", source)).includes("new-fact"));
  const euro = checks.verify("Le dépôt est de 4 €.", brief("translate", "fr", source)).find((f) => f.check === "new-fact");
  assert.equal(euro.fix, `4${NB}$`);
  const pairs = [{ source: "The deposit is $4.", draft: "Le dépôt est petit." }];
  assert.deepEqual(ids("Le dépôt est petit.", brief("translate", "fr", source, { pairs })), ["lost-fact"]);
});

test("claims, tone, length, language, endings", () => {
  assert.deepEqual(ids("Hello Ana, I have attached the plan.", brief("email", "en", "Tell Ana the plan is ready.")), ["action"]);
  assert.deepEqual(ids("Hello Ana, I have attached the plan.", brief("email", "en", "Tell Ana the plan is attached.")), []);
  assert.deepEqual(ids("Tu peux venir demain.", brief("email", "fr", "Venir demain")), ["address"]);
  assert.deepEqual(ids("One two three four.", brief("summary", "en", "One two three four", { task: { limits: [{ of: "words", max: 3 }] } })), ["length"]);
  assert.ok(ids("The meeting will take place in the large room of the building.", brief("translate", "fr", "x")).includes("language"));
  assert.ok(ids("We will meet in the", brief("summary", "en", "We will meet")).includes("broken"));
});

test("quotations and the numbers of the sources", () => {
  const b = brief("docqa", "en", "x", { sources: [{ n: 0, text: "When does it open?" }, { n: 1, text: "Parking is free on weekends." }, { n: 2, text: "The office opens at 9:15 a.m. on weekdays." }] });
  assert.deepEqual(checks.verify("The office opens at 9:15 a.m. [2].", b), []);
  assert.equal(checks.verify("The office opens at 9:15 a.m. [1].", b)[0].fix, "[2]");
  assert.equal(checks.verify("The office opens at 9:15 a.m. [7].", b)[0].fix, "[2]");
  assert.ok(ids("It says “the office never opens on weekdays” [2].", b).includes("quote"));
});

test("a clean draft costs no call; a wrong sentence is mended alone", async () => {
  const source = "The hall has 38 reserved seats. Lunch is at noon.";
  const b = brief("summary", "en", source);
  const idle = model([]);
  assert.equal((await settle("The hall has 38 reserved seats.", b, idle)).status, "clean");
  assert.equal(idle.calls, 0);
  const good = await settle("Lunch is at noon. The hall has 20 reserved seats. See you there.", b, model(["The hall has 38 reserved seats."]));
  assert.equal(good.text, "Lunch is at noon. The hall has 38 reserved seats. See you there.");
  assert.equal(good.status, "clean");
  const bad = await settle("The hall has 20 reserved seats.", b, model(["The hall has 55 seats.", "The hall has 66 seats."]));
  assert.equal(bad.text, "The hall has 20 reserved seats.");
  assert.equal(bad.status, "unverified");
  const cut = await settle("The hall has 38 reserved", b, model([]), "length");
  assert.equal(cut.status, "unverified");
});

test("too long after the model tried: whole sentences go, the needed one stays", async () => {
  const source = "The hall has 38 reserved seats. The mood was good. People talked.";
  const facts = evidence.facts(source, "en", "source");
  const b = brief("summary", "en", source, { facts, required: ["number:38"], task: { limits: [{ of: "words", max: 7 }] } });
  const v = await settle("The mood was good. The hall has 38 reserved seats. People talked.", b, model([]));
  assert.equal(v.text, "The hall has 38 reserved seats.");
});

test("a lost « not » is put to the judge, then mended", async () => {
  const pairs = [{ source: "Do not freeze.", draft: "Congeler." }];
  const b = brief("translate", "fr", "Do not freeze.", { pairs });
  const mended = await settle("Congeler.", b, model(["Ne pas congeler."]));
  assert.equal(mended.text, "Ne pas congeler.");
  assert.equal(mended.status, "clean");
  assert.equal((await settle("Congeler.", b, model([], "yes"))).status, "clean");
  const avoid = brief("translate", "fr", "Do not freeze.", { terms: [{ source: "freeze", use: "congeler", avoid: ["refroidir"] }] });
  assert.equal((await settle("Ne pas refroidir.", avoid, model([]))).text, "Ne pas congeler.");
});

test("a difference worked out from two figures of the sources is an answer, not an invention", () => {
  const source = "The rink sold 36.8 thousand passes in 2022 and 35.0 thousand in 2024.";
  assert.ok(!ids("Sales are still 1.8 thousand below 2022.", brief("docqa", "en", source)).includes("new-fact"));
  assert.ok(ids("Sales are still 1.9 thousand below 2022.", brief("docqa", "en", source)).includes("new-fact"));
  assert.ok(ids("Sales are still 1.8 thousand below 2022.", brief("summary", "en", source)).includes("new-fact"), "nobody asked a summary to count");
});

test("a source number after « p.m. » stays in its sentence", () => {
  assert.deepEqual(evidence.sentences("The rink sheet says 9:10 p.m. [1] while the bus sheet says 9:25 p.m. [2]. Nobody corrected it."), ["The rink sheet says 9:10 p.m. [1] while the bus sheet says 9:25 p.m. [2].", "Nobody corrected it."]);
});

test("a sentence brought back by the last repair is not said twice", async () => {
  const b = brief("email", "en", "The hall has 38 reserved seats. Lunch is at noon in the hall.");
  const v = await settle("Lunch is at noon in the hall. The hall has 20 reserved seats.", b, model(["The hall has 55 reserved seats.", "Lunch is at noon in the hall."]));
  assert.equal(v.text.match(/Lunch/g).length, 1);
  assert.ok(!v.findings.some((f) => /repeated/.test(f.note.en)));
});

const invented = (draft, source, kind = "docqa", out = "en", request) => {
  const b = brief(kind, out, source);
  if (request) b.sources.unshift({ n: 0, text: request });
  return ids(draft, b).includes("new-fact");
};

test("so many at such a price, whoever says how many", () => {
  const price = "The library charges $3 for each lost card, up to eight cards.";
  assert.ok(!invented("You owe $12 for the four cards [1].", price, "docqa", "en", "I lost four cards. What do I owe?"));
  assert.ok(invented("You owe $13 for the four cards [1].", price, "docqa", "en", "I lost four cards. What do I owe?"));
  assert.ok(!invented("Vous devez 12 $ pour les quatre cartes [1].", "La bibliothèque demande 3 $ par carte perdue.", "docqa", "fr", "J’ai perdu quatre cartes."));
});

test("what is left once two figures are taken from a third", () => {
  const parts = "Buses carried 41.2 thousand riders and ferries 6.5 thousand. The whole network carried 47.9 thousand.";
  const ask = "Reconcile these figures and flag the difference.";
  assert.ok(!invented("That leaves 200 riders unexplained [1].", parts, "docqa", "en", ask));
  assert.ok(invented("That leaves 300 riders unexplained [1].", parts, "docqa", "en", ask));
  assert.ok(invented("That leaves 200 riders unexplained [1].", parts), "three figures only when the question asks for it");
  assert.ok(!invented("With the $30 credit, $90 would remain.", "Hall $120. Credit $30.", "email"));
  assert.ok(invented("With the $30 credit, $95 would remain.", "Hall $120. Credit $30.", "email"));
});

test("dollars are not taken from people, nor years from anything", () => {
  assert.ok(invented("It comes to $70.", "The hall costs $50 and holds 20 people.", "email"));
  assert.ok(invented("Some 1,980 people came.", "In 2020, 40 people came.", "docqa"));
});

test("a fall may be said without its minus sign, a rise may not", () => {
  const table = "Ferry traffic changed by −1.4% from May.";
  assert.ok(!invented("Ferry traffic fell 1.4% [1].", table));
  assert.ok(!invented("Le trafic a reculé de 1,4 % [1].", "Le trafic a varié de −1,4 % depuis mai.", "docqa", "fr"));
  assert.ok(invented("Ferry traffic rose 1.4% [1].", table));
});

test("a figure of a table « in millions » may be said in full", () => {
  const table = "Farm receipts, in millions of dollars. Oats 1,310. Rye 212.";
  assert.ok(!invented("Oats brought in $1,310 million [1].", table));
  assert.ok(invented("Oats brought in $1,310 billion [1].", table));
  assert.ok(invented("Oats brought in $1,310 million [1].", "Oats 1,310. Rye 212."));
});

test("a repair that says the next sentence again is refused, whatever its source number", async () => {
  const b = brief("docqa", "en", "The hall has 38 reserved seats. Lunch is at noon in the hall.");
  b.sources.push({ n: 2, text: "Notice: lunch is at noon in the hall." });
  const v = await settle("The hall has 55 reserved seats [1]. Lunch is at noon in the hall [1].", b, model(["Lunch is at noon in the hall [2].", "Lunch is at noon in the hall [2]."]));
  assert.equal(v.text.match(/Lunch/g).length, 1);
  // Two sentences built alike are two sentences.
  const like = await settle("The hall opens at 9 a.m. [1]. The gym has 55 seats [1].", brief("docqa", "en", "The hall has 38 seats. The gym has 38 seats. The hall opens at 9 a.m."), model(["The gym has 38 seats [1]."]));
  assert.match(like.text, /The hall opens at 9 a\.m\. \[1\]\. The gym has 38 seats \[1\]\./);
});

const HALL = {
  en: "The hall costs $450 a day. The deposit is $45 and the projector $50. It has 80 seats and 12 tables. Cancel 14 days before and 50% is kept; 6 days before, 15%. The kitchen is $120 and cleaning $35.",
  fr: "La salle coûte 450 $ pour la journée. Le dépôt est de 45 $ et le projecteur de 50 $. Elle compte 80 places et 12 tables. Annulez 14 jours avant et 50 % est gardé; 6 jours avant, 15 %. La cuisine est à 120 $ et le ménage à 35 $.",
};

test("a sum that nobody calls a sum is an invention, whatever figures it can be made of", () => {
  for (const wrong of ["The deposit is $95 [1].", "The hall seats 92 people [1].", "The deposit is 65% [1].", "A cancellation within 20 days costs 50% [1]."]) assert.ok(invented(wrong, HALL.en), wrong);
  for (const wrong of ["Le dépôt est de 95 $ [1].", "La salle a 92 places [1].", "Le dépôt est de 65 % [1].", "Une annulation dans les 20 jours coûte 50 % [1]."]) assert.ok(invented(wrong, HALL.fr, "docqa", "fr"), wrong);
  assert.ok(invented("In total the hall has 92 seats [1].", HALL.en), "seats and tables are not added");
  assert.ok(!invented("The deposit and the projector come to $95 in total [1].", HALL.en));
  assert.ok(!invented("Le dépôt et le projecteur font 95 $ en tout [1].", HALL.fr, "docqa", "fr"));
  const passed = Array.from({ length: 200 }, (_, i) => i + 1).filter((n) => !invented(`The deposit is $${n} [1].`, HALL.en));
  assert.ok(passed.length <= 10, `${passed.length} amounts of 200 let through`);
});

/** A second draft from the recipe, with what it was asked to hold. */
const drafts = (...texts) => {
  const asked = [];
  return { asked, again: async (seed, missing) => { asked.push({ seed, missing }); const next = texts.shift() ?? ""; return typeof next === "string" ? { text: next, finish: "stop" } : next; } };
};
const settleWith = (draft, b, m, again, finish = "stop") => checks.settle(draft, b, finish, { model: m, signal: new AbortController().signal, again });

test("a new draft takes the place of one that cannot be mended, never of a better one", async () => {
  const source = "The hall has 38 reserved seats. Doors open at noon.";
  const b = brief("summary", "en", source, { facts: evidence.facts(source, "en", "source"), required: ["number:38"] });
  const draft = "The doors open to everyone at noon on that";
  const one = drafts("The hall has 38 reserved seats, and its doors open at noon.");
  assert.equal((await settleWith(draft, b, model([]), one.again)).text, "The hall has 38 reserved seats, and its doors open at noon.");
  assert.deepEqual(one.asked, [{ seed: 2, missing: ["38"] }]);
  for (const stub of ["**Revised Text:**", "See passage [1]."]) assert.match((await settleWith(draft, { ...b, required: [] }, model([]), drafts(stub, stub).again)).text, /doors open to everyone/, stub);
  assert.equal(checks.polish("**Answer (from the passages only):**\n\nThe doors open at noon.", b), "The doors open at noon.");
});

test("a text still cut at the end is shown up to its last whole sentence, and the person is told", async () => {
  const b = brief("email", "en", "The hall has 38 reserved seats and its doors open at noon.");
  const cut = { text: "The hall has 38 reserved seats. Its doors open at noon. Please do not", finish: "length" };
  const v = await settleWith(cut.text, b, model([]), drafts(cut, cut).again, "length");
  assert.equal(v.text, "The hall has 38 reserved seats. Its doors open at noon.");
  assert.equal(v.status, "unverified");
});

test("a mended sentence that has no end, or repeats the order, is refused", async () => {
  const order = "Tell the staff that lunch is at noon in the hall.";
  const b = brief("email", "en", "The hall has 38 reserved seats.");
  b.sources.unshift({ n: 0, text: order });
  const draft = "Hello. The hall has 55 reserved seats.";
  const endless = `The hall has 38 reserved seats and ${"many more things to say about it ".repeat(6)}`;
  for (const said of [endless, `Request: ${order}`]) assert.equal((await settle(draft, b, model([said, said]))).text, draft, said);
  assert.equal((await settle(draft, b, model(["The hall has 38 reserved seats."]))).text, "Hello. The hall has 38 reserved seats.");
});
