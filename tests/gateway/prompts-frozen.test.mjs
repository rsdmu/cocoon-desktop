// The prompts are frozen: the two models are trained on them word for word. A difference here is a change of what
// the models are asked. When it is wanted, and before training only: node tests/gateway/_prompts.mjs write
import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, it } from "node:test";
import { FAMILIES, FROZEN, prints, render } from "./_prompts.mjs";

const frozen = JSON.parse(fs.readFileSync(FROZEN, "utf8"));
const skip = process.platform === "win32" && "the stand-in server is a script";

/** Each takes half a minute: made once. */
const made = new Map();
const plainly = (family) => made.get(family) ?? made.set(family, render(family)).get(family);

describe("what the models are sent", { skip }, () => {
  for (const family of Object.keys(FAMILIES)) {
    it(`the ${family} size gets the same requests, word for word`, async () => {
      const now = await prints(family, plainly(family));
      const changed = Object.keys({ ...frozen[family].talks, ...now.talks }).filter((name) => frozen[family].talks[name] !== now.talks[name]);
      assert.deepEqual(changed, [], `compare with: node tests/gateway/_prompts.mjs show ${family}`);
      assert.deepEqual(now.server, frozen[family].server);
    });
  }
  for (const [family, atOnce, opening] of [["medium", "none", "<|message_model|> <|content_text|>"], ["large", "low", '" to" "=user" <|message|>']]) it(`a tuned ${family} model is sent the same words: a text is written at once, a sheet, slides and the notes of a meeting as before`, async () => {
    const [plain, tuned] = [await plainly(family), await render(family, { tuned: true })];
    const words = ({ sent }) => sent.map(([title, bodies]) => [title, bodies.map(({ messages }) => messages)]);
    assert.deepEqual(words(tuned), words(plain));
    const isWork = ([title]) => /sheet|slides|notes/.test(title);
    assert.deepEqual(tuned.sent.filter(isWork), plain.sent.filter(isWork));
    const texts = tuned.sent.filter((one) => !isWork(one)).flatMap(([, bodies]) => bodies);
    assert.deepEqual([...new Set(texts.map((body) => body.reasoning_effort))], [atOnce]);
    // Both think at every effort: the answer is opened for them.
    assert.ok(texts.every(({ grammar }) => grammar.startsWith(`root ::= ${opening} answer`)));
  });
  it("the runtime that turns them into tokens stays the one they were checked with", () => {
    const { llamaCppRuntime } = JSON.parse(fs.readFileSync(new URL("../../docs/MANIFESTS.json", import.meta.url), "utf8"));
    assert.equal(llamaCppRuntime.release, "b13755");
  });
});
