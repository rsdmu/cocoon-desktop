// A model that changes the words of a letter may not change what it says: its figures, its dates, its names, its sentences.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { p, saying, setup } from "./_box.mjs";

const LETTER = ["Dear Ms. Bouchard,", "The choir sings on Tuesday, May 12 at 7 p.m. in Cedar Hall.", "Seats cost $15 for neighbours and $25 for visitors.", "Please pay the $40 for the costumes before April 28.", "Bring a warm coat and a folding chair.", "Best regards,", "Ines Caron"];
const LETTRE = ["Bonjour Mme Bouchard,", "La chorale chante le mardi 12 mai à 19 h à la salle Cartier.", "Les places coûtent 15 $ pour les voisins et 25 $ pour les visiteurs.", "Merci de payer les 40 $ des costumes avant le 28 avril.", "Apportez un manteau chaud et une chaise pliante.", "Cordialement,", "Inès Caron"];
const text = (lines) => ({ kind: "text", blocks: lines.map((line, i) => p(`b${i + 1}`, line)) });
const like = (lines, changes) => lines.map((line, i) => changes[i + 1] ?? line).filter((line) => line !== "").join("\n\n");

/** The lines after the person accepts, and what the conversation says. */
async function edit(family, lines, request, ...answers) {
  const model = { ...saying(...answers), local: async () => ({ profile: { family } }) };
  const box = setup({ model });
  const { id } = box.start(text(lines));
  const { text: said } = await box.ask(request, { docId: id });
  const out = lines.map((line, i) => ({ id: `b${i + 1}`, line }));
  for (const { op } of box.docs.changeSets(id).at(-1)?.changes ?? []) {
    const words = op.block?.runs?.map((run) => run.text).join("");
    const at = out.findIndex((one) => one.id === (op.blockId ?? op.afterId));
    if (op.op === "replace_block") out[at].line = words;
    if (op.op === "delete_block") out.splice(at, 1);
    if (op.op === "insert_block") out.splice(at + 1, 0, { id: op.block.id, line: words });
  }
  return { lines: out.map(({ line }) => line), said, calls: model.calls.length, changed: box.docs.changeSets(id).at(-1)?.changes.length ?? 0 };
}

for (const family of ["glimmer", "inkling"]) describe(`what a change keeps, ${family}`, () => {
  it("a figure, a date, an hour or a name that the model got wrong is put right in its new words", async () => {
    for (const [lines, request, wrong, right] of [
      [LETTER, "Make it warmer", { 2: "We would love to see you on Tuesday, May 17 at 7 p.m. in Cedar Hall!" }, "We would love to see you on Tuesday, May 12 at 7 p.m. in Cedar Hall!"],
      [LETTER, "Make it friendlier", { 2: "Come and hear the choir on Thursday, May 12 at 8 p.m. in Cedar Hall!" }, "Come and hear the choir on Tuesday, May 12 at 7 p.m. in Cedar Hall!"],
      [LETTER, "Fix the spelling", { 3: "Seats cost $15 for neighbours and $35 for visitors." }, null],
      [LETTER, "Make it more formal", { 3: "The price of a seat is $15 for neighbours and $52 for visitors." }, "The price of a seat is $15 for neighbours and $25 for visitors."],
      [LETTER, "Make it warmer", { 1: "Dear Ms. Bouchart, what a joy to write to you," }, "Dear Ms. Bouchard, what a joy to write to you,"],
      [LETTRE, "Rends-la plus chaleureuse", { 2: "Quelle joie : la chorale chante le mardi 21 mai à 19 h à la salle Cartier !" }, "Quelle joie : la chorale chante le mardi 12 mai à 19 h à la salle Cartier !"],
      [LETTRE, "Corrige les fautes", { 3: "Les places coutent 15 $ pour les voisins et 20 $ pour les visiteurs." }, "Les places coutent 15 $ pour les voisins et 25 $ pour les visiteurs."],
    ]) {
      const got = await edit(family, lines, request, like(lines, wrong));
      const [at] = Object.keys(wrong);
      assert.deepEqual(got.lines, lines.map((line, i) => (i === at - 1 ? right ?? line : line)), `${request}: ${wrong[at]}`);
    }
  });
  it("a paragraph that is the one of before, once put right, is no change, and the model is asked once", async () => {
    const got = await edit(family, LETTER, "Fix the spelling", like(LETTER, { 3: "Seats cost $15 for neighbours and $35 for visitors." }));
    assert.deepEqual([got.lines, got.calls], [LETTER, 1]);
    assert.match(got.said, /no change/);
  });
  it("what is left out comes back with its paragraph, and the conversation says so", async () => {
    for (const [lines, request, changes, names] of [
      [LETTER, "Make it shorter", { 4: "" }, ["$40", "April 28"]],
      [LETTER, "Make it shorter", { 2: "The choir sings on May 12 in Cedar Hall." }, ["7 p.m."]],
      [LETTER, "Make it warmer", { 5: "" }, ["Bring a warm coat"]],
      [LETTER, "Make it warmer", { 1: "Dear friend," }, ["Bouchard"]],
      [LETTRE, "Raccourcis-la", { 4: "Merci de payer les costumes." }, ["40 $", "28 avril"]],
      [LETTRE, "Rends-la plus chaleureuse", { 5: "" }, ["Apportez un manteau"]],
    ]) {
      const other = lines === LETTER ? { 6: "Warmly," } : { 6: "Bien chaleureusement," };
      const got = await edit(family, lines, request, like(lines, { ...other, ...changes }));
      assert.deepEqual(got.lines, lines.map((line, i) => (i === 5 ? other[6] : line)), request);
      for (const name of names) assert.ok(got.said.includes(name), `${request}: ${got.said}`);
    }
  });
  it("a word for the text itself, line or message, does not say that another paragraph may go", async () => {
    for (const [request, ...lines] of [
      ["Enlève la ligne sur le stationnement", "Noor,", "La ligne 55 ne circule pas du 3 au 9 juillet.", "Apportez vos patins.", "Le stationnement est gratuit derrière l’aréna.", "Inès"],
      ["Delete the part about parking from this message", "Noor,", "For a message, call 418-555-0142 after 5 p.m.", "Bring your skates.", "Parking is free behind the rink.", "Ines"],
      ["Remove the sentence about parking. Change nothing else.", "Noor,", "We change the ice on July 3 at 6 a.m.", "Bring your skates.", "Parking is free behind the rink.", "Ines"],
    ]) assert.deepEqual((await edit(family, lines, request, like(lines, { 2: "", 4: "" }))).lines, lines.filter((_, i) => i !== 3), request);
  });
  it("two paragraphs made one stay one when nothing is lost, and come back as two when something is", async () => {
    const whole = "Seats cost $15 for neighbours and $25 for visitors; please pay the $40 for the costumes before April 28.";
    assert.deepEqual((await edit(family, LETTER, "Merge the paragraphs about money", like(LETTER, { 3: whole, 4: "" }))).lines, [...LETTER.slice(0, 2), whole, ...LETTER.slice(4)]);
    const part = "Seats cost $15 for neighbours and $25 for visitors; please pay for the costumes before April 28.";
    assert.deepEqual((await edit(family, LETTER, "Merge the paragraphs about money", like(LETTER, { 3: part, 4: "", 6: "Regards," }))).lines, LETTER.map((line) => line.replace("Best regards,", "Regards,")));
  });
  it("the same thing said another way is left as it is", async () => {
    for (const [request, changes] of [
      ["Make it warmer", { 2: "We would love to see you on Tuesday, May 12 at 7 in Cedar Hall!" }],
      ["Make it shorter", { 2: "The choir sings on May 12 at 7 p.m. in Cedar Hall." }],
      ["Make it warmer, and leave out the coat", { 5: "" }],
    ]) assert.deepEqual((await edit(family, LETTER, request, like(LETTER, changes))).lines, LETTER.map((line, i) => changes[i + 1] ?? line).filter(Boolean), request);
  });
  it("a letter that names two persons, or says a day twice, gets each one back in its place", async () => {
    const lines = ["Hello Noor,", "Paul Diaz brings the juice and Rita Chen the cake on Tuesday, June 2.", "On Tuesday, the door opens at 5 p.m. and the $12 are paid there.", "Parking is free.", "The hall costs $90 and the piano $30.", "Thank you,", "Ines"];
    for (const [changes, wanted] of [
      [{ 2: "Rita Chen brings a lovely cake on Tuesday, June 2!" }, {}],
      [{ 2: "Paul Diaz brings the juice and Rita Chen her lovely cake on Thursday, June 4!" }, { 2: "Paul Diaz brings the juice and Rita Chen her lovely cake on Tuesday, June 2!" }],
      [{ 5: "The hall costs $90 and the piano $35, and the $12 are paid at the door." }, { 5: "The hall costs $90 and the piano $30, and the $12 are paid at the door." }],
      [{ 4: "", 5: "The hall costs $90, and parking is free." }, {}],
    ]) assert.deepEqual((await edit(family, lines, "Make it warmer", like(lines, { 6: "Warmly,", ...changes }))).lines, lines.map((line, i) => wanted[i + 1] ?? (i === 5 ? "Warmly," : line)), JSON.stringify(changes));
  });
  it("a new date takes the old day of the week with it, and a number that is no date does not", async () => {
    const lines = ["Hello Noor,", "Paul brings the juice on Tuesday, June 2.", "On Tuesday, the door opens at 5 p.m. for the cooks.", "Ines"];
    const moved = { 2: "Paul brings the juice on June 4.", 3: "That day, the door opens at 5 p.m. for the cooks." };
    assert.deepEqual((await edit(family, lines, "The dinner is now on June 4", like(lines, moved))).lines, [lines[0], moved[2], moved[3], lines[3]]);
    const wrong = { 2: "What a treat, Paul brings the juice on Thursday, June 2!" };
    assert.deepEqual((await edit(family, lines, "Make it warmer, 2 lines more at most", like(lines, wrong))).lines[1], "What a treat, Paul brings the juice on Tuesday, June 2!");
  });
  it("what the request changes is changed", async () => {
    for (const [request, changes] of [
      ["The choir now sings on May 14", { 2: "The choir sings on Thursday, May 14 at 7 p.m. in Cedar Hall." }],
      ["The choir now sings on May 14", { 2: "The choir sings on May 14 at 7 p.m. in Cedar Hall." }],
      ["The choir now sings on the 14th", { 2: "The choir sings on Thursday, May 14 at 7 p.m. in Cedar Hall." }],
      ["The choir now sings on the 14th", { 2: "The choir sings on May 14 at 7 p.m. in Cedar Hall." }],
      ["Move the date a week later", { 2: "The choir sings on Tuesday, May 19 at 7 p.m. in Cedar Hall." }],
      ["Change the time to 8 instead of 7", { 2: "The choir sings on Tuesday, May 12 at 8 p.m. in Cedar Hall." }],
      ["Change the prices to 20% more", { 3: "Seats cost $18 for neighbours and $30 for visitors." }],
      ["Write to Mr. Pelletier instead", { 1: "Dear Mr. Pelletier," }],
      ["Remove the part about the costumes", { 4: "" }],
      ["Take out the prices of the seats", { 3: "" }],
      ["Change the last paragraph to ask who can drive, without the coat", { 5: "Who can drive?" }],
      ["Write the hour the other way", { 2: "The choir sings on Tuesday, May 12 at 19:00 in Cedar Hall." }],
    ]) {
      const got = await edit(family, LETTER, request, like(LETTER, changes));
      assert.deepEqual(got.lines, LETTER.map((line, i) => changes[i + 1] ?? line).filter(Boolean), `${request}: ${got.said}`);
    }
  });
  it("a figure that the model works out is taken, and named", async () => {
    for (const [request, changes, names] of [
      ["Raise the prices of the seats by 20%", { 3: "Seats cost $18 for neighbours and $30 for visitors." }, ["$18", "$30"]],
      ["Raise the seats by $5", { 3: "Seats cost $20 for neighbours and $30 for visitors." }, ["$20", "$30"]],
      ["Double the price of the costumes", { 4: "Please pay the $80 for the costumes before April 28." }, ["$80"]],
      ["Postpone the choir by one week", { 2: "The choir sings on Tuesday, May 19 at 7 p.m. in Cedar Hall." }, ["May 19"]],
    ]) {
      const got = await edit(family, LETTER, request, like(LETTER, changes));
      assert.deepEqual(got.lines, LETTER.map((line, i) => changes[i + 1] ?? line), `${request}: ${got.said}`);
      assert.match(got.said, /Check this before you accept/);
      for (const name of names) assert.ok(got.said.includes(name), `${name}: ${got.said}`);
    }
    // Given by the person, there is nothing to look at.
    const got = await edit(family, LETTER, "Raise the price of the costumes to $45", like(LETTER, { 4: "Please pay the $45 for the costumes before April 28." }));
    assert.deepEqual([got.lines[3], /Check/.test(got.said)], ["Please pay the $45 for the costumes before April 28.", false]);
    const day = await edit(family, LETTER, "Sorry, the choir will sing on April 28", like(LETTER, { 2: "The choir sings on April 28 at 7 p.m. in Cedar Hall." }));
    assert.deepEqual([day.lines[1], /Check/.test(day.said)], ["The choir sings on April 28 at 7 p.m. in Cedar Hall.", false], day.said);
  });
  it("right figures in another place are named: prices, days, a price and a payment, in one paragraph or in two", async () => {
    for (const [lines, request, changes, names] of [
      [LETTER, "Make it warmer", { 3: "It is only $25 for neighbours and $15 for visitors, a lovely evening!" }, ["$25", "$15"]],
      [LETTER, "Make it warmer", { 2: "Come and hear the choir on April 28 at 7 p.m. in Cedar Hall!", 4: "Please kindly pay the $40 for the costumes before May 12." }, ["April 28", "May 12"]],
      [LETTER, "Make it warmer", { 3: "Seats cost just $40 for neighbours and $25 for visitors.", 4: "Please kindly pay the $15 for the costumes before April 28." }, ["$40", "$15"]],
      [LETTRE, "Rends-la plus chaleureuse", { 3: "Les places sont à 25 $ pour les voisins et à 15 $ pour les visiteurs, quelle joie !" }, ["25 $", "15 $"]],
      [LETTRE, "Rends-la plus chaleureuse", { 2: "Quelle joie : la chorale chante le 28 avril à 19 h à la salle Cartier !", 4: "Merci mille fois de payer les 40 $ des costumes avant le 12 mai." }, ["28 avril", "12 mai"]],
    ]) {
      const got = await edit(family, lines, request, like(lines, changes));
      assert.match(got.said, /Check this before you accept|À vérifier avant d’accepter/, got.said);
      for (const name of names) assert.ok(got.said.replaceAll("\u00a0", " ").replace(/[“”]/g, " ").includes(` ${name} `), `${name}: ${got.said}`);
    }
  });
  it("in a list, the figure of the next line is named on each", async () => {
    const stalls = Array.from({ length: 12 }, (_, i) => `Stall ${"ABCDEFGHIJKL"[i]} is kept by ${["Ali", "Bea", "Carl", "Dina", "Eli", "Fay", "Gus", "Hana", "Ivan", "Jade", "Kai", "Lea"][i]} and costs $${20 + i * 3}.`);
    const shifted = stalls.map((line, i) => line.replace(/\$\d+/, `$${20 + ((i + 1) % 12) * 3}`).replace("costs", "costs only"));
    const got = await edit(family, stalls, "Make it warmer", shifted.join("\n\n"));
    assert.match(got.said, /Check this before you accept/, got.said);
    const right = await edit(family, stalls, "Make it warmer", stalls.map((line) => line.replace("costs", "costs only")).join("\n\n"));
    assert.doesNotMatch(right.said, /Check/, right.said);
  });
  it("the same figures in turned, joined or moved sentences are not named", async () => {
    const hall = ["Hello Sam,", "The big hall upstairs is $15 for neighbours, $25 for visitors.", "Best regards,", "Ines Caron"];
    const turned = await edit(family, hall, "Make it warmer", like(hall, { 2: "The big hall upstairs is $25 for visitors, and only $15 for you, dear neighbours!" }));
    assert.doesNotMatch(turned.said, /Check/, turned.said);
    for (const [lines, request, changes] of [
      [LETTER, "Make it warmer", { 3: "Visitors pay $25 for a seat, and neighbours like you only $15!" }],
      [LETTER, "Make it warmer", { 3: "For neighbours, a seat is $15; for visitors, it is $25." }],
      [LETTER, "Make it shorter", { 3: "Seats cost $15 for neighbours, $25 for visitors; please pay the $40 for the costumes before April 28.", 4: "" }],
      [LETTER, "Make it warmer", { 2: "In Cedar Hall, at 7 p.m. on Tuesday, May 12, the choir will sing for you!" }],
      [LETTER, "Make it friendlier", { 3: "Seats cost $25 for visitors, but only $15 for neighbours like you!" }],
      [LETTER, "Make it warmer", { 3: "Seats cost $15 for you – $25 for visitors." }],
      [LETTRE, "Rends-la plus chaleureuse", { 3: "Les visiteurs paient 25 $, et nos chers voisins, seulement 15 $ !" }],
    ]) {
      const got = await edit(family, lines, request, like(lines, changes));
      assert.deepEqual([got.lines, /Check|vérifier/.test(got.said)], [lines.map((line, i) => changes[i + 1] ?? line).filter(Boolean), false], got.said);
    }
  });
  it("a year that nobody gave is named, and one that stands in the text is not", async () => {
    const got = await edit(family, LETTER, "Make it more formal", like(LETTER, { 4: "Kindly pay the $40 for the costumes before April 28, 2031." }));
    assert.match(got.said, /Check this before you accept: “April 28, 2031”/);
    const lines = ["The 2031 season opens soon.", "The choir sings on May 12.", "Best regards,", "Ines Caron"];
    const known = await edit(family, lines, "Make it warmer", like(lines, { 2: "What a joy: the choir sings on May 12, 2031!" }));
    assert.deepEqual([known.lines[1], /Check/.test(known.said)], ["What a joy: the choir sings on May 12, 2031!", false]);
  });
  it("a figure said in words is still there, and the other way round", async () => {
    for (const [line, fresh] of [["The hall holds 60 people.", "Our lovely hall holds sixty people."], ["The hall holds sixty people.", "Our lovely hall holds 60 people."], ["La salle a 12 tables.", "Notre belle salle a douze tables."]]) {
      const lines = ["Hello Sam,", line, "Best regards,", "Ines Caron"];
      const got = await edit(family, lines, "Make it warmer", like(lines, { 2: fresh }));
      assert.deepEqual([got.lines[1], got.calls], [fresh, 1], got.said);
    }
  });
  it("when nothing can be kept, only the paragraphs that were refused are asked again", async () => {
    const got = await edit(family, LETTER, "Make it warmer", like(LETTER, { 4: "Please pay for the costumes soon." }), "Please pay for the costumes, dear friend.");
    assert.deepEqual([got.lines, got.calls], [LETTER, 2], got.said);
  });
  it("a letter brought down to one sentence may lose a figure, and the conversation names it", async () => {
    const got = await edit(family, LETTER, "Shorten it to two sentences", like(LETTER, { 3: "Seats start at $15.", 4: "", 5: "" }));
    assert.deepEqual(got.lines, [...LETTER.slice(0, 2), "Seats start at $15.", ...LETTER.slice(5)]);
    for (const one of ["$25", "$40", "April 28"]) assert.ok(got.said.includes(one), got.said);
  });
  it("a translation keeps its new words, and what differs is named", async () => {
    const right = await edit(family, LETTER, "Translate it to French", LETTRE.join("\n\n"));
    assert.deepEqual([right.lines, /May|\$|mai|Cedar/.test(right.said)], [LETTRE, false], right.said);
    assert.deepEqual((await edit(family, LETTER, "Put this letter in French", LETTRE.join("\n\n"))).lines, LETTRE);
    const wrong = await edit(family, LETTER, "Translate it to French", like(LETTRE, { 3: "Les places coûtent 15 $ pour les voisins et 35 $ pour les visiteurs." }));
    assert.match(wrong.said, /35 \$/);
  });
  it("a translation that gives a figure the place of another is named, by their order alone", async () => {
    const said = async (lines, request, answer) => (await edit(family, lines, request, answer)).said;
    const prices = await said(LETTER, "Translate it to French", like(LETTRE, { 3: "Les places coûtent 25 $ pour les voisins et 15 $ pour les visiteurs." }));
    assert.ok(/25 \$/.test(prices) && /15 \$/.test(prices), prices);
    const RUN = ["The bus leaves on June 3 and comes back on June 9.", "The desk is open from 8 a.m. to 4 p.m. and lunch is at noon.", "On June 14, 30 children visit, and 12 adults.", "On July 2, the fee of $18 is due."];
    const COURSE = ["Le car part le 3 juin et revient le 9 juin.", "Le bureau est ouvert de 8 h à 16 h et le dîner est à midi.", "Le 14 juin, 30 enfants viennent, avec 12 adultes.", "Les frais de 18 $ sont dus le 2 juillet."];
    assert.doesNotMatch(await said(RUN, "Translate it to French", COURSE.join("\n\n")), /juin|juillet|\d h|30|12|18/);
    assert.match(await said(RUN, "Translate it to French", like(COURSE, { 1: "Le car part le 9 juin et revient le 3 juin." })), /9 juin.*3 juin/);
    assert.match(await said(RUN, "Translate it to French", like(COURSE, { 2: "Le bureau est ouvert de 16 h à 8 h et le dîner est à midi." })), /16 h.*8 h/);
    // In French only, a sentence that is turned round is no translation: the words beside the figures decide.
    assert.doesNotMatch(await said(COURSE, "Rends-la plus chaleureuse", like(COURSE, { 1: "Le car revient le 9 juin et part le 3 juin." })), /juin/);
  });
});

it("a line that is added may hold a new figure: it is named, for the person to check", async () => {
  const got = await edit("inkling", LETTER, "Add a line about the parking", "Parking costs $6 behind the hall.");
  assert.ok(got.lines.includes("Parking costs $6 behind the hall."));
  assert.match(got.said, /\$6/);
});

it("the two lines that end a letter stay two lines, as the model is shown them", async () => {
  const signed = ["Hi,", "Thank you for finishing the sky before the rain. The brushes wait for you on Thursday evening.", "Warmly,\nOur team"];
  const warmer = "Thank you so much for finishing the sky before the rain. The brushes wait for you on Thursday evening.";
  for (const family of ["glimmer", "inkling"]) {
    const got = await edit(family, signed, "Make it warmer", `Hi,\n\n${warmer}\n\nWarmly,<br>Our team`);
    assert.deepEqual(got.lines, ["Hi,", warmer, "Warmly,\nOur team"], family);
    assert.equal(got.changed, 1, "the end is the same, and is no change");
  }
});
