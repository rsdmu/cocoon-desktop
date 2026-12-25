import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { repoRoot } from "./_dist.mjs";

/** The gateway does one thing at a time: while a request is read, every screen waits. */
describe("a request is read at once", () => {
  it("also the first ones after Cocoon starts, when each rule is prepared", () => {
    const requests = ["Tell Marie I am late", "Dis à Marie que je suis en retard", "Remind the parents to bring boots", "Rappelle aux parents d’apporter des bottes", "Write a letter to my landlord", "Résume ce document"];
    const at = (file) => JSON.stringify(pathToFileURL(path.join(repoRoot, "packages", file)).href);
    // In a process of its own: here, other tests have had the rules prepared already.
    const said = execFileSync(process.execPath, ["--input-type=module", "-e", `
      const { decideJob } = await import(${at("gateway/dist/engine/intent.js")});
      const { understand } = await import(${at("harness/dist/index.js")});
      const took = ${JSON.stringify(requests)}.map((text) => {
        const from = performance.now();
        decideJob({ text, doc: null, attachments: [] });
        understand({ request: text, ui: "en", sources: [], today: "2026-12-24" });
        return Math.round(performance.now() - from);
      });
      console.log(JSON.stringify(took));`], { encoding: "utf8" });
    const took = JSON.parse(said);
    assert.equal(took.length, requests.length);
    assert.deepEqual(took.filter((ms) => ms > 1000), [], `${said.trim()} ms`);
  });
});
