// The prompts are frozen: the three models are trained on them word for word. A difference here is a change of what
// the models are asked. When it is wanted, and before training only: node tests/gateway/_prompts.mjs write
import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, it } from "node:test";
import { FAMILIES, FROZEN, prints, render } from "./_prompts.mjs";

const frozen = JSON.parse(fs.readFileSync(FROZEN, "utf8"));
const skip = process.platform === "win32" && "the stand-in server is a script";

describe("what the models are sent", { skip }, () => {
  for (const family of Object.keys(FAMILIES)) {
    it(`the ${family} size gets the same requests, word for word`, async () => {
      const now = await prints(family);
      const changed = Object.keys({ ...frozen[family].talks, ...now.talks }).filter((name) => frozen[family].talks[name] !== now.talks[name]);
      assert.deepEqual(changed, [], `compare with: node tests/gateway/_prompts.mjs show ${family}`);
      assert.deepEqual(now.server, frozen[family].server);
    });
  }
  it("a tuned model answers without thinking first, as it was trained", async () => {
    const { sent } = await render("large", { tuned: true });
    assert.deepEqual([...new Set(sent.flatMap(([, bodies]) => bodies.map((body) => body.reasoning_effort)))], ["off"]);
  });
  it("the runtime that turns them into tokens stays the one they were checked with", () => {
    const { runtimeRelease } = JSON.parse(fs.readFileSync(new URL("../../packages/website/release-manifest.json", import.meta.url), "utf8"));
    assert.equal(runtimeRelease, "llama.cpp b13171");
  });
});
