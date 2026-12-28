// The command that measures: the whole of Cocoon with the scripted assistant or a stand-in engine, never a model.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { figures, markOf, score } from "../../scripts/measure/score.mjs";
import { at, tableOf } from "../../scripts/measure/table.mjs";

const repo = path.resolve(import.meta.dirname, "../..");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-measured-"));
after(() => fs.rmSync(root, { recursive: true, force: true }));

const write = (name, text) => {
  fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
  fs.writeFileSync(path.join(root, name), text);
  return path.join(root, name);
};
const cases = (name, ...items) => write(name, items.map((item) => JSON.stringify(item)).join("\n"));
const temporary = path.join(root, "temporary");
fs.mkdirSync(temporary);
const run = (args, env = {}) => spawnSync(process.execPath, [path.join(repo, "scripts/measure.mjs"), ...args], { encoding: "utf8", env: { ...process.env, TMPDIR: temporary, TEMP: temporary, TMP: temporary, ...env } });
const rowsOf = (...folder) => fs.readFileSync(path.join(root, ...folder, "rows.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
const snack = { id: "a", task: "docqa", target: "en", ui: "en", turns: ["When is the meeting?"], passages: ["The meeting is on March 4 at 2:30 p.m."], checks: ["March 4"] };

describe("what code says of an answer", () => {
  it("reads figures alike in both languages", () => {
    assert.deepEqual(figures("March 4 at 2:30 p.m., $1,250.50"), figures("le 4 mars à 14 h 30, 1 250,50 $"));
  });
  it("finds what was lost and what was invented, never what it cannot see", () => {
    const item = { passages: ["The hall has 60 seats."], turns: ["Tell them"], checks: ["Mentions 60 seats"], target: "en", task: "email" };
    assert.equal(score(item, "The hall has 60 seats for you and the team.").ok, true);
    const bad = score(item, "The hall has 48 seats for you and the team.");
    assert.deepEqual([bad.lost, bad.invented], ["fail", "fail"]);
    assert.equal(score({ ...item, files: ["plan.pdf"] }, "The hall has 60 seats, and 12 more for you and the team.").invented, "undecided");
    const known = { ...item, passages: [], doc: { paragraphs: ["Doors at 18:15"] }, earlier: [["Remember that Mona is in room 48"]] };
    assert.equal(score(known, "The hall has 60 seats for you, from 18:15 on. Ask in room 48.").invented, "pass");
  });
  it("lets a sheet work out new figures, and sees a broken formula", () => {
    const item = { passages: ["Bread 4, milk 9"], turns: ["Make a sheet"], target: "en", task: "sheet" };
    assert.equal(score(item, "Bread | 4\nMilk | 9\nTotal | 13 {=SUM(B1:B2)}").ok, true);
    assert.equal(score(item, "Bread | 4\nTotal | #REF! {=B9}").formulas, "fail");
  });
  it("reads the document rather than what is said about it, and an answer that did not come is a failure", () => {
    const item = { turns: ["Write to the team", "Shorter"], target: "en", task: "email" };
    const turn = (chat, doc, status = "done") => ({ chat, doc: doc && { text: doc }, status });
    assert.equal(markOf(item, [turn("I changed 48 words."), turn("I propose 12 changes.", "The hall is open to you and the team.")]).invented, "undecided");
    assert.equal(markOf(item, [turn("It seats 48 of you.")]).invented, "fail");
    assert.equal(markOf(item, [turn("", null, "timeout"), turn("The hall is open to you and the team.")]).runtime, "fail");
  });
});

describe("the table", () => {
  const row = (id, target, first, grade) => ({ id, task: "email", target, turns: [{ first, ms: first + 1000 }], mark: { ok: id !== "x3" }, mb: 900, grade });
  const about = { openedMs: 3000, day: "2026-12-28", commit: "abc1234", computer: { processor: "P", gb: 16, system: "Linux x64" }, speed: { reads: 90, writes: 4.4 } };

  it("counts what was read by people, and marks what is under the bar", () => {
    const rows = [...Array.from({ length: 9 }, (_, i) => row(`e${i}`, "en", 1000, { usable: true, preferred: i % 2 ? 0 : -1 })), row("e9", "en", 11_000, { usable: false, preferred: 1 }), row("x3", "fr", 2000)];
    const text = tableOf([{ name: "medium", about, rows }, { name: "large", about: { skipped: "its files are not on this computer" }, rows: [] }]);
    assert.match(text, /\| email \| English \| 10 \| 90 % of 10 \| 50 % of 10 \| 10 of 10 \| 1\.0 s \| \*\*11\.0 s\*\* \| 2\.0 s \|/);
    assert.match(text, /\| email \| French \| 1 \| – \| – \| 0 of 1 \|/);
    assert.match(text, /\| All \| English \| 10 \|/);
    assert.match(text, /reads 90 tokens a second, writes \*\*4\.4\*\* · engine 900 MB at most/);
    assert.match(text, /## large\n\nNot measured: its files are not on this computer/);
  });
  it("asks more of a language than of one task, and never rounds up to the bar", () => {
    const rows = Array.from({ length: 200 }, (_, i) => row(`e${i}`, "en", 1000, { usable: i < 179 }));
    const [task, all] = tableOf([{ name: "medium", about, rows }]).split("\n").filter((line) => /English/.test(line));
    assert.match(task, /\| 89 % of 200 \|/);
    assert.match(all, /\| \*\*89 % of 200\*\* \|/);
  });
  it("gives a value that was measured", () => {
    assert.deepEqual([at([3, 1, 2, 10], 0.5), at([3, 1, 2, 10], 0.95), at([7], 0.95)], [2, 10, 7]);
  });
});

describe("the command", { timeout: 180_000 }, () => {
  it("asks each case once, goes on where it stopped, and takes the grades in", () => {
    const file = cases("known/cases.jsonl", snack,
      { id: "b", task: "docqa", target: "en", ui: "en", turns: ["When is the meeting?"], files: ["note.txt"] },
      { id: "c", task: "email", target: "fr", ui: "fr", turns: ["Écris un courriel à l’équipe pour dire que la réunion est reportée.", "Plus court."], passages: ["La réunion est reportée au 4 mars."] },
      { id: "d", task: "rewrite", target: "en", ui: "en", turns: ["Make it shorter", "What is this about?"], doc: { kind: "text", title: "Note", paragraphs: ["We will meet again on Monday to go over everything once more."] } });
    write("known/note.txt", "The meeting is on March 4 at 2:30 p.m.");
    const args = ["--cases", file, "--out", path.join(root, "out"), "--sizes", "medium", "--model", "scripted"];
    const some = run([...args, "--limit", "2"]);
    assert.equal(some.status, 0, some.stderr);
    assert.deepEqual(rowsOf("out", "medium").map((row) => row.id), ["a", "c"], "one of each kind first");
    const all = run(args);
    assert.equal(all.status, 0, all.stderr);
    const rows = rowsOf("out", "medium");
    assert.deepEqual(rows.map((row) => row.id), ["a", "c", "d", "b"]);
    assert.ok(rows.every((row) => row.turns.every((turn) => turn.status === "done" && turn.first <= turn.ms)), JSON.stringify(rows));
    const by = Object.fromEntries(rows.map((row) => [row.id, row.turns]));
    assert.equal(by.c.length, 2);
    assert.equal(by.c[0].doc.kind, "email");
    assert.deepEqual(by.c.map((turn) => turn.steps.includes("read:done")), [true, false], "a file is attached to the first request only");
    assert.match(by.d[1].chat, /meet again on Monday/);
    assert.equal(by.d[1].doc, null, "a question leaves the open document as it was");
    assert.match(all.stdout, /## medium-trained\n\nNot measured/);
    assert.deepEqual(fs.readdirSync(temporary).filter((name) => name.startsWith("cocoon-measure-")), []);

    write("out/medium/grades.json", JSON.stringify({ a: { usable: true, preferred: 0 } }));
    const about = path.join(root, "out/medium/about.json");
    fs.writeFileSync(about, JSON.stringify({ ...JSON.parse(fs.readFileSync(about, "utf8")), openedMs: 98_700 }));
    const again = run(args);
    assert.equal(rowsOf("out", "medium").length, 4);
    assert.match(again.stdout, /ready in 98\.7 s/, "nothing is left to ask: Cocoon is not opened again");
    assert.match(again.stdout, /\| docqa \| English \| 2 \| 100 % of 1 \| 100 % of 1 \|/);
    assert.ok(again.stdout.trim().endsWith(fs.readFileSync(path.join(root, "out/table.md"), "utf8").trim()));
    const less = run([...args, "--tasks", "email"]);
    assert.match(less.stdout, /\| email \| French \| 1 \|/);
    assert.doesNotMatch(less.stdout, /docqa/);
  });

  it("refuses the sealed tests, cases kept for the last word, and answers inside the repository", () => {
    const known = cases("known/one.jsonl", snack);
    const refused = (file, out = path.join(root, "never"), env) => run(["--cases", file, "--out", out, "--model", "scripted", "--limit", "0", "--sizes", "medium"], env);
    fs.symlinkSync(cases("independent-test-v1/rows.jsonl", snack), path.join(root, "harmless.jsonl"));
    for (const file of ["independent-test-v1/rows.jsonl", "harmless.jsonl"]) assert.match(refused(path.join(root, file), undefined, { CONFIRM: "yes" }).stderr, /sealed/);
    const kept = cases("fresh-1.jsonl", snack);
    assert.match(refused(kept, undefined, { CONFIRM: "" }).stderr, /last word/);
    assert.match(refused(known, path.join(repo, "answers")).stderr, /outside the repository/);
    assert.match(refused(cases("twice.jsonl", snack, snack)).stderr, /same id/);
    assert.equal(fs.existsSync(path.join(root, "never")), false);
  });

  it("measures the engine, without and with a trained file, and says which size is not there", { skip: process.platform === "win32" }, () => {
    const engine = write("bin/llama-server", `#!/usr/bin/env node
const value = (name) => process.argv[process.argv.indexOf(name) + 1];
require("node:fs").appendFileSync(__filename + ".log", require("node:path").basename(value("-m")) + "\\n");
setTimeout(() => process.exit(), 60_000);
require("node:http").createServer(async (req, res) => {
  let asked = "";
  for await (const part of req) asked += part;
  if (req.url === "/completion") return res.end(JSON.stringify({ timings: { prompt_per_second: 812.34, predicted_per_second: 4.04 } }));
  if (!req.url.endsWith("/chat/completions")) return res.end(JSON.stringify({ model_path: value("-m") }));
  res.writeHead(200, { "content-type": "text/event-stream" });
  res.end("data: " + JSON.stringify({ choices: [{ index: 0, delta: { content: "The meeting is on March 4. " + (/blue hall/.test(asked) ? "Blue hall. " : "") }, finish_reason: "stop" }] }) + "\\n\\ndata: [DONE]\\n\\n");
}).listen(Number(value("--port")), value("--host"));
`);
    fs.chmodSync(engine, 0o755);
    // Files of the right length with nothing in them: they take no room on the disk.
    const { tiers } = JSON.parse(fs.readFileSync(path.join(repo, "manifests/models.v1.json"), "utf8"));
    for (const { files } of tiers.small.variants) for (const { filename, sizeBytes } of files) fs.truncateSync(write(`models/${filename}`, ""), sizeBytes);
    const [first] = tiers.small.variants[0].files;
    // What was said on another day is known to the case that has it, and to no other.
    const file = cases("known/engine.jsonl", { ...snack, earlier: [["Remember that the meeting is in the blue hall."]] }, { ...snack, id: "z" });
    const got = run(["--cases", file, "--out", path.join(root, "engine"), "--sizes", "small,medium", "--models", path.join(root, "models")], { COCOON_LLAMA_SERVER_BIN: engine, COCOON_TUNING_PATH: write("trained.gguf", "GGUF"), COCOON_MODEL_PATH: write("other.gguf", "GGUF") });
    assert.equal(got.status, 0, got.stderr);
    for (const name of ["small", "small-trained"]) {
      const rows = rowsOf("engine", name);
      assert.ok(rows.every((row) => row.turns[0].status === "done" && row.mb > 0), JSON.stringify(rows));
      assert.deepEqual(rows.map((row) => /Blue/.test(row.turns[0].chat)), [true, false]);
      const about = JSON.parse(fs.readFileSync(path.join(root, "engine", name, "about.json"), "utf8"));
      assert.deepEqual(about.speed, { reads: 812.3, writes: 4 });
    }
    assert.deepEqual([...new Set(fs.readFileSync(`${engine}.log`, "utf8").trim().split("\n"))].filter((name) => name === "other.gguf"), [], "the model of COCOON_MODEL_PATH answers in place of no size");
    // A folder of models beside the repository, on the computer of a person who works on Cocoon, may hold them.
    if (!fs.existsSync(path.join(repo, "../data/models"))) assert.match(got.stdout, /## medium\n\nNot measured: its files are not on this computer/);
    const without = run(["--cases", file, "--out", path.join(root, "without"), "--sizes", "small", "--trained", "on", "--models", path.join(root, "models")], { COCOON_LLAMA_SERVER_BIN: engine, COCOON_TUNING_PATH: "" });
    assert.match(without.stdout, /Not measured: no trained file for it on this computer/);
    assert.equal(fs.existsSync(path.join(root, "models", first.filename)), true);
  });
});
