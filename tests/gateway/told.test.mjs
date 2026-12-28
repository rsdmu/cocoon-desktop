// The memory in a request to the model: where it stands, and what it changes of the checks.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { profileFor } from "../../packages/harness/dist/model/profiles.js";
import { budget, letter, p, recalling, saying, setup } from "./_box.mjs";

const LINES = ["I work on Tuesdays", "The parking costs 14 $"];
const large = (...answers) => ({ ...saying(...answers), local: async () => ({ countTokens: async (text) => text.length / 4, profile: { family: "qwen4", memoryTokens: 250 } }) });
const told = (lines = LINES) => {
  const asked = [];
  return { asked, ...recalling((input) => (asked.push(input), lines)) };
};
async function sent(request, { memory = told(), content, answers = ["Fine."], model = large(...answers), ...more } = {}) {
  const box = setup({ model, memory, ...more });
  if (content) box.start(content);
  const message = await box.ask(request, more.with);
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
  it("stays out of a translation, of a correction and of a sheet, open or not", async () => {
    for (const [request, content] of [
      ["Translate this into French", letter], ["Translate into French: The hall opens at noon.", undefined], ["Traduis en anglais : La salle ouvre à midi.", undefined],
      ["Correct the spelling", letter], ["Correct this: the hall open at noon", undefined], ["Now in French", letter],
      ["Add a column with the difference", budget], ["Make a spreadsheet of the costs of the picnic: bread 12, juice 8", undefined],
    ]) {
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
  it("stays out of a sheet that the request does not name", async () => {
    const { calls } = await sent("The costs of the picnic: bread 12, juice 8", { with: { shortcut: "excel" } });
    assert.match(calls[0].system, /only one table in Markdown/);
    assert.doesNotMatch(calls[0].system, /earlier conversations/);
  });
  it("stays out of « now in French », and is there for what only names a language", async () => {
    const model = large("The hall opens at noon.", "La salle ouvre à midi.", "It opens at noon.");
    const { box, calls } = await sent("What time does a hall open?", { model });
    await box.ask("Now in French");
    await box.ask("Answer me in English");
    assert.deepEqual(calls.map(({ system }) => /earlier conversations|autres conversations/.test(system)), [true, false, true]);
  });
});

/** The harness of the two smaller models, with an answer for each kind of step. */
async function steps(request, answers, more = {}) {
  const asked = [];
  const model = {
    ...saying("Fine."),
    local: async () => ({
      profile: profileFor("nanbeige"), countTokens: async (text) => Math.ceil(text.length / 4), estimateMs: () => 1,
      generate: async ({ messages, kind }) => {
        asked.push({ kind, text: messages.map(({ content }) => content).join("\n") });
        const text = answers[kind]?.shift() ?? answers[kind === "rewrite" ? "write" : kind]?.at(-1) ?? "1";
        return { text, finish: "stop", usage: { prompt: 1, output: 1 } };
      },
    }),
  };
  const { message, box } = await sent(request, { model, ...more });
  return { asked, message, box };
}
const BLOCK = /earlier conversations/;

describe("the memory in the steps of the smaller models", () => {
  const beds = Array.from({ length: 60 }, (_, i) => `Bed ${i + 1} of the garden has room for ${i + 3} plants, and its gate opens at ${(i % 9) + 8} on the first day.`);
  const garden = { texts: { "/ok/garden.txt": ["The garden opens on Monday at 8.", ...beds].join("\n\n") } };
  const file = { attachments: [{ kind: "file", path: "/ok/garden.txt", name: "garden.txt" }] };

  it("is there where words are written, never where a passage is chosen or a point is taken", async () => {
    for (const [request, step] of [["When does the garden open?", "choose"], ["Summarize this file", "extract"]]) {
      const { asked } = await steps(request, { write: ["The garden opens on Monday at 8 [1]."], extract: ["I: opens on Monday"], choose: ["1"] }, { ...garden, with: file });
      assert.deepEqual([...new Set(asked.map(({ kind }) => kind))].sort(), [step, "write"], request);
      for (const { kind, text } of asked) assert.equal(BLOCK.test(text), kind === "write", `${request}: ${kind}`);
    }
  });
  it("counts as given, and never comes back as the source nor as what should stand there", async () => {
    const wrong = await steps("Write an email to the team about the picnic", { write: ["Hello,\n\nThe picnic is on Saturday.\n\nThank you,"], extract: ["Picnic"] });
    const mending = wrong.asked.filter(({ text }) => /To correct:/.test(text));
    assert.ok(mending.length > 0, "Saturday was given by nobody");
    for (const { text } of mending) assert.doesNotMatch(text, /Tuesday|parking/i);
    const memory = told([...LINES, "My landlord is Mr. Haddad"]);
    const right = await steps("Write an email to my landlord about the tap", { write: ["Dear Mr. Haddad,\n\nThe tap leaks. I work on Tuesdays.\n\nThank you,"], extract: ["Tap"] }, { memory });
    assert.ok(!right.asked.some(({ text }) => /To correct:[^]*(?:Tuesday|Haddad)/.test(text)));
  });
});
