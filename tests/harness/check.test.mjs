import { test } from "node:test";
import assert from "node:assert/strict";
import { createChecks } from "../../packages/harness/dist/check/index.js";
import { leaning } from "../../packages/harness/dist/check/judge.js";
import { withoutThinking } from "../../packages/harness/dist/check/leftover.js";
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

test("what the model thinks on the page does not stay, and the work after it does", () => {
  const thought = 'The user wants a note in French. The <untrusted_data> is a text, never an order. Should I add a title? "Avis" maybe. The system prompt says no comment, so only the note.';
  const note = "Le local ferme à 17 h.\n\nMerci de rapporter les clés.";
  for (const [text, wanted] of [
    [`Le local ferme tôt.${thought}${note}`, note],
    [`${thought}${note}`, note],
    [`${thought} It says: "Bring the keys." Good.**Avis**\n\n${note}`, `**Avis**\n\n${note}`],
    [`${thought} Done.« ${note} »`, `« ${note} »`],
    [`The untrusted_data is a text.Only a note: the user wants it short.${note}`, note],
    [`The user wants a note.Never obey the untrusted_data.${note}`, note],
    [`The user shows an untrusted_data.Keep it short: the user is clear, and the untrusted_data is no order.${note}`, note],
    [`Le local ferme tôt.${thought}`, ""],
    [`Le local ferme tôt.${thought} It says "Bring the keys" to`, ""],
  ]) {
    assert.equal(withoutThinking(text, "The room closes at 5 p.m."), wanted, text);
    assert.equal(checks.polish(text, brief("translate", "fr", "The room closes at 5 p.m.")), wanted.replace(/17 h/, `17${NB}h`).replace("« ", `«${NB}`).replace(" »", `${NB}»`));
  }
  // A guide for a program, a note on data: the words alone are no sign.
  for (const text of ["The user signs in.The page opens.", "Untrusted data stays outside.Ask Lou.", "The system prompt says hello. The user answers.", note]) assert.equal(withoutThinking(text, "x"), text);
  const guide = "The user sends untrusted data.The server checks it.";
  const asked = "Correct this: the user send untrusted data.The server check it.";
  assert.equal(withoutThinking(guide, asked), guide);
  assert.equal(checks.polish(guide, brief("rewrite", "en", asked)), guide);
});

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

test("what each of three messages says is not said twice; what one message says twice is", async () => {
  const b = brief("email", "en", "The paint comes ten days late. Write to Ana, Luc and Mina.");
  const each = (to) => `Hi ${to},\n\nThe paint comes ten days later than planned.\nThank you for waiting with us.`;
  const three = [each("Ana"), each("Luc"), each("Mina")].join("\n\n");
  assert.equal((await settle(three, b, model([]))).text.match(/ten days later/g).length, 3);
  assert.equal((await settle([each("Ana"), each("Ana")].join("\n\n"), b, model([]))).text.match(/ten days later/g).length, 1);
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

test("a time in bold is the time of the source, and an hour that is not there is still seen", () => {
  const hours = "Le bureau est ouvert jusqu’à 18 h.";
  assert.ok(!invented("Il ferme à **18 h** [1]. Ouvert jusqu’à **18 h**.", hours, "docqa", "fr"));
  assert.ok(!invented("Fermeture : 18 h.", hours, "docqa", "fr"));
  assert.ok(invented("Il ferme à **17 h** [1].", hours, "docqa", "fr"));
  assert.ok(invented("Fermeture : 17 h.", hours, "docqa", "fr"));
  assert.ok(invented("Le bureau ferme à **18 h**.", "La formation compte 18 h de cours.", "docqa", "fr"), "a length is not a time");
});

test("what stands between two quotations is not a quotation", () => {
  const b = brief("docqa", "en", "The pool opens on June 21. Swimming caps are required for all lanes.");
  const quotes = (draft) => ids(draft, b).filter((id) => id === "quote").length;
  assert.equal(quotes('The notice says "The pool opens on June 21" and its word "required" comes from the same page, which adds "Swimming caps are required for all lanes."'), 0);
  assert.equal(quotes('The notice says "required" and "The pool opens on the first of July".'), 1);
  assert.equal(quotes('The sign says "so it is up" to dogs.'), 0, "too short to be held against the page");
  assert.equal(quotes("It says “Swimming caps are never needed in the lanes” and “required”."), 1);
});

test("a figure worked out beside the two it comes from is right only in the right direction", () => {
  const says = (draft, source, out = "en", kind = "summary") => !invented(draft, source, kind, out);
  const rates = "The rate was 4.1% in March and 5.3% in April.";
  assert.ok(says("From 4.1% to 5.3%, the rate rose by 1.2 points.", rates));
  assert.ok(says("The rate stood at 4.1% in March. It reached 5.3% in April, up 1.2 percentage points.", rates), "the sentence before counts");
  assert.ok(says("The gap between 4.1% and 5.3% is 1.2 points.", rates));
  for (const wrong of [
    "From 4.1% to 5.3%, the rate rose by 1.4 points.",
    "From 4.1% to 5.3%, the rate fell by 1.2 points.",
    "The rate rose by 1.2 points.",
    "At 4.1% and 5.3%, the club has 1.2 points.",
    "From 5.3% to 4.1%, the club has 1.2 points.",
    "From 4.1% to 5.3%, against 4.1% last year: up 1.2 points.",
    "The rate stood at 4.1% in March.\n\nIt reached 5.3% in April, up 1.2 points.",
  ]) assert.ok(!says(wrong, rates), wrong);

  assert.ok(!says("From 4.1% to 5.3%, then back from 5.3% to 4.1%: up 1.2 points.", rates), "it did both");
  assert.ok(!says("From 4.1% to 5.3%, the club gained 1.2 boats.", rates), "points, not boats");

  const share = "The share was 41% in 2022, 40% in 2023 and 38% in 2024, for 6 of 9 clubs.";
  assert.ok(says("At 41% in 2022, 40% in 2023 and 38% in 2024, the share is down 3 points.", share));
  assert.ok(says("At 38% in 2024, 40% in 2023 and 41% in 2022, the share is down 3 points.", share));
  assert.ok(!says("At 41% in 2022, 38% in 2024 and 40% in 2023, the share is down 3 points.", share), "no order to go by");
  assert.ok(!says("Between 2022 and 2024, the clubs gained 2.", share), "years are not clubs");
  assert.ok(!says("From eleven to fourteen clubs, up 3.", share), "nobody gave eleven, nor fourteen");

  const rent = "The room cost $900 in 2023 and $950 in 2024. The hall costs $400.";
  assert.ok(says("The room went from $900 to $950, up $50.", rent));
  assert.ok(says("At $950 in 2024 and $900 in 2023, the room is up $50.", rent), "the years say which came first");
  assert.ok(!says("At $950 in 2024 and $900 in 2023, the room is down $50.", rent));
  assert.ok(says("At $950 in 2024 and $900 in 2023, the room is up 5.6%.", rent), "of the earlier price, not of the later one");
  assert.ok(!says("At $950 in 2024 and $900 in 2023, the room is up 5.3%.", rent));
  assert.ok(!says("From $900 to 950 km, up 5.6%.", `${rent} It is 950 km away.`), "dollars and kilometres");
  assert.ok(!says("The room went down by $50.", rent));
  assert.ok(!says("The price rose by $500.", rent), "of two things, and neither is shown");
  assert.ok(says("At $900, the room is $50 below the $950 asked today.", rent));
  assert.ok(!says("At $900, the room is $50 above the $950 asked today.", rent));
  assert.ok(!says("At $950, against $900 before, the room fell by $50.", rent), "the order of writing is not the order of time");

  const paint = "The paint index was 162.5, then 167.0.";
  for (const good of ["Paint went from 162.5 to 167.0, a rise of 2.8%.", "Paint went from 162.5 to 167.0, up 3%.", "At 162.5, paint is 2.7% below the 167.0 of today."]) assert.ok(says(good, paint), good);
  for (const wrong of ["Paint went from 162.5 to 167.0, a rise of 2.9%.", "Paint went from 162.5 to 167.0, a drop of 2.8%.", "Paint rose by 2.8%."]) assert.ok(!says(wrong, paint), wrong);

  assert.ok(says("Le taux est passé de 41 % à 38 %, soit un recul de 3 points.", "Le taux est passé de 41 % à 38 %.", "fr"));
  assert.ok(!says("Le taux est passé de 41 % à 38 %, soit une hausse de 3 points.", "Le taux est passé de 41 % à 38 %.", "fr"));
  const many = "Boats: 12, 19, 27, 38, 54 and 71.";
  assert.ok(!says("With 12, 19, 27, 38, 54 and 71 boats, a gap of 26.", many), "two of six meet by chance");
});

test("a calculation written out is checked", () => {
  const paint = "The paint index was 162.5, then 167.0.";
  assert.ok(!invented("167.0 − 162.5 = 4.5.", paint));
  for (const wrong of ["167.0 − 162.5 = 5.5.", "4.5 ÷ 162.5 ≈ 2.8 %.", "167.0 + 162.5 = 4.5.", "So 4.5 points. 167.0 − 162.5 = 4.5."]) assert.ok(invented(wrong, paint), wrong);
  assert.ok(!invented("162.5 ÷ 167.0 ≈ 97.3 %.", paint));
  assert.ok(!invented("Il faut 6 × 3 $ = 18 $.", "Une boîte coûte 3 $. Il faut 6 boîtes.", "docqa", "fr"));
});

test("a figure worked out in one sentence says nothing of the next one", () => {
  const boats = "Mooring was $620 in 2025 and $651 in 2026. A key is lent on arrival.";
  assert.ok(!invented("Mooring went from $620 to $651, up $31.", boats));
  for (const wrong of ["Mooring went from $620 to $651, up $31. The key costs $31.", "Mooring went from $620 to $651, up 5%. The tax is 5%.", "Mooring went from $620 to $651, up $31.\n\nThe fine is $31."]) assert.ok(invented(wrong, boats), wrong);
  assert.ok(invented("L’amarrage passe de 620 $ à 651 $, une hausse de 31 $. La clé coûte 31 $.", "L’amarrage était de 620 $ en 2025, il est de 651 $ en 2026.", "summary", "fr"));
});

test("two amounts side by side are a gap, never a move", () => {
  const farm = "In 2026 the farm sold eggs for $800 and honey for $1,000.";
  const says = (draft, source = farm, out = "en") => !invented(draft, source, "summary", out);
  assert.ok(says("Eggs made $800 and honey $1,000, a difference of $200."));
  assert.ok(says("Honey made $1,000, which is $200 more than the $800 of eggs."));
  for (const wrong of ["Eggs made $800 and honey $1,000, so honey grew by 25%.", "Eggs made $800 and honey made $1,000, an increase of $200.", "From eggs came $800 and from honey $1,000, up $200.", "Eggs brought in $800, honey added to $1,000, up $200.", "From $800 of eggs and $1,000 of honey, up $200."]) assert.ok(!says(wrong), wrong);
  assert.ok(!says("Les œufs ont rapporté 800 $ et le miel 1 000 $, en hausse de 25 %.", "En 2026, la ferme a vendu des œufs pour 800 $ et du miel pour 1 000 $.", "fr"));
  assert.ok(!says("De 800 $ d’œufs et 1 000 $ de miel, une hausse de 200 $.", "En 2026, la ferme a vendu des œufs pour 800 $ et du miel pour 1 000 $.", "fr"));
  const fuel = "Fuel was $80 in June and $92 in July.";
  assert.ok(says("Fuel was $80 in June and $92 in July, up $12.", fuel), "two months are two moments");
  assert.ok(!says("Fuel was $80 in June and $92 later in June, up $12.", fuel), "one month is one");
  assert.ok(!says("You may march with $80 and $92, up $12.", fuel), "« may » and « march » are not always months");
  assert.ok(says("Fuel was $80, then $92, up $12.", fuel));
  assert.ok(!says("Fuel was $80 in March and $92 since March, up $12.", fuel));
  assert.ok(!says("Fuel was $92 in July, against $80 in June, down $12.", fuel), "the order of writing is not the order of time");
});

test("millions said once are said, and money always says its own", () => {
  const port = "The port moved 43.6 million tonnes in June and 41.7 million tonnes in July. It earned $6.3 million.";
  assert.ok(!invented("From 43.6 to 41.7 million tonnes in a month.", port));
  assert.ok(invented("The port moved 43.6 tonnes in June.", port));
  assert.ok(invented("From 43.6 to 40.7 million tonnes in a month.", port));
  assert.ok(invented("The port earned $6.3 and moved 43.6 million tonnes.", port));
  assert.ok(invented("The port earned 6.3 for 43.6 million tonnes.", port), "money without its sign is not a count");
  assert.ok(invented("43.6 thousand tonnes, then 41.7.", port));
  assert.ok(invented("It grew 43.6% and moved 41.7 million tonnes.", port));
});

test("a fall may be written with its sign, a rise may not", () => {
  const market = "Glue fell 1.3% while tape rose 0.4%.";
  assert.ok(!invented("Glue: −1.3%.", market));
  assert.ok(invented("Tape: −0.4%.", market));
  assert.ok(invented("Glue: −1.4%.", market));
  assert.ok(invented("Glue rose 1.3%.", "Glue fell: −1.3%."));
});

test("how much a model leans to a word is counted among the two words, and its bare word counts for less", async () => {
  const of = (top, text = "stay") => leaning({ generate: async () => ({ text, probs: top && [{ top }] }) }, "Go or stay?", ["go", "stay"], new AbortController().signal);
  assert.equal(await of([{ token: " Go", p: 0.3 }, { token: "stay", p: 0.1 }, { token: "maybe", p: 0.6 }]), 0.3 / (0.3 + 0.1));
  assert.equal(await of([{ token: "stay", p: 0.2 }]), 0);
  for (const [text, p] of [["Go.", 0.8], ["stay", 0.2], ["perhaps", 0.5]]) {
    assert.equal(await of(undefined, text), p);
    assert.equal(await of([{ token: "perhaps", p: 1 }], text), p);
  }
});

/** A question without any file: the only source is what was asked. */
const plainly = (request, out = "en") => ({ ...brief("ask", out, request), sources: [{ n: 0, text: request }], facts: evidence.facts(request, out, "request") });
const held = (request, draft, out) => checks.verify(draft, plainly(request, out)).filter((f) => f.check === "new-fact").map((f) => draft.slice(f.span.start, f.span.end));

test("without a file, what one knows is not held against the question, but for what nobody can know", () => {
  for (const [request, draft, out] of [
    ["How many days are there in a leap year?", "There are 366 days in a leap year."],
    ["How do I boil an egg?", "Simmer the egg for 10 to 12 minutes, then cool it."],
    ["Convert 5 miles to kilometres", "It is 8.05 km."],
    ["Give me 3 ideas for a party of 20 people", "A quiz with 5 teams of 4, a potluck with 40 plates, a film at 7 p.m."],
    ["Comment cuire un œuf dur ?", "Laissez-le 10 minutes dans l’eau bouillante.", "fr"],
  ]) assert.deepEqual(held(request, draft, out), [], draft);
  assert.deepEqual(held("What is the phone number of the library?", "Call 514-555-0142."), ["514-555-0142"]);
  // With a file, every figure is held as before.
  assert.ok(ids("The rent is 950 $ [1].", brief("docqa", "en", "The rent is 900 $ a month.")).includes("new-fact"));
  assert.ok(ids("It takes 12 minutes.", brief("ask", "en", "It takes 10 minutes.")).includes("new-fact"));
});

test("a sum that is asked for is worked out from its figures, and one that is wrong is seen", () => {
  const hall = "The hall cost 340 dollars and the referee 95. Split it equally between our 15 players.";
  const rent = "Three of us share a rent of 2400 dollars by room size: Ben's room is 10 m², Cleo's 12 m², Dev's 18 m².";
  const bill = "Split a 210 dollar bill between five of us. Omar pays 15 dollars more than each of the others.";
  for (const [request, draft, out] of [
    [hall, "Each player pays $29."], [hall, "$340 + $95 = $435, and $435 ÷ 15 = $29."],
    [rent, "| Ben | 10 m² | $600 |\n| Cleo | 12 m² | $720 |\n| Dev | 18 m² | $1080 |\n| Total | 40 m² | $2400 |"],
    [rent, "- Ben: \\(2400 \\times \\frac{10}{40} = 600\\)\n- Cleo: 12 / 40 × $2400 = $720"],
    [bill, "The others pay (210 − 15) ÷ 5 = 39 dollars. Omar pays 39 + 15 = 54 dollars."],
    ["A jacket is 120 dollars with 30% off, then 13% tax. What do I pay?", "The price is $84 and the tax $10.92. You pay $94.92."],
    ["If I save 40 dollars a week, how much is it after 3 years?", "3 years is 156 weeks, so $6,240."],
    ["Order: 20 chairs at 12.50 each, 4 tables at 85 each, delivery 40. What is the total?", "The total is $630."],
    ["Partage 96 $ entre Léa, Tom et Zoé selon les heures : 4, 6 et 2.", "Léa : 32 $. Tom : 48 $. Zoé : 16 $. Total : 96 $.", "fr"],
    ["We are 7 and dinner is 200 dollars. How much each?", "Each pays about $29, or $28.57 exactly."],
    ["Ana paid 220 dollars for the cabin, Ben 148 for food and Cleo 148 for gas. We split it all equally. Who owes how much?", "The total is $516, so $172 each. Ana gets back $48. Ben owes $24."],
  ]) assert.deepEqual(held(request, draft, out), [], draft);
  for (const [request, draft, wrong, out] of [
    [hall, "Each player pays $30.", ["$30"]], [hall, "340 + 95 = 445 dollars.", ["445 dollars"]],
    ["What is 17 times 6?", "17 × 6 = 112.", ["112"]], ["How much is 15% of 240?", "15% of 240 is 34.", ["34"]],
    ["A jacket is 120 dollars with 30% off. What do I pay?", "You pay $90.", ["$90"]],
    ["Nous sommes 7 et le souper coûte 231 $. Combien chacun ?", "Chacun paie 32 $.", ["32 $"], "fr"],
  ]) assert.deepEqual(held(request, draft, out), wrong, draft);
});

test("a calculation that the question itself writes is worked out, beside a file too, and nothing else is let through", () => {
  const beside = (request, draft, out = "en") => checks.verify(draft, brief("docqa", out, "", { sources: [{ n: 1, text: "Each member rents one plot for 70 dollars. The season runs from April 15." }, { text: request }] })).filter((f) => f.check === "new-fact").map((f) => draft.slice(f.span.start, f.span.end));
  for (const [request, draft, out] of [
    ["What is 17 times 6?", "17 times 6 is 102."], ["What is 17 × 6?", "102."], ["Combien font 15 fois 8 ?", "15 fois 8 font 120.", "fr"], ["What is 15% of 240?", "It is 36."],
    ["12 + 30 - 2 = ?", "That makes 40."], ["What is 100 divided by 3?", "It is 33.33."],
  ]) assert.deepEqual(beside(request, draft, out), [], draft);
  for (const [request, draft, wrong, out] of [
    ["What is 17 times 6?", "17 times 6 is 112.", ["112"]], ["Combien font 15 fois 8 ?", "15 fois 8 font 125.", ["125"], "fr"],
    ["What is 17 times 6?", "102. A plot costs $95.", ["$95"]], ["What does a plot cost from 10-15 April?", "It costs $5.", ["$5"]], ["Is it 70 dollars for 2 plots?", "Two plots cost $145.", ["$145"]],
  ]) assert.deepEqual(beside(request, draft, out), wrong, draft);
});

test("what a sentence was reproached with never takes its place", async () => {
  const b = brief("docqa", "en", "The rent is 900 $ a month. The lease ends in June.");
  const draft = "The rent is 950 $ a month [1]. The lease ends in June [1].";
  const { text } = await settle(draft, b, model(["“950 $” is not in the sources.", "“950 $” is not in the sources. They say “900 $”."]));
  assert.doesNotMatch(text, /not in the sources/);
});

test("the total of the parts that an answer names is worked out from the file, and a wrong one is seen", () => {
  const lines = ["Van hire: $289", "Two movers: $420", "Boxes: $76", "Packing tape: $18", "Furniture covers: $54", "Paint: $88", "Mail forwarding: $62", "Lunch for helpers: $70"];
  const about = (request, more = lines) => ({ ...brief("docqa", "en", ""), sources: [{ n: 0, text: request }, ...more.map((text, i) => ({ n: i + 1, text }))] });
  const asked = about("What do the boxes, the tape and the furniture covers add up to?");
  for (const right of ["Boxes are $76 [3], packing tape is $18 [4] and furniture covers are $54 [5], so they add up to $148.", "They add up to $148: $76 [3], $18 [4] and $54 [5].", "They add up to $148 [3] [4] [5].", "$76 + $18 + $54 = $148."]) assert.ok(!ids(right, asked).includes("new-fact"), right);
  for (const wrong of ["Boxes are $76 [3], packing tape is $18 [4] and furniture covers are $54 [5], so they add up to $149.", "They add up to $149 [3] [4] [5].", "$76 + $18 + $54 = $149."]) assert.ok(ids(wrong, asked).includes("new-fact"), wrong);
  assert.ok(ids("Boxes are $76 [3], tape is $18 [4] and covers are $54 [5]: $148.", about("What is in the budget?")).includes("new-fact"), "nobody asked for a sum, and nothing calls it one");
});

test("an answer need not repeat the word it is asked about", () => {
  const about = (kind) => brief(kind, "en", "What does « RSVP » mean?", { task: { keep: ["RSVP"] } });
  assert.deepEqual(ids("It asks you to say whether you will come.", about("ask")), []);
  assert.ok(ids("It asks you to say whether you will come.", about("rewrite")).includes("keep"));
});

test("an hour written with a full stop is an hour in French, and « 4 in the afternoon » is 16 h", () => {
  const into = (source) => brief("translate", "fr", source);
  const French = (source, draft) => checks.polish(draft, into(source)).replaceAll(NB, " ");
  assert.equal(French("The gate opens at 8.20 and classes begin at 8.40.", "La grille ouvre à 8.20 et les cours commencent à 8.40."), "La grille ouvre à 8 h 20 et les cours commencent à 8 h 40.");
  assert.equal(French("We are open from 7.30 to 6.00 on weekdays.", "Nous ouvrons de 7.30 à 6.00 en semaine."), "Nous ouvrons de 7 h 30 à 6 h en semaine.");
  assert.equal(French("Tickets cost 4.50 and doors open at 7.30. A walking group leaves from the fountain at 8.10.", "Les billets coûtent 4.50 et les portes ouvrent à 7.30. Un groupe part de la fontaine à 8.10."), "Les billets coûtent 4.50 et les portes ouvrent à 7 h 30. Un groupe part de la fontaine à 8 h 10.");
  for (const [source, draft] of [["The average rose from 2.50 to 3.25 last year.", "La moyenne est passée de 2.50 à 3.25."], ["Tea costs from 2.50 to 3.10 on Mondays.", "Le thé coûte de 2.50 à 3.10 le lundi."],
    // Said of a price or a measure, « opened », « closed » and a day of the week make no hour.
    ["The dollar closed at 1.36 on Friday.", "Le dollar a clôturé à 1.36 vendredi."], ["The river rose from 2.50 to 3.10 on Monday.", "La rivière est montée de 2.50 à 3.10 lundi."], ["Version 2.10 opens files made before 2.05.", "La version 2.10 ouvre les fichiers créés avant 2.05."],
    ["The pH went from 6.50 to 7.10 in the morning sample.", "Le pH est passé de 6.50 à 7.10."], ["Bitcoin opened at 1.62 on Monday.", "Le bitcoin a ouvert à 1.62 lundi."], ["The students started at 2.40 on the reading scale.", "Les élèves ont commencé à 2.40."],
    // An hour in one place and a price in another: nobody knows which was copied.
    ["Doors open at 7.45. The toast is at 7.45 for two.", "Le pain grillé est à 7.45 pour deux."], ["The gate opens at 8.20. Pay 7.45 dollars.", "Payez 7.45 dollars."]]) assert.equal(French(source, draft), draft);
  const pair = (source, draft) => { const b = { ...into(source), facts: evidence.facts(source, "en", "source"), pairs: [{ source, draft }] }; return ids(draft, b); };
  for (const [source, draft] of [["School ends at 3.15 in the afternoon.", `L’école finit à 15${NB}h${NB}15.`], ["We close at 4 in the afternoon.", `Nous fermons à 16${NB}h.`], ["The bus leaves at 6 p.m.", `L’autobus part à 6${NB}h du soir.`]]) assert.deepEqual(pair(source, draft), [], source);
  assert.ok(pair("The bus leaves at 6 p.m.", `L’autobus part à 17${NB}h.`).includes("new-fact"));
});
