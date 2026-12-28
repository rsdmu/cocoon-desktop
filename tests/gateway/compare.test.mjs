import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { takesLess } from "./_clock.mjs";
import { device, p, saying, setup } from "./_box.mjs";
import { load } from "./_dist.mjs";

const { asksToCompare, turned } = await load("gateway/engine/compare/ask.js");
const { olderOf } = await load("gateway/engine/compare/older.js");
const { read } = await load("gateway/engine/compare/pieces.js");
const { align } = await load("gateway/engine/compare/align.js");

const text = (...lines) => ({ kind: "text", blocks: lines.map((line, i) => (Array.isArray(line) ? { id: `b${i}`, type: "table", headers: line[0], rows: line.slice(1), author: "source" } : p(`b${i}`, line))) });
const pdf = (...pages) => ({ kind: "source", mime: "application/pdf", pages: pages.map((lines, i) => ({ number: i + 1, ocr: false, text: lines.join("\n") })) });
const between = (a, b) => {
  const [older, newer] = read([a, b]);
  return align(older.pieces, newer.pieces);
};
const said = (pieces) => pieces.map((one) => one.text).join(" / ");
const found = (a, b) => between(a, b).found.map(({ kind, from, to }) => [kind, said(from), said(to)]);

const LEASE = [
  "Lease of the workshop", "1. Rent", "The rent is $820 a month. It is paid on the first day of the month.", "2. Heating",
  "The owner pays the heating. The tenant pays the electricity.", "3. Keys", "The tenant receives two keys and gives them back on the last day.",
];

describe("what differs between two versions", () => {
  it("finds a word, an amount, a sentence more and a sentence less, and nothing else", () => {
    const newer = LEASE.with(2, "The rent is $845 a month. It is paid on the first day of the month. A late payment costs $25.").with(4, "The owner pays the heating.");
    assert.deepEqual(found(text(...LEASE), text(...newer)), [
      ["changed", "The rent is $820 a month.", "The rent is $845 a month."],
      ["added", "", "A late payment costs $25."],
      ["removed", "The tenant pays the electricity.", ""],
    ]);
    assert.deepEqual(found(text(...LEASE), text(...LEASE)), []);
  });

  it("a paragraph at another place has moved, with its title, and its number says nothing", () => {
    const newer = [LEASE[0], "1. Heating", LEASE[4], "2. Rent", LEASE[2], ...LEASE.slice(5)];
    const { found: rows, renumbered } = between(text(...LEASE), text(...newer));
    assert.equal(rows.length, 1);
    assert.equal(rows[0].kind, "moved");
    assert.deepEqual(rows[0].from.map((one) => one.key), rows[0].to.map((one) => one.key));
    assert.equal(renumbered, 2);
  });

  it("what moved and changed is one change, not one gone and one come", () => {
    const keys = "The tenant receives three keys and gives them back on the last day.";
    const newer = [LEASE[0], keys, ...LEASE.slice(1, 5)];
    const rows = found(text(...LEASE.filter((line) => line !== "3. Keys")), text(...newer));
    assert.deepEqual(rows, [["changed", LEASE[6], keys]]);
  });

  it("a sentence gone and another one come elsewhere are two differences, though they share some words", () => {
    const [gone, come] = ["The tenant may keep one small dog in the workshop.", "The owner may visit the workshop once in each season."];
    assert.deepEqual(found(text(gone, ...LEASE), text(...LEASE, come)).map(([kind]) => kind), ["removed", "added"]);
  });

  it("the differences come in the order of the newer version", () => {
    const [first, last, more] = [LEASE[2], LEASE[6], "The windows are washed in April."];
    assert.deepEqual(found(text(first, ...LEASE.slice(3, 6), last), text(first, last, more, ...LEASE.slice(3, 6))).map(([kind, , to]) => [kind, to]), [["moved", last], ["added", more]]);
  });

  it("numbers, bullets, quotes, spaces, capitals and stops are not words, and the last two are told apart", () => {
    const same = [["1. Rent", "Article 4 – Rent"], ["3.1 Rent", "3.2 Rent"], ["(b) the garden", "c) the garden"], ["• the garden", "- the garden"], ["“Yes” it’s", "\"Yes\" it's"], ["1\u00a0200 $", "1\u202f200 $"], ["« oui »", "«\u00a0oui\u00a0»"], ["7\tRent", "8\tRent"]];
    for (const [a, b] of same) assert.deepEqual([found(text(a), text(b)), between(text(a), text(b)).retouched], [[], 0], `${a} | ${b}`);
    const { found: rows, retouched } = between(text("The Owner pays, always."), text("The owner pays always."));
    assert.deepEqual([rows, retouched], [[], 1]);
  });

  it("an amount, a sign or a reference is a word, wherever it stands", () => {
    const pairs = [["3.5 hours of work", "4.5 hours of work"], ["12 chairs", "15 chairs"], ["Section 3 applies to guests.", "Section 4 applies to guests."], ["It costs 40 $.", "It costs 40 €."], ["A change of 5 %.", "A change of -5 %."], ["500.", "600."], ["☐ I agree", "☑ I agree"], ["□ Yes", "▣ Yes"], ["a load < 40 kg", "a load > 40 kg"], ["at least ≥ 3 people", "at least ≠ 3 people"], ["It costs ₴90", "It costs ₺90"], ["an area of 5³", "an area of 53"], ["See clause 4.", "See clause 5."], ["1,200 people", "1,300 people"]];
    for (const [a, b] of pairs) assert.deepEqual(found(text("The first line stays.", a), text("The first line stays.", b)), [["changed", a, b]], `${a} | ${b}`);
  });

  it("the rows of a table are compared one by one", () => {
    const [head, desk, lamp] = [["Thing", "Price"], ["Desk", "210 $"], ["Lamp", "35 $"]];
    assert.deepEqual(found(text("Prices", [head, desk, lamp]), text("Prices", [head, ["Desk", "225 $"], lamp, ["Chair", "60 $"]])), [["changed", "Desk | 210 $", "Desk | 225 $"], ["added", "", "Chair | 60 $"]]);
  });

  it("an amount that goes to another column of a table is a change", () => {
    const bill = (...row) => text("Bills", [["Name", "Owed", "Received"], row, ["Total", "", "75"]]);
    assert.deepEqual(found(bill("Omar", "75", ""), bill("Omar", "", "75")), [["changed", "Omar | 75 |", "Omar | | 75"]]);
    assert.deepEqual(found(bill("Omar", "75", ""), bill("Omar", "75", "")), []);
    assert.deepEqual(found(text("Bills", [["Name", "Owed"], ["Omar", "75"]]), text("Bills", [["Name", "Owed", ""], ["Omar", "75", ""]])), []);
  });

  it("short lines that share no word go together by their place", () => {
    assert.deepEqual(found(text("We meet on this day:", "4 May", "Lyon", "Bring a coat."), text("We meet on this day:", "5 June", "Paris", "Bring a coat.")), [["changed", "4 May", "5 June"], ["changed", "Lyon", "Paris"]]);
  });

  it("two sentences that only share small words are two sentences", () => {
    const rows = found(text("Before.", "The tenant may not lend the workshop to a friend of the family.", "After."), text("Before.", "The owner has the roof of the building seen to in the spring.", "After."));
    assert.deepEqual(rows.map(([kind]) => kind), ["removed", "added"]);
  });

  it("a sentence cut in two is still the same words", () => {
    assert.deepEqual(found(text("He pays in May; she pays in June, and they both sign."), text("He pays in May. She pays in June, and they both sign.")), []);
  });
});

describe("a PDF is read as it was written", () => {
  const LONG = ["The workshop is rented for one year from the first of May and the lease goes on for", "another year unless one of the two says in writing that it ends at least sixty days", "before the last day. The rent for each month is"];
  const whole = `${LONG.join(" ")} 820. It is paid on the first day.`;

  it("lines, pages, headers and page numbers are not differences", () => {
    const wide = pdf(["Lease 2025", ...LONG, "Page 1 of 3"], ["Lease 2025", "820. It is paid on the first day.", "Page 2 of 3"], ["Lease 2025", "The tenant receives two keys.", "Page 3 of 3"]);
    const { found: rows, retouched } = between(text(whole, "The tenant receives two keys."), wide);
    assert.deepEqual([rows, retouched], [[], 0]);
    assert.deepEqual(read([wide, text("Hello.")]).map((one) => one.margins), [true, false]);
  });

  it("the header of a PDF is compared once with the one of the other, without the number of the page", () => {
    const rules = ["Keep the door closed at night.", "Water the plants on Mondays.", "Put the tools back in their place.", "Call Ines when a lamp is broken."];
    const wide = (name, of, lines) => pdf(...lines.map((line, i) => [`${name} | page ${i + 1} of ${of}`, line, `Rules of the workshop - ${i + 1}`]));
    assert.deepEqual(found(wide("Version of March", 4, rules), wide("Version of June", 3, rules.slice(0, 3))), [["changed", "Version of March", "Version of June"], ["removed", rules[3], ""]]);
  });

  it("a total at the foot of each page is no page number", () => {
    const bills = (...totals) => pdf(...totals.map((total, i) => [`The ${["roof", "stairs", "gate"][i]} was repaired in the week of the first of May.`, `Total: $${total}`]));
    assert.deepEqual(found(bills(310, 475), bills(310, 495)), [["changed", "Total: $475", "Total: $495"]]);
    assert.deepEqual(found(bills(310, 475, 60), bills(310, 475, 80)), [["changed", "Total: $60", "Total: $80"]]);
    assert.deepEqual(found(bills(310, 310, 310), bills(320, 320, 320)), [["changed", "Total: $310", "Total: $320"]]);
  });

  it("a word cut at the end of a line is the same word, and one written with a hyphen keeps it", () => {
    const cut = pdf(["The members may use the work-", "shop on the week-end and the well-", "known garden for an after-", "noon."]);
    const whole = (more = "") => text(`The members may use the workshop on the week-end and the well-known garden for an ${more}afternoon.`);
    assert.deepEqual([found(cut, whole()), found(whole(), cut)], [[], []]);
    assert.deepEqual(found(cut, whole("early ")).map(([kind]) => kind), ["changed"]);
    assert.deepEqual(found(cut, pdf(["The members may use the workshop on the", "week-end and the well-known garden for", "an afternoon."])), []);
  });

  it("the footer of a letter of one page is a footer", () => {
    const letter = (foot) => pdf(["Dear Omar,", "The roof is repaired on the first of May.", foot]);
    assert.deepEqual(found(text("Dear Omar,", "The roof is repaired on the first of May."), letter("Letter to Omar - 1/1")), []);
    assert.deepEqual(found(letter("Page 1 of 1"), letter("Letter of May, page 1 / 1")), [["added", "", "Letter of May"]]);
    assert.equal(found(text("Dear Omar,", "The roof is repaired on the first of May."), letter("Total: 1200")).length, 1);
  });

  it("no amount is lost at the start of a line or of a page", () => {
    const at = (amount) => pdf([...LONG, `${amount}. It is paid on the first day.`]);
    assert.deepEqual(found(at("820"), at("845")).map(([kind, a, b]) => [kind, a.slice(-4), b.slice(-4)]), [["changed", "820.", "845."]]);
    const over = (amount) => pdf(LONG, [`${amount}. It is paid on the first day.`]);
    assert.deepEqual(found(over("820"), over("845")).map(([kind, a, b]) => [kind, a.slice(-4), b.slice(-4)]), [["changed", "820.", "845."]]);
  });

  it("the words of a sentence over two pages are at the page that holds the most of them", () => {
    const [{ pieces }] = read([pdf(LONG, ["820. It is paid on the first day."])]);
    const [, rent, paid] = pieces;
    assert.deepEqual([rent.place, rent.excerpt, paid.place], ["page 1", "The rent for each month is", "page 2"]);
  });

  it("a row of a table can be several lines in the other file", () => {
    assert.deepEqual(found(text("Prices of the shop", "Desk", "in oak", "one", "210 $", "Goodbye"), pdf(["Prices of the shop", "Desk | in oak | one | 210 $", "Goodbye"])), []);
  });
});

describe("the older of the two", () => {
  const names = (a, b, open = false) => [{ name: a, open }, { name: b, open: false }];
  const older = (request, ...rest) => { const { older: at, why } = olderOf(request, names(...rest)); return [at, why]; };

  it("is told by the person, whatever the names say", () => {
    for (const request of ["What changed? The second one is the original.", "B.docx is the old version, what changed?", "What's different? The new one is a.docx", "Qu'est-ce qui a changé ? L'ancienne version est b.docx", "Qu’est-ce qui a changé ? a.docx est la nouvelle version", "What changed from b to a?"]) {
      assert.deepEqual(older(request, "a.docx", "b.docx"), [1, "said"], request);
    }
  });
  it("else by the names", () => {
    const pairs = [["offer v2.docx", "offer v1.docx"], ["Lease 2026.pdf", "Lease 2025.pdf"], ["2026-03-02 minutes.docx", "2026-02-27 minutes.docx"], ["Bail 31-01-2026.pdf", "Bail 15-01-2026.pdf"], ["contract (1).docx", "contract.docx"], ["lease 10.docx", "lease 9.docx"], ["contrat révisé.docx", "contrat.docx"], ["letter final.docx", "letter original.docx"]];
    for (const [a, b] of pairs) {
      assert.deepEqual(older("What changed?", a, b), [1, "name"], a);
      assert.deepEqual(older("What changed?", b, a), [0, "name"], b);
    }
  });
  it("else the open one, else the first", () => {
    assert.deepEqual(older("What changed?", "Lease", "from the owner.docx", true), [0, "open"]);
    assert.deepEqual(older("What changed?", "red.docx", "blue.docx"), [0, "added"]);
    assert.deepEqual(older("What changed?", "lease.docx", "lease.docx"), [0, "added"]);
    assert.deepEqual(older("What changed?", "Plan 2025 A.docx", "Plan 2025 B.docx"), [0, "added"]);
    assert.deepEqual(older("What changed?", "Room 12.docx", "Offer 3.docx"), [0, "added"]);
    assert.deepEqual(older("What changed?", "New Haven rules.docx", "Granby rules.docx"), [0, "added"]);
  });
});

describe("a request to compare", () => {
  it("is known in both languages", () => {
    const asks = ["What changed?", "Can you tell me what’s different in the new one?", "I'd like to know what they changed", "Show me the differences", "Please compare the two contracts.", "Which clauses changed?", "Are these two files the same?", "What was removed?", "List all the changes",
      "Qu’est-ce qui a changé ?", "Quelles sont les principales différences ?", "Peux-tu comparer ces deux versions ?", "Dis-moi ce qui a été modifié", "Qu'est-ce que le propriétaire a changé ?", "Y a-t-il des différences ?", "Est-ce que les deux textes sont identiques ?", "Fais la liste des changements"];
    for (const request of asks) assert.equal(asksToCompare(request), true, request);
  });
  it("is not a request about something else", () => {
    const others = ["What changes should I make?", "Write to Nora about what changed", "Put the differences in a table", "Compare these two and write a letter to Nora", "Show me the differences in a table", "What does it say about changes to the schedule?", "Which one is cheaper?", "Change the date", "Accept the changes", "The changes are good, thanks", "Is it the same price?", "Tell me what to change",
      "Que dois-je changer ?", "Écris un courriel sur ce qui a changé", "Mets les différences dans un tableau", "Compare ces deux baux et écris une lettre à Nora", "Les changements sont bons", "Annule les changements", "Qu'est-ce que ça change pour moi ?", "Qui a signé ?"];
    for (const request of others) assert.equal(asksToCompare(request), false, request);
  });
  it("is about the two files, by any name, and about nothing else", () => {
    const names = ["Bylaws 2024.docx", "Bylaws 2025.docx"];
    for (const request of ["What changed between the old version and the new one?", "Differences from Bylaws 2024 to Bylaws 2025?", "What was added in 2025?", "Compare these two recipes, please", "What changed? The second one is the original.", "What was added and what was removed?", "Here are two versions of our lease. What changed?", "whats new in the second file", "Has anything been removed?",
      "Quelles sont les différences entre l’ancien bail et le nouveau ?", "Ce sont deux versions du contrat, qu’est-ce qui a changé ?", "Qu’est-ce qui a changé dans la nouvelle version, svp ?", "Compare Bylaws 2024 avec Bylaws 2025"]) assert.equal(asksToCompare(request, names), true, request);
    for (const request of ["What is the difference between a tenant and a guest?", "What is the difference between a draft and a report?", "What changed in Quebec this year?", "List the changes that we have to make", "Compare the two and say which one is safer", "Tell me what changed and who should sign", "Find the differences and fix them", "What changed in the rent?", "What is new in accounting?", "Compare these two with the bylaws of the city",
      "Quelle est la différence entre un locataire et un invité ?", "Qu’est-ce qui a changé dans la loi ?", "Compare ces deux baux et dis-moi lequel est le plus avantageux", "Trouve les changements et refais la lettre", "Quelles sont les différences entre les deux villes ?"]) assert.equal(asksToCompare(request, names), false, request);
  });
  it("is known when people are polite and say where the files come from", () => {
    const names = ["Bylaws 2024.docx", "Bylaws 2025.docx"];
    for (const request of ["Hello! What is different? Thank you so much for your help.", "Hi there, compare these two, thanks a lot", "We received updated bylaws from the city last week. What did they change?", "Nora sent me her version yesterday. Can you show me the differences?", "I have both files. What was removed? Have a nice day", "The board sent us new bylaws last week, what was removed?", "I have two versions of a recipe. Show me the differences", "I kept the old one and got a new one. What changed?", "Here's the first draft and the final one. What was added?", "Good evening, someone changed my text and I would like to know what was removed",
      "Bonjour ! La ville nous a envoyé un nouveau règlement hier. Quelles sont les différences ? Merci beaucoup", "Je viens de recevoir la version finale du contrat. Peux-tu me dire ce qui a été modifié ? Bonne journée !", "Ma sœur a corrigé mon texte, qu’est-ce qu’elle a changé ? Merci d’avance", "Je vous envoie les deux versions. Compare-les, svp"]) assert.equal(asksToCompare(request, names), true, request);
    for (const request of ["Hello", "Thank you!", "We received updated bylaws.", "We received updated bylaws. Are they legal?", "We got back yesterday. What changed?", "We received updated bylaws and have to vote. What changed?", "I got a new job. What changed?", "I got new bylaws. What changed in the law?", "Hello, tell Nora what changed. Thanks", "Thanks, now translate the new one", "I changed the contract. Thanks",
      "Bonjour", "Merci beaucoup", "J’ai reçu le nouveau règlement. Que dois-je répondre ?", "Voici les deux versions. Qu’est-ce qui a changé et laquelle est la meilleure ?", "Merci de comparer nos prix", "Remercie-les pour la nouvelle version"]) assert.equal(asksToCompare(request, names), false, request);
  });
  it("takes no time, however long", async () => {
    const read = (word) => {
      const long = `what changed ${word.repeat(400)}`;
      for (const request of [long, long.slice(0, 299), word.repeat(400), word.repeat(400).slice(0, 299)]) { asksToCompare(request, ["the.docx", "new.docx"]); turned(request, ["the.docx", "new.docx"]); }
    };
    const words = ["the ", "the new ", "and ", "compare ", "version ", "it's ", "you got ", "no, ", "@0 ", "les deux ", "hello ", "thank you ", "i got ", "my new ", "from the "];
    await takesLess(1000, () => words.forEach(read));
  });
  it("after a comparison, says in many ways which one is the older", () => {
    const names = ["Bylaws 2024.docx", "Bylaws 2025.docx"];
    for (const request of ["The other way round.", "No, it's the other way around", "You have them backwards", "Sorry, wrong way round", "The other one is the old one", "no, the other is older", "2024 is the newer one", "Bylaws 2025 is the original", "Swap them",
      "C’est l’inverse", "Non, c’est l’autre qui est l’ancienne version", "2025 est l’ancien", "Vous les avez à l’envers", "you swapped them", "Hello, it’s the other way round, thank you very much!"]) assert.equal(turned(request, names), 1, request);
    for (const request of ["2024 is the older one", "Yes, the other one is the new one", "Bylaws 2025 est la nouvelle version"]) assert.equal(turned(request, names), 0, request);
    for (const request of ["Swap the two paragraphs", "Inverse la phrase", "Say it the other way round in French", "The new one is better", "Is the other one older than the law?", "2025 is the new deadline for the taxes", "The other one is older and has to be signed", "You have them", "You did it, thanks", "Vous les avez"]) assert.equal(turned(request, names), null, request);
  });
});

describe("the answer", () => {
  const file = (name) => ({ kind: "file", path: `/ok/${name}`, name });
  const both = { attachments: [file("lease 2025.docx"), file("lease 2026.docx")] };
  const newer = LEASE.with(2, "The rent is $845 a month. It is paid on the first day of the month.");
  const opened = { "/ok/lease 2025.docx": text(...LEASE), "/ok/lease 2026.docx": text(...newer), "/ok/recipe.docx": text("Peel the apples.", "Bake them for forty minutes with some butter.") };
  const box = (more = {}) => setup({ model: { ...saying("A written answer."), ...more }, opened });

  it("holds the differences and their places, and needs no model", async () => {
    const { ask } = box({ ready: () => false });
    const m = await ask("What changed?", both);
    assert.equal(m.status, "done");
    assert.deepEqual(m.compared.before, { sourcePath: "/ok/lease 2025.docx", fileName: "lease 2025.docx" });
    assert.deepEqual(m.compared.after, { sourcePath: "/ok/lease 2026.docx", fileName: "lease 2026.docx" });
    const place = (year, excerpt) => ({ sourcePath: `/ok/lease ${year}.docx`, fileName: `lease ${year}.docx`, location: "paragraph 3", excerpt });
    const [was, is] = ["The rent is $820 a month.", "The rent is $845 a month."];
    assert.deepEqual(m.compared.differences, [{ id: "d_1", kind: "changed", before: was, after: is, from: place(2025, was), to: place(2026, is) }]);
    assert.match(m.text, /^I took “lease 2025\.docx” as the older version, from the names/);
    assert.deepEqual([m.citations, m.steps.map((s) => s.status)], [[], ["done", "done", "done"]]);
  });

  it("can be turned the other way round, and says so in French too", async () => {
    const { ask } = box();
    await ask("Qu’est-ce qui a changé ?", both);
    const m = await ask("C’est l’inverse");
    assert.deepEqual([m.compared.before.fileName, m.compared.differences[0].before], ["lease 2026.docx", "The rent is $845 a month."]);
    assert.match(m.text, /^«\u00a0lease 2026\.docx\u00a0» est la version la plus ancienne, comme vous l’avez dit\.$/);
    const back = await ask("No, 2025 is the older one");
    assert.deepEqual([back.compared.before.fileName, back.text], ["lease 2025.docx", "“lease 2025.docx” is the older version, as you said."]);
    assert.equal((await ask("Yes, 2026 is the newer one")).compared.before.fileName, "lease 2025.docx");
    assert.equal((await ask("What changed in the tax rules?")).compared, undefined);
  });

  it("compares the open document with a file, as it is on the screen", async () => {
    const { ask, start } = box();
    const doc = start(text(...LEASE, "Pets are welcome."), "My lease");
    const m = await ask("What is different?", { docId: doc.id, attachments: [file("lease 2025.docx")] });
    assert.deepEqual([m.compared.before.sourcePath, m.compared.differences.map((d) => [d.kind, d.before, d.from.location])], [`doc:${doc.id}`, [["removed", "Pets are welcome.", "paragraph 8"]]]);
    assert.match(m.text, /the open document, “My lease”/);
  });

  it("says so when nothing differs, and names what was not compared", async () => {
    const { ask, files } = box();
    const open = files.open;
    files.open = async (target) => ({ ...(await open(target)), warnings: [{ en: "The footnotes are not shown.", fr: "Les notes ne sont pas affichées." }] });
    const m = await ask("What changed?", { attachments: [file("lease 2025.docx"), { ...file("lease 2025.docx"), name: "copy.docx" }] });
    assert.deepEqual(m.compared.differences, []);
    assert.match(m.text, /^I found no word that changed\. Read the notes/);
    assert.deepEqual(m.compared.notes, [{ en: "lease 2025.docx + copy.docx: The footnotes are not shown.", fr: "lease 2025.docx + copy.docx : Les notes ne sont pas affichées." }]);
  });

  it("is an ordinary one for two files that are not versions, or for another question", async () => {
    const texts = Object.fromEntries(["lease 2025", "lease 2026", "recipe"].map((name) => [`/ok/${name}.docx`, "The words of the file."]));
    const { ask } = setup({ model: saying("A written answer."), opened, texts });
    for (const [request, files] of [["Compare these two", [file("lease 2025.docx"), file("recipe.docx")]], ["What is the rent?", both.attachments], ["What changed?", [file("lease 2025.docx")]]]) {
      const m = await ask(request, { attachments: files });
      assert.deepEqual([m.compared, m.text], [undefined, "A written answer."], request);
      const steps = m.steps.map((step) => step.label.en);
      assert.deepEqual([steps.includes("Comparing the two versions"), new Set(steps).size], [false, steps.length], request);
    }
  });

  it("a scan without a word is said, not compared", async () => {
    const scan = { ...opened, "/ok/scan.pdf": pdf([""]) };
    const m = await setup({ model: saying("A written answer."), opened: scan }).ask("What changed?", { attachments: [file("lease 2025.docx"), file("scan.pdf")] });
    assert.deepEqual([m.compared, m.text], [undefined, "I found no words in scan.pdf, so I cannot compare the two."]);
  });

  it("a long sentence is shown around its change, and a long list says what it leaves out", async () => {
    const words = (n, more) => `${Array.from({ length: 400 }, (_, i) => `word${i}`).join(" ")} ${n} ${Array.from({ length: 400 }, (_, i) => `next${i}`).join(" ")}${more}`;
    const many = (year) => text(words(year, "."), ...Array.from({ length: 230 }, (_, i) => `Line ${i} of the list costs ${year + i} dollars.`));
    const m = await setup({ opened: { "/ok/a.docx": many(1000), "/ok/b.docx": many(5000) } }).ask("What changed?", { attachments: [file("a.docx"), file("b.docx")] });
    const [first] = m.compared.differences;
    assert.match(first.before, /^… word\d+ .*word399 1000 next0 .* …$/);
    assert.match(first.after, /word399 5000 next0/);
    assert.ok(first.before.length < 500);
    assert.equal(m.compared.differences.length, 200);
    assert.equal(m.compared.notes[0].en, "31 more differences are not listed.");
  });

  it("of two PDFs holds a new header once; of a PDF and a Word file, a note says that headers are not compared", async () => {
    const rules = (name) => pdf(...["Keep the door closed at night.", "Water the plants on Mondays."].map((line, i) => [`${name}, page ${i + 1}`, line]));
    const { ask } = setup({ opened: { "/ok/a.pdf": rules("March"), "/ok/b.pdf": rules("June"), "/ok/c.docx": text("Keep the door closed at night.", "Water the plants on Mondays.") } });
    const told = async (...names) => { const { compared } = await ask("What changed?", { attachments: names.map(file) }); return [compared.differences.map((d) => [d.before, d.after]), compared.notes.map((note) => note.en)]; };
    assert.deepEqual(await told("a.pdf", "b.pdf"), [[["March", "June"]], []]);
    assert.deepEqual(await told("a.pdf", "c.docx"), [[], ["Headers, footers and page numbers are not compared."]]);
  });

  it("says « word for word » only when nothing at all differs", async () => {
    const files = { "/ok/a.docx": text("3. Keep the door closed."), "/ok/b.docx": text("3. Keep the door closed."), "/ok/c.docx": text("4. Keep the door closed."), "/ok/d.docx": text("3. Keep the Door closed!"), "/ok/e.pdf": pdf(["Name | Owed", "Omar | 75"]), "/ok/f.docx": text([["Name", "Owed"], ["Omar", "75"]]) };
    const { ask } = setup({ opened: files });
    const told = async (...names) => { const { text: words, compared } = await ask("What changed?", { attachments: names.map(file) }); return [/word for word/.test(words), compared.differences.length, compared.notes.length]; };
    assert.deepEqual([await told("a.docx", "b.docx"), await told("a.docx", "c.docx"), await told("a.docx", "d.docx"), await told("e.pdf", "f.docx")], [[true, 0, 0], [false, 0, 1], [false, 0, 1], [false, 0, 1]]);
  });

  it("a phone cannot make the computer read a file again", async () => {
    const { ask, engine, ended, session } = box();
    await ask("What changed?", both);
    const phone = { ...device, id: "ph", kind: "phone", scope: { sessionId: session.id, docId: null, canEdit: true, canApprove: false } };
    const { assistant } = engine.send(session.id, { text: "What changed?" }, phone);
    assert.equal((await ended(assistant.id)).compared, undefined);
  });
});
