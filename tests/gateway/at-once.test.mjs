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
    // In a process of its own: here, other tests have had the rules prepared already. The best of three, as a machine may be busy.
    const start = () => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", `
      const { decideJob } = await import(${at("gateway/dist/engine/intent.js")});
      const { understand } = await import(${at("harness/dist/index.js")});
      const took = ${JSON.stringify(requests)}.map((text) => {
        const from = process.cpuUsage();
        decideJob({ text, doc: null, attachments: [] });
        understand({ request: text, ui: "en", sources: [], today: "2026-12-24" });
        const { user, system } = process.cpuUsage(from);
        return Math.round((user + system) / 1000);
      });
      console.log(JSON.stringify(took));`], { encoding: "utf8" }));
    let took = start();
    assert.equal(took.length, requests.length);
    for (let i = 0; i < 2 && took.some((ms) => ms > 1000); i += 1) took = start().map((ms, at) => Math.min(ms, took[at]));
    assert.deepEqual(took.filter((ms) => ms > 1000), [], `${took.join(", ")} ms of processor time`);
  });
});
