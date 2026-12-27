// The memory in a request to the model: where it stands, and what it changes of the checks.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { budget, letter, p, saying, setup } from "./_box.mjs";

const LINES = ["I work on Tuesdays", "The parking costs 14 $"];
const large = (...answers) => ({ ...saying(...answers), local: async () => ({ countTokens: async (text) => text.length / 4, profile: { family: "qwen4", memoryTokens: 250 } }) });
const told = (lines = LINES) => {
  const asked = [];
  return { asked, about: (input) => (asked.push(input), lines) };
};
async function sent(request, { memory = told(), content, answers = ["Fine."], model = large(...answers), ...more } = {}) {
  const box = setup({ model, memory, ...more });
  if (content) box.start(content);
  const message = await box.ask(request);
  return { box, message, calls: model.calls, system: model.calls[0]?.system ?? "" };
}

describe("the memory in a request", () => {
  it("is one block after what is always said, and before the form that is asked", async () => {
    const { system } = await sent("Write an email to the team about the picnic");
    assert.match(system, /Told by the person in earlier conversations[^\n]*\n- I work on Tuesdays\n- The parking costs 14 \$\nWrite only the email\./);
    const french = await sent("Écris un courriel à l’équipe pour le pique-nique");
    assert.match(french.system, /Dit par la personne dans d’autres conversations/);
  });
  it("is asked for with the request, its conversation and who asks", async () => {
    const memory = told();
    const { box } = await sent("What should I plant in May?", { memory });
    assert.deepEqual(memory.asked.map(({ request, sessionId, device }) => [request, sessionId, device.kind]), [["What should I plant in May?", box.session.id, "desktop"]]);
  });
  it("changes no word of a request when it is empty or absent", async () => {
    for (const request of ["What should I plant in May?", "Write an email to the team about the picnic"]) {
      const without = await sent(request, { memory: null });
      const empty = await sent(request, { memory: told([]) });
      assert.deepEqual(empty.calls, without.calls);
      assert.doesNotMatch(empty.system, /earlier conversations/);
    }
  });
  it("stays out of a translation and of the cells of a sheet", async () => {
    for (const [request, content] of [["Translate this into French", letter], ["Add a column with the difference", budget]]) {
      const { calls } = await sent(request, { content });
      assert.ok(calls.length > 0);
      for (const { system } of calls) assert.doesNotMatch(system, /earlier conversations|autres conversations/, request);
    }
  });
  it("a model that cannot count gets what the smallest one gets", async () => {
    const long = Array.from({ length: 8 }, (_, i) => `${i} ${"word ".repeat(24)}`);
    const { system } = await sent("What should I plant in May?", { memory: told(long), model: saying("Fine.") });
    assert.equal(system.match(/^- \d word/gm).length, 3);
  });
  it("a figure of the memory is a figure that the person gave, and not in a translation", async () => {
    const content = { kind: "text", blocks: [p("b1", "Dear guests,"), p("b2", "Please come early. The hall opens at noon.")] };
    const changed = ["Dear guests,\n\nPlease come early. The hall opens at noon. Parking costs 14 $."];
    const named = async (memory, request = "Make it friendlier") => (await sent(request, { content, answers: changed, memory })).message.text;
    assert.doesNotMatch(await named(told()), /14/);
    assert.match(await named(null), /14/);
    assert.match(await named(told(), "Translate this into French"), /14/);
  });
});
