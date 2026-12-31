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
  for (const family of Object.keys(FAMILIES)) it(`a trained ${family} model is sent the same requests, and thinks where the other one does`, async () => {
    assert.deepEqual((await render(family, { tuned: true })).sent, (await plainly(family)).sent);
  });
  it("the runtime that turns them into tokens stays the one they were checked with", () => {
    const { llamaCppRuntime } = JSON.parse(fs.readFileSync(new URL("../../docs/MANIFESTS.json", import.meta.url), "utf8"));
    assert.equal(llamaCppRuntime.release, "b13755");
  });
});
