// « Take out the part about … »: when the model changed nothing, the sentences that speak of it are proposed to go.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { profileFor } from "../../packages/harness/dist/index.js";
import { p, saying, setup } from "./_box.mjs";
import { load } from "./_dist.mjs";

const { withoutTopic } = await load("gateway/engine/topic.js");
const TEXT = ["Dear all,", "The library opens at nine. The coat rack is by the door, see Mr. Roy. Bring your card.", "The coat rack closes at five.", "Le vestiaire est gratuit. Merci de votre aide."];
const blocks = TEXT.map((text, i) => p(`b${i + 1}`, text));
const left = (request, of = blocks) => withoutTopic(of, request).map(({ op }) => [op.op, op.blockId, op.block?.runs.map((run) => run.text).join("")]);

describe("a subject taken out of a text", () => {
  it("goes with its whole sentences, and an empty paragraph goes too", () => {
    const both = [["replace_block", "b2", "The library opens at nine. Bring your card."], ["delete_block", "b3", undefined]];
    for (const request of ["Take out the part about the coat rack", "Remove everything on the coat rack.", "Delete all mentions of the coat rack", "Please remove every sentence that talks about the coat rack"]) assert.deepEqual(left(request), both, request);
    for (const request of ["Enlève tout ce qui parle du vestiaire", "Peux-tu retirer la phrase sur le vestiaire", "Supprime le passage concernant le vestiaire"]) assert.deepEqual(left(request), [["replace_block", "b4", "Merci de votre aide."]], request);
    // The last sentence takes the space before it along, and the look of the others stays.
    const bold = { ...p("b1", ""), runs: [{ text: "Bring " }, { text: "your card", bold: true }, { text: ". The coat rack is full." }] };
    assert.deepEqual(withoutTopic([bold], "Remove the part about the coat rack")[0].op.block.runs, [{ text: "Bring " }, { text: "your card", bold: true }, { text: "." }]);
  });
  it("needs every word of the subject, and an order that names one", () => {
    for (const request of ["Remove the part about the coat shop", "Remove the coat rack", "Shorten the part about the coat rack", "Add a part about the coat rack", "Remove the last paragraph", "Remove everything about it"]) assert.deepEqual(left(request), [], request);
  });
  it("is done by code only when a small model changed nothing, and never when a paragraph was picked", async () => {
    const ask = async (answer, more) => {
      const local = { profile: profileFor("Nanbeige4.3-3B.gguf"), countTokens: async (text) => text.length / 3, estimateMs: () => 1, generate: async ({ kind, messages }) => ({ text: kind === "choose" ? "2" : (answer ?? /<<<\n([^]*?)\n>>>/.exec(messages.at(-1).content)[1].replaceAll(" ", "\u00a0")), finish: "stop", usage: { prompt: 1, output: 1 } }) };
      const box = setup({ model: { ...saying(""), local: async () => local } });
      const { id } = box.start({ kind: "text", blocks });
      const { text } = await box.ask("Take out the part about the coat rack", { docId: id, ...(more ? { selection: { docId: id, ...more } } : {}) });
      return [text.includes("no change to propose"), box.docs.changeSets(id).flatMap((set) => set.changes.map(({ op }) => [op.op, op.blockId]))];
    };
    // The same words with another sort of space between them are no change.
    assert.deepEqual(await ask(null), [false, [["replace_block", "b2"], ["delete_block", "b3"]]]);
    assert.deepEqual(await ask("The library opens at nine."), [false, [["replace_block", "b2"]]]);
    assert.deepEqual(await ask(null, { text: TEXT[3], blockIds: ["b4"] }), [true, []]);
  });
});
