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
  return { lines: out.map(({ line }) => line), said, calls: model.calls.length };
}

for (const family of ["qwen4", "inkling"]) describe(`what a change keeps, ${family}`, () => {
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
  it("two paragraphs made one stay one when nothing is lost, and come back as two when something is", async () => {
    const whole = "Seats cost $15 for neighbours and $25 for visitors; please pay the $40 for the costumes before April 28.";
    assert.deepEqual((await edit(family, LETTER, "Make it shorter", like(LETTER, { 3: whole, 4: "" }))).lines, [...LETTER.slice(0, 2), whole, ...LETTER.slice(4)]);
    const part = "Seats cost $15 for neighbours and $25 for visitors; please pay for the costumes before April 28.";
    assert.deepEqual((await edit(family, LETTER, "Make it shorter", like(LETTER, { 3: part, 4: "", 6: "Regards," }))).lines, LETTER.map((line) => line.replace("Best regards,", "Regards,")));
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
});

it("a line that is added may hold a new figure: it is named, for the person to check", async () => {
  const got = await edit("inkling", LETTER, "Add a line about the parking", "Parking costs $6 behind the hall.");
  assert.ok(got.lines.includes("Parking costs $6 behind the hall."));
  assert.match(got.said, /\$6/);
});
