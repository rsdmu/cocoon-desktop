import assert from "node:assert/strict";
import { it } from "node:test";
import { figures, score } from "../../packages/harness/bench/score.mjs";
import { summary } from "../../packages/harness/bench/compare.mjs";

it("reads figures alike in both languages", () => {
  assert.deepEqual(figures("March 4 at 2:30 p.m., $1,250.50"), figures("le 4 mars à 14 h 30, 1 250,50 $"));
});
it("finds what was lost and what was invented", () => {
  const item = { passages: ["The hall has 60 seats."], turns: ["Tell them"], checks: ["Mentions 60 seats"], target: "en", task: "email" };
  assert.equal(score(item, "The hall has 60 seats for you and the team.").ok, true);
  const bad = score(item, "The hall has 48 seats for you and the team.");
  assert.deepEqual([bad.lost, bad.invented], ["fail", "fail"]);
});
it("compares in pairs", () => {
  const arm = (ok) => ({ mark: { ok, words: 3 }, ms: 1, output: 1, calls: 1 });
  const rows = Array.from({ length: 6 }, (_, i) => ({ family: `f${i}`, raw: arm(false), harness: arm(true) }));
  const got = summary(rows, 100);
  assert.deepEqual([got.gains, got.losses, got.mcnemar], [6, 0, 0.03125]);
});
