// A sentence of the letter written again with more in it takes its place: never both, one beside the other.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { p, saying, setup } from "./_box.mjs";

const letter = (...texts) => ({ kind: "email", email: { to: [], cc: [], subject: "Coats", blocks: texts.map((text, i) => (typeof text === "string" ? p(`b${i + 1}`, text) : { ...p(`b${i + 1}`, ""), ...text })) } });
const coats = letter("Bonjour,", "Rappel : on recueille des manteaux d’hiver propres jusqu’au 12 novembre inclusivement. Déposez-les dans le bac près du secrétariat.", "Merci,", "L’école");
const boxes = letter("Hello,", "We collect clean winter coats until November 12. Leave them in the bin by the office.", "Thanks,", "The school");
const both = (box, id) => (box.docs.changeSets(id).at(-1)?.changes ?? []).map(({ op }) => [op.op, op.blockId ?? op.afterId ?? null, op.block?.runs.map(({ text }) => text).join("") ?? null]);

async function add(content, request, answer, selection, family = "inkling") {
  const box = setup({ model: { ...saying(answer), local: async () => ({ profile: { family } }) } });
  const { id } = box.start(content);
  await box.ask(request, { docId: id, ...(selection ? { selection: { docId: id, ...selection } } : {}) });
  return { ops: both(box, id), runs: box.docs.changeSets(id).at(-1)?.changes.map(({ op }) => op.block?.runs) };
}

describe("a sentence said again with more in it", () => {
  it("takes the place of the old one, and the rest of the paragraph stays", async () => {
    for (const [content, request, answer, now] of [
      [coats, "Précise qu’on accepte aussi les habits de neige et mets la date limite dans l’objet.", "On recueille des manteaux d’hiver propres, ainsi que des habits de neige, jusqu’au 12 novembre inclusivement.", "Rappel : on recueille des manteaux d’hiver propres, ainsi que des habits de neige, jusqu’au 12 novembre inclusivement. Déposez-les dans le bac près du secrétariat."],
      [boxes, "Mention the snow suits too", "We collect clean winter coats and snow suits until November 12.", "We collect clean winter coats and snow suits until November 12. Leave them in the bin by the office."],
      // With a sentence of its own after it, or before it, and with what the letter says already.
      [boxes, "Mention the snow suits too", "We collect clean winter coats and snow suits until November 12. Boots are welcome as well.", "We collect clean winter coats and snow suits until November 12. Boots are welcome as well. Leave them in the bin by the office."],
      [boxes, "Mention the snow suits too", "Good news! We collect clean winter coats and snow suits until November 12. Leave them in the bin by the office.", "Good news! We collect clean winter coats and snow suits until November 12. Leave them in the bin by the office."],
      // The label is said again.
      [coats, "Mentionne aussi les bottes", "Rappel : on recueille des manteaux d’hiver propres et des bottes jusqu’au 12 novembre inclusivement.", "Rappel : on recueille des manteaux d’hiver propres et des bottes jusqu’au 12 novembre inclusivement. Déposez-les dans le bac près du secrétariat."],
    ]) assert.deepEqual((await add(content, request, answer)).ops, [["replace_block", "b2", now]], answer);
  });

  it("is added when it may not take that place", async () => {
    const bus = letter("Hello,", "The bus leaves from the school at 8.");
    assert.equal((await add(bus, "Mention what happens if it snows", "If it snows, the bus leaves from the church and the school at 8:30.")).ops[0][0], "insert_block");
  });

  it("on the small size too", async () => {
    const now = "We collect clean winter coats and snow suits until November 12.";
    assert.deepEqual((await add(boxes, "Mention the snow suits too", now, undefined, "gemma")).ops, [["replace_block", "b2", `${now} Leave them in the bin by the office.`]]);
  });

  it("keeps what is bold or a link in the old one", async () => {
    const runs = [{ text: "We collect " }, { text: "clean", bold: true }, { text: " winter coats until " }, { text: "November 12", link: "https://school.example/coats" }, { text: "." }];
    const { runs: [now] } = await add(letter("Hello,", { runs }, "Thanks,"), "Mention the snow suits too", "We collect clean winter coats and snow suits until November 12.");
    assert.deepEqual(now.map(({ text, bold, link }) => [text, !!bold, link ?? null]).filter(([, bold, link]) => bold || link), [["clean", true, null], ["November 12", false, "https://school.example/coats"]]);
    assert.equal(now.map(({ text }) => text).join(""), "We collect clean winter coats and snow suits until November 12.");
  });

  it("another thing said in the same words is added, and nothing of the letter goes", async () => {
    const gym = letter("Hello,", "The gym is open from 9 to 5 on Mondays and Tuesdays.", "Thanks,");
    for (const [content, request, answer] of [
      [gym, "Mention the pool too", "The pool is open from 9 to 5 on Mondays and Tuesdays."],
      [gym, "Mention the summer hours", "The gym is open from 9 to 8 on Mondays and Tuesdays in summer."],
      // The other way round, it says something else.
      [gym, "Mention the holidays", "The gym is not open from 9 to 5 on Mondays and Tuesdays in December."],
      [boxes, "Mention the boots", "Boots are welcome in the bin."],
      // All the old words, and it speaks of somebody else, or of another case.
      [letter("Hello,", "The choir sings in the church on Friday at 7."), "Mention the youth choir too", "The youth choir sings in the church on Friday at 7."],
      [letter("Hello,", "The bins go out on Monday morning before 7 am."), "Mention the recycling", "The recycling bins go out on Monday morning before 7 am."],
      [letter("Bonjour,", "Les membres paient 40 $ pour la saison d’hiver."), "Mentionne aussi les enfants des membres", "Les enfants des membres paient 40 $ pour la saison d’hiver."],
      [letter("Hello,", "Your payment arrived on May 3 in full."), "Mention the second payment", "Your second payment arrived on May 3 in full."],
      [letter("Hello,", "The children’s group meets on Tuesday in the library."), "Mention the other group", "The older children’s group also meets on Tuesday in the library."],
      [letter("Hello,", "The bus leaves from the school at 8 every morning."), "Mention the snow", "If it snows, the bus leaves from the church and the school at 8 every morning."],
      [boxes, "Mention the boots", "We collect clean winter coats or boots until November 12."],
      [boxes, "Mention the boots", "We collect clean winter coats and only new boots until November 12."],
      // Asked for twice, or in a place of its own.
      [boxes, "Add a reminder of the date", "As a reminder, we collect clean winter coats only until November 12."],
      [boxes, "Add a P.S. on the date", "P.S. We collect clean winter coats until November 12 at noon."],
      [boxes, "Add a line on the date after the first paragraph", "Please note: we collect clean winter coats until November 12."],
    ]) {
      const { ops } = await add(content, request, answer);
      assert.deepEqual(ops.map(([op, , text]) => [op, text]), [["insert_block", answer]], answer);
    }
    // A title, a subject, or a letter of its own.
    for (const answer of ["Clean winter coats collected until November 12 by the school", "Subject: We collect clean winter coats and boots until November 12."]) assert.equal((await add(boxes, "Add something that sums it up", answer)).ops[0][0], "insert_block", answer);
    const own = "Hi Ana,\n\nWe collect clean winter coats and snow suits until November 12.\n\nSee you soon.";
    assert.deepEqual((await add(boxes, "Add one for Ana alone", own)).ops.map(([op]) => op), ["insert_block", "insert_block", "insert_block"]);
    const picked = { text: "Thanks,", blockIds: ["b3"] };
    const { ops } = await add(boxes, "Mention the snow suits too", "We collect clean winter coats and snow suits until November 12.", picked);
    assert.equal(ops[0][0], "insert_block");
  });
});
