import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { profileFor } from "../../packages/harness/dist/index.js";
import { cite, device, letter, saying, setup } from "./_box.mjs";
import { load } from "./_dist.mjs";

const { needsReading, isAbout } = await load("gateway/engine/filesBefore.js");

const PLAN = "The project begins in March.\n\nThe budget is 5000 dollars.";
const file = (name) => ({ kind: "file", path: `/ok/${name}`, name });
const lastRead = (model) => model.calls.at(-1).messages.at(-1).content;

/** The large model: it leans to « file » by `p` when it is asked, and writes « Fine. » after. */
const leaning = (p, name = "Muse-Glimmer-1.5-30B.gguf") => {
  const asked = [];
  const generate = async ({ messages }) => {
    asked.push(messages.at(-1).content);
    if (p === null) throw new Error("refused");
    return { text: "It is fine.", finish: "stop", usage: { prompt: 9, output: 9 }, probs: [{ top: [{ token: "file", p }, { token: "other", p: 1 - p }] }] };
  };
  return { ...saying("Fine."), asked, local: async () => ({ profile: profileFor(name), generate, countTokens: async (text) => Math.ceil(text.length / 4), estimateMs: () => 1 }) };
};

describe("files attached before in the conversation", () => {
  it("a second question is still about the file of the first", async () => {
    const model = saying("It begins in March [1].");
    const box = setup({ model, texts: { "/ok/plan.txt": PLAN, "/ok/other.txt": "The roof is green." } });
    await box.ask("When does the project begin?", { attachments: [file("plan.txt")] });
    const second = await box.ask("And how much is the budget?");
    assert.match(lastRead(model), /budget is 5000 dollars/);
    assert.equal(second.citations[0].fileName, "plan.txt");
    // A new file is read alone; after it, both are there.
    await box.ask("What colour is the roof?", { attachments: [file("other.txt")] });
    assert.doesNotMatch(lastRead(model), /5000/);
    await box.ask("Which of the two speaks of money?");
    assert.match(lastRead(model), /roof is green[\s\S]*5000 dollars/);
  });

  it("each once, the last five, and only those that came before the question", async () => {
    const names = ["a", "b", "c", "d", "e", "f"];
    const model = saying("Yes.");
    const box = setup({ model, texts: Object.fromEntries(names.map((n) => [`/ok/${n}.txt`, `The word is ${n.repeat(4)}.`])) });
    const read = () => names.filter((n) => lastRead(model).includes(n.repeat(4)));
    const attach = (...some) => ({ attachments: some.map((n) => file(`${n}.txt`)) });
    await box.ask("What is the word?", attach("a"));
    const early = await box.ask("Are you certain?");
    await box.ask("What is the word?", attach("b", "c"));
    await box.ask("What is the word?", attach("a"));
    const again = await box.ask("Are you certain?");
    assert.deepEqual(read(), ["a", "b", "c"]);
    assert.equal(again.steps.filter((one) => one.kind === "read").length, 3);
    box.engine.retry(early.id, device);
    await box.ended(early.id);
    assert.deepEqual(read(), ["a"]);
    await box.ask("What is the word?", attach("d", "e", "f"));
    assert.equal((await box.ask("Are you certain?")).steps.filter((one) => one.kind === "read").length, 5);
  });

  it("a file that is gone is said when the request is about it, and stops nothing else", async () => {
    const model = saying("Fine.");
    const box = setup({ model, texts: { "/ok/plan.txt": PLAN } });
    await box.ask("When does the project begin?", { attachments: [file("plan.txt")] });
    box.files.extract = async () => { throw new Error("gone"); };
    const about = await box.ask("And what does it cost?");
    assert.equal(about.steps[0].status, "failed");
    assert.match(about.text, /plan\.txt/);
    assert.equal(model.calls.length, 1, "nothing is made up instead");
    const other = await box.ask("How do I spell « rink »?");
    assert.equal(other.text, "Fine.");
  });

  it("a file open on the left is what is spoken of, not those of before", async () => {
    const model = saying("It begins in March.");
    const box = setup({ model, texts: { "/ok/plan.txt": PLAN } });
    await box.ask("How much is the budget?", { attachments: [file("plan.txt")] });
    const doc = box.docs.fromWord({ sessionId: box.session.id, title: "Letter.docx", content: letter });
    await box.ask("What does the budget say?", { docId: doc.id });
    assert.doesNotMatch(lastRead(model), /5000/);
    await box.ask("What does the budget say?", { docId: box.start(letter).id });
    assert.match(lastRead(model), /5000/, "a draft made here comes with the files of before");
  });

  it("a search in the folders is not held by a file of before", async () => {
    const model = saying("The rent is 900 dollars.");
    const box = setup({ model, texts: { "/ok/plan.txt": PLAN }, found: [cite("lease.txt", "p. 1", "The rent is 900 dollars.")] });
    await box.ask("How much is the budget?", { attachments: [file("plan.txt")] });
    await box.ask("How much is the rent?", { shortcut: "documents" });
    assert.match(lastRead(model), /900/);
    assert.doesNotMatch(lastRead(model), /5000/);
  });

  it("a phone never reads by itself a file of the computer", async () => {
    const model = saying("Yes.");
    const box = setup({ model, texts: { "/ok/plan.txt": PLAN } });
    await box.ask("How much is it?", { attachments: [file("plan.txt")] });
    const phone = { id: "ph", kind: "phone", scope: { sessionId: box.session.id, docId: null, canEdit: true, canApprove: false } };
    const { assistant } = box.engine.send(box.session.id, { text: "How much is it?" }, phone);
    await box.ended(assistant.id);
    assert.doesNotMatch(lastRead(model), /5000/);
  });

  it("the large model says whether the request is about them, from the message before and what is closest in them", async () => {
    const long = ["GARDEN CLUB", ...Array.from({ length: 80 }, (_, i) => `Plot ${i + 1} was dug by the members in spring.`), "The tap is closed in November."].join("\n\n");
    for (const [p, reads] of [[0.9, true], [0.3, true], [0.1, false]]) {
      const model = leaning(p);
      const box = setup({ model, texts: { "/ok/club.txt": long } });
      await box.ask("Who dug the plots?", { attachments: [file("club.txt")] });
      assert.equal(model.asked.length, 0, "the file comes with the question");
      await box.ask("Is the tap running in November?");
      const shown = model.asked[0].split("\n\n").at(-1);
      assert.match(shown, /^File: “club\.txt[\s\S]*The tap is closed in November\.[\s\S]*”\nMessage before: “Who dug the plots\?”\nNew message: “Is the tap running in November\?”\nAnswer with file or other:$/);
      assert.ok(shown.length < 1500, `${shown.length}`);
      assert.equal(/tap is closed/.test(lastRead(model)), reads, `p = ${p}`);
    }
  });

  it("the model is not asked for thanks, nor when it cannot tell; when the question fails, words decide", async () => {
    for (const [p, name, words, times, reads] of [[0.9, "Muse-Glimmer-1.5-30B.gguf", "Thanks a lot!", 0, false], [0.1, "Inkling-2-Mini", "And the budget?", 0, true], [null, "Muse-Glimmer-1.5-30B.gguf", "And the budget?", 1, true], [null, "Muse-Glimmer-1.5-30B.gguf", "What rhymes with orange?", 1, false], [0.9, "Muse-Glimmer-1.5-30B.gguf", "How do I spell « rink »?", 0, false]]) {
      const model = leaning(p, name);
      const box = setup({ model, texts: { "/ok/plan.txt": PLAN } });
      await box.ask("When does the project begin?", { attachments: [file("plan.txt")] });
      const before = model.asked.length;
      const said = await box.ask(words);
      assert.equal(model.asked.slice(before).filter((one) => one.includes("file or other")).length, times, `${name} ${words}`);
      assert.equal(said.steps.some((one) => one.kind === "read"), reads, `${name} ${words}`);
    }
  });

  it("with a tool, the answer may speak of what the tool finds", async () => {
    const model = saying("Fine.");
    const box = setup({ model, tools: [{ pluginId: "bank", name: "rate", description: "The rate of the day", readOnly: true, inputSchema: { properties: {} } }] });
    await box.ask("What is the rate today?");
    assert.doesNotMatch(model.calls.at(-1).system, /do not speak of files/);
  });

  it("in the harness too, a request that has nothing to do with the last one begins anew", async () => {
    const model = leaning(0.9, "Inkling-2-Mini");
    const open = () => {
      const box = setup({ model, texts: { "/ok/plan.txt": PLAN } });
      return async (words, more) => {
        const from = model.asked.length;
        await box.ask(words, more);
        return model.asked.slice(from).join("\n");
      };
    };
    const asked = open();
    await asked("When does the project begin?", { attachments: [file("plan.txt")] });
    for (const words of ["Thank you!", "How do I spell « rink »?", "Translate « good evening » into Spanish"]) assert.doesNotMatch(await asked(words), /5000|project begin/, words);
    assert.match(await asked("And the budget?"), /5000/);
    // Without any file, the question of before is not asked a second time.
    const plain = open();
    assert.match(await plain("How many cups are in a litre?"), /litre/);
    assert.doesNotMatch(await plain("Translate « good evening » into Spanish"), /litre/);
  });

  it("a translation asked after a question about a file is of the words given, or of the answer above", async () => {
    const cocoon = { ...saying("It begins in March."), local: async () => ({ profile: { family: "inkling" }, generate: async () => { throw new Error("not the harness"); } }) };
    const large = leaning(0.9);
    for (const [model, request, last] of [
      [cocoon, "Translate « good evening » into Spanish", "Request: Translate « good evening » into Spanish"],
      [cocoon, "Traduis « bonsoir » en espagnol", "Demande: Traduis « bonsoir » en espagnol"],
      [cocoon, "Now in Spanish", "Request: Translate your last answer into Spanish. Write only the translation."],
      [large, "Now in Spanish", "Request: Translate your last answer into Spanish. Write only the translation."],
    ]) {
      const box = setup({ model, texts: { "/ok/plan.txt": PLAN } });
      await box.ask("When does the project begin?", { attachments: [file("plan.txt")] });
      const said = await box.ask(request);
      assert.equal(lastRead(model), last, request);
      assert.match(model.calls.at(-1).system, /(?:Only the text that is asked for in Spanish is in Spanish\.|Seul le texte demandé en espagnol est en espagnol\.)[\s\S]*(?:do not speak of files|ne parlez ni de fichiers)/, request);
      assert.equal(said.steps.some((one) => one.kind === "read"), false, request);
    }
    // Of the file itself, the file is read.
    const box = setup({ model: cocoon, texts: { "/ok/plan.txt": PLAN } });
    await box.ask("When does the project begin?", { attachments: [file("plan.txt")] });
    await box.ask("Translate the lines on the budget into Spanish");
    assert.match(lastRead(cocoon), /5000 dollars[\s\S]*Request: Translate the lines on the budget into Spanish/);
  });

  it("without a file, the answer is not asked to speak of files", async () => {
    const model = saying("Fine.");
    const box = setup({ model, texts: { "/ok/plan.txt": PLAN } });
    const system = () => model.calls.at(-1).system;
    await box.ask("What rhymes with orange?");
    assert.match(system(), /do not speak of files/);
    await box.ask("When does the project begin?", { attachments: [file("plan.txt")] });
    assert.match(system(), /After each fact taken from the data/);
    await box.ask("What rhymes with orange?");
    assert.match(system(), /do not speak of files/);
    assert.equal(model.calls.at(-1).messages.at(-3).content, "When does the project begin?\n[Attached: plan.txt]", "the model knows where its answer came from");
  });

  it("questions on an attached CSV skip the 4-row prose harness and keep the CSV on conversational follow-ups", async () => {
    const csv = "Player,Boxes,Paid\nA,10,45\nB,12,0\nC,8,36\nD,6,0\nE,9,40.5";
    let harnessCalls = 0;
    const model = {
      ...saying("B sold the most boxes."),
      local: async () => ({
        profile: profileFor("Inkling-2-Mini-GSQ-RCO-Q2_K_XL.gguf"),
        generate: async () => { harnessCalls += 1; throw new Error("should not call prose harness on CSV"); },
        countTokens: async (text) => Math.ceil(text.length / 4),
        estimateMs: () => 1,
      }),
    };
    const box = setup({ model, texts: { "/ok/boxes.csv": csv } });
    await box.ask("Who sold the most boxes?", { attachments: [file("boxes.csv")] });
    assert.equal(harnessCalls, 0, "CSV question must bypass prose docqa harness");
    assert.match(lastRead(model), /E,9,40\.5/);

    const second = await box.ask("ok and who hasn't paid anything yet, how much is that together?");
    assert.equal(harnessCalls, 0, "CSV follow-up must bypass prose docqa harness");
    assert.equal(second.steps.some((one) => one.kind === "read"), true, "conversational follow-up must re-read attached CSV");
    assert.match(lastRead(model), /E,9,40\.5/);

    assert.equal(isAbout("Ok pis si j'ajoute le stationnement, je réclame combien en tout?", "kilometrage.csv\nDate | Motif | Km | Stationnement", null), true);
    assert.equal(isAbout("ok, write an email to my sister", "kilometrage.csv\nDate | Motif | Km | Stationnement", null), false);
  });
});
