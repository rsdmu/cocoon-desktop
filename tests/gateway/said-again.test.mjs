// A second question on a file: the first answer is not given once more before the new one.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { profileFor } from "../../packages/harness/dist/index.js";
import { p, setup } from "./_box.mjs";
import { load } from "./_dist.mjs";

const { notSaidAgain } = await load("gateway/engine/saidAgain.js");
const RENT = "The rent is due on the first of each month [1].";

describe("an answer that begins with the one just above", () => {
  it("loses those sentences, and keeps the rest as it was written", () => {
    for (const [answer, left] of [
      [`${RENT} Dogs are welcome if they are quiet [2].`, "Dogs are welcome if they are quiet [2]."],
      ["The rent is due on the first of each month.\n\n- Dogs are welcome [2].\n- Cats too [2].", "- Dogs are welcome [2].\n- Cats too [2]."],
      ["Yes. Dogs are welcome [2].", "Yes. Dogs are welcome [2]."],
      // Another figure, or one word more: it is another sentence.
      ["The rent is due on the second of each month [1]. Dogs are welcome.", "The rent is due on the second of each month [1]. Dogs are welcome."],
      // Said again at the end, it is a part of the new answer.
      [`Dogs are welcome [2]. ${RENT}`, `Dogs are welcome [2]. ${RENT}`],
    ]) assert.equal(notSaidAgain(answer, `${RENT.replace(" [1]", "")} A late payment costs $25.50.`, "And may I have a dog there?"), left);
    assert.equal(notSaidAgain("Le loyer se paie le premier du mois [1]. Les chiens sont permis [2].", "Le loyer se paie le premier du mois.", "Et les chiens ?"), "Les chiens sont permis [2].");
  });
  it("stays whole when nothing else is said, or when nothing was said before", () => {
    assert.equal(notSaidAgain(RENT, RENT, "And the rent?"), RENT);
    assert.equal(notSaidAgain(RENT, "", "And the rent?"), RENT);
    assert.equal(notSaidAgain("", RENT, "And the dog?"), "");
  });
  it("stays when the question speaks of it, or when what follows does not answer it", () => {
    const more = `${RENT} The lease says so in its second part.`;
    for (const request of ["When is the rent due again?", "Are you sure?", "Thanks!", "Why?"]) assert.equal(notSaidAgain(more, RENT, request), more, request);
  });
  it("in a conversation on a file, the new answer stands alone with its own source", async () => {
    const file = "/ok/Rules.docx";
    const rules = { kind: "text", blocks: [p("b1", "The rent is due on the first of each month."), p("b2", "Dogs are welcome in the building if they are quiet.")] };
    let turn = 0;
    const generate = async ({ kind }) => ({ text: kind !== "write" ? "1" : turn++ ? "The rent is due on the first of each month [1]. Dogs are welcome in the building if they are quiet [1]." : "The rent is due on the first of each month [1].", finish: "stop", usage: { prompt: 9, output: 9 } });
    const model = { ready: () => true, generate: async () => "", dispose: async () => undefined, local: async () => ({ profile: profileFor("Inkling-2-Mini"), generate, countTokens: async (text) => Math.ceil(text.length / 4), estimateMs: () => 1 }) };
    const box = setup({ model, opened: { [file]: rules } });
    await box.docs.open(box.session.id, { path: file });
    assert.match((await box.ask("When is the rent due?")).text, /^The rent is due/);
    const said = await box.ask("And may I have a dog there?");
    assert.match(said.text, /^Dogs are welcome in the building if they are quiet/);
    assert.equal(said.citations.length, 1);
  });
});
