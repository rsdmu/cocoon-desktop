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
  assert.ok(ids("The rink also sold 1.8 thousand day tickets.", brief("summary", "en", source)).includes("new-fact"), "nobody calls it a difference");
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

test("a figure of the question may be taken from one of the sources, of the same thing only", () => {
  const boats = "The marina had 212 boats in May and 187 boats in June.";
  const ask = "We promised to stay over 200 boats. By how much did we fall short?";
  assert.ok(!invented("June was short by 13 boats [1].", boats, "docqa", "en", ask));
  assert.ok(invented("June was short by 14 boats [1].", boats, "docqa", "en", ask));
  assert.ok(invented("June was short by 184 boats [1].", boats, "docqa", "en", "In 3 sentences, by how much did we fall short?"), "three sentences are not three boats");
});

test("a difference that is called one may stand in a summary, a wrong or an unnamed one may not", () => {
  const index = "The bread index was 151.2 in 2023 and 154.9 in 2025.";
  assert.ok(!invented("Bread rose by 3.7.", index, "summary", "en", "Sum up in one line, with the difference."));
  assert.ok(!invented("Bread rose by 3.7.", index, "summary", "en", "Sum up in one line."));
  assert.ok(invented("Bread rose by 3.9.", index, "summary", "en", "Sum up in one line."));
  assert.ok(invented("Bread was at 3.7.", index, "summary", "en", "Sum up in one line."));
  assert.ok(!invented("En soustrayant les deux valeurs, on obtient 3,7 [1].", "L’indice du pain était de 151,2 en 2023 et de 154,9 en 2025.", "docqa", "fr", "Est-ce que je peux soustraire les deux?"));
});

test("a change in percent is worked out as it is rounded", () => {
  const wool = "Wool cost 184.3 cents in 2023 and 189.3 cents in 2024.";
  for (const good of ["Wool rose by 2.7%.", "Wool rose by 3%.", "The variation is 2.71%."]) assert.ok(!invented(good, wool, "docqa"), good);
  for (const bad of ["Wool rose by 5%.", "Wool rose by 2.8%.", "Wool is 2.7% cotton."]) assert.ok(invented(bad, wool, "docqa"), bad);
  const many = `${wool} Tin cost 12 cents, then 13 cents. Zinc cost 31 cents, then 37 cents. Lead cost 41 cents, then 48 cents.`;
  assert.ok(!invented("Wool rose by 2.7%.", many, "docqa"), "both figures stand in one sentence");
  assert.ok(invented("Lead rose by 242%.", many, "docqa"), "from 12 to 41, two things of two sentences");
});

test("points between two rates, a fall written with its sign, millions said once", () => {
  const rates = "The rate was 4.1% in March and 5.3% in April.";
  assert.ok(!invented("The rate rose by 1.2 points.", rates, "docqa"));
  assert.ok(invented("The rate rose by 1.4 points.", rates, "docqa"));
  assert.ok(invented("The rate rose for 1.2 thousand people.", rates, "docqa"));
  assert.ok(!invented("Wheat: −0.8%.", "Wheat fell 0.8% and corn rose 0.6%.", "summary"));
  assert.ok(invented("Corn: −0.6%.", "Wheat fell 0.8%. Corn rose 0.6%.", "summary"));
  assert.ok(!invented("Best month: June (30.8).", "Ports moved 30.8 million tonnes in June.", "summary"));
  assert.ok(invented("Best month: June (30.9).", "Ports moved 30.8 million tonnes in June.", "summary"));
});

test("a month and a year said apart make one date, another year does not", () => {
  assert.ok(!invented("It opened in May 2024.", "The figures are for 2024. The rink opened in May.", "summary"));
  assert.ok(invented("It opened in May 2024.", "The figures are for 2024. The rink opened in May 2023.", "summary"));
  assert.ok(invented("It opened in May 2024.", "The figures are for 2024. The rink opened on May 3, 2023.", "summary"));
  assert.ok(invented("It opened in May 2024.", "The figures are for 2024. You may skate at the rink.", "summary"));
  assert.ok(invented("Elle a ouvert en mai 2024.", "La patinoire a ouvert en mai.", "summary", "fr"));
  assert.ok(!invented("Elle a ouvert en mai 2024.", "Bilan de 2024. La patinoire a ouvert en mai.", "summary", "fr"));
});

test("a time in bold is the time of the source, and an hour that is not there is still seen", () => {
  const hours = "Le bureau est ouvert jusqu’à 18 h.";
  assert.ok(!invented("Il ferme à **18 h** [1]. Ouvert jusqu’à **18 h**.", hours, "docqa", "fr"));
  assert.ok(!invented("Fermeture : 18 h.", hours, "docqa", "fr"));
  assert.ok(invented("Il ferme à **17 h** [1].", hours, "docqa", "fr"));
  assert.ok(invented("Fermeture : 17 h.", hours, "docqa", "fr"));
});

test("what stands between two quotations is not a quotation", () => {
  const b = brief("docqa", "en", "The pool opens on June 21. Swimming caps are required for all lanes.");
  const quotes = (draft) => ids(draft, b).filter((id) => id === "quote").length;
  assert.equal(quotes('The notice says "The pool opens on June 21" and its word "required" comes from the same page, which adds "Swimming caps are required for all lanes."'), 0);
  assert.equal(quotes('The notice says "required" and "The pool opens on the first of July".'), 1);
  assert.equal(quotes("It says “Swimming caps are never needed in the lanes” and “required”."), 1);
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
