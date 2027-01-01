// The command that measures: the whole of Cocoon with the scripted assistant or a stand-in engine, never a model.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { textOf } from "../../scripts/measure/cocoon.mjs";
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
    assert.equal(figures("2026-04-11").has("d4-11"), true);
    assert.equal(figures("Aug 1 and Jan 4").has("d8-1"), true);
    assert.equal(figures("Aug 1 and Jan 4").has("d1-4"), true);
    // Rejects impossible calendar dates and decimal hours parsed as French clock times.
    assert.equal(figures("Janvier 70,5 et October 33.5%").has("d1-70"), false);
    assert.equal(figures("Janvier 70,5 et October 33.5%").has("d10-33"), false);
    assert.equal(figures("7.75 h and 34.25 h").has("t75:0"), false);
    assert.equal(figures("7.75 h and 34.25 h").has("n7.75"), true);
    assert.equal(figures("3:30 to 9 p.m.").has("t15:30"), true);
    assert.equal(figures("10 to 1 p.m.").has("t10:0"), true);
    assert.equal(figures("10 to 1 p.m.").has("t13:0"), true);
    assert.equal(figures("Janvier 12 %").has("d1-12"), false);
    assert.equal(figures("Mardi 9 au jeudi 11 juin 2026").has("d6-9"), true);
    assert.equal(figures("2026-04-04,226,118,3501.50", { csv: true }).has("n226"), true);
    assert.equal(figures("2026-04-04,226,118,3501.50", { csv: true }).has("n3501.5"), true);
    assert.equal(figures("30,025 and 30,000").has("n30025"), true);
    assert.equal(figures("4 to 10 janvier 2027").has("d1-4"), true);
  });
  it("strips meta-counts safely without loopholes, enforcing slide caps and per-turn validity", () => {
    const slides = { passages: ["Budget 80%"], turns: ["Make slides"], checks: ["5 slides at most", "Shows 80% and 40% (one decimal is fine)"], target: "en", task: "slides" };
    assert.equal(score(slides, "## Results\n- Notes from committee\n- 79.9% and 39.5% for you and the team.").ok, true);
    // Rejects wrong monetary amounts, non-thousand scaling, and blown slide caps.
    const money = { passages: ["Cost $7.80 and $2,500"], turns: ["Quote"], checks: ["$7.80 and $2,500"], target: "en", task: "email" };
    assert.equal(score(money, "The cost for you and the team is $7.76 and 2.5 hours.").ok, false);
    assert.equal(score(slides, "## 1\n## 2\n## 3\n## 4\n## 5\n## 6\n79.9% and 39.5% for you and the team.").ok, false);
    // Preserves French thousands after 'so' and checks empty Turn 2.
    const fr = { passages: ["3 850 $"], turns: ["Fais"], checks: ["so 3 850 $ short"], target: "fr", task: "slides" };
    assert.equal(score(fr, "Le déficit pour vous et le groupe est de 3 850 $.").ok, true);
    const qa = { passages: ["67,100 people"], turns: ["Q1", "Q2"], checks: ["67,100 people", "34 boxes"], target: "en", task: "sheet" };
    const turn = (chat) => ({ chat, doc: null, status: "done" });
    assert.equal(markOf(qa, [turn("First answer: 34 boxes."), turn("Second answer: 67.1 thousand people.")]).ok, true);
    assert.equal(markOf(qa, [turn("First answer: 34 boxes and 67,100 people."), turn("")]).ok, false);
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

describe("what is printed of a document", () => {
  it("is what the screen says, in its language", () => {
    const email = { kind: "email", email: { to: ["ana@example.org"], cc: [], subject: "Réunion", blocks: [{ id: "b", type: "paragraph", author: "cocoon", runs: [{ text: "Bonjour," }] }] } };
    assert.equal(textOf(email, "fr"), "À : ana@example.org\nObjet : Réunion\n\nBonjour,");
    assert.equal(textOf(email, "en"), "To: ana@example.org\nSubject: Réunion\n\nBonjour,");
    const row = [
      { value: "Pain" }, { value: 0.486075949367, format: "percent", formula: "=B2/B5" }, { value: 1250.5, format: "currency" }, { value: 1 / 3, format: "number", formula: "=1/3" },
      { value: 2.123456789012 }, { value: null, error: "#DIV/0!", formula: "=1/0" }, null,
    ];
    const sheet = { kind: "sheet", sheets: [{ id: "s", name: "Budget", rows: [row] }] };
    assert.equal(textOf(sheet, "fr"), "Budget\nPain | 48,61 % {=B2/B5} | 1 250,50 $ | 0,33 {=1/3} | 2,123456789 | #DIV/0! {=1/0} | ");
    assert.equal(textOf(sheet, "en"), "Budget\nPain | 48.61% {=B2/B5} | $1,250.50 | 0.33 {=1/3} | 2.123456789 | #DIV/0! {=1/0} | ");
    const block = (type, text, more = {}) => ({ id: text, type, author: "cocoon", runs: [{ text }], ...more });
    const text = { kind: "text", blocks: [
      block("heading", "Trip", { level: 2 }), block("list_item", "Pay", { ordered: true, indent: 0 }), block("list_item", "by card", { ordered: false, indent: 1 }), block("list_item", "Pack", { ordered: true, indent: 0 }),
      { id: "t", type: "table", author: "cocoon", headers: ["Year", "Books"], rows: [["2022", "31"]] }, block("list_item", "Go", { ordered: true, indent: 0 }),
    ] };
    assert.equal(textOf(text, "en"), "## Trip\n\n1. Pay\n  - by card\n2. Pack\n\n| Year | Books |\n| --- | --- |\n| 2022 | 31 |\n\n1. Go");
  });
});

describe("the table", () => {
  const row = (id, target, first, grade) => ({ id, task: "email", target, turns: [{ first, ms: first + 1000, status: "done" }], mark: { ok: id !== "x3" }, mb: 900, grade });
  const failed = (id) => ({ id, task: "email", target: "en", turns: [{ first: null, ms: 200, status: "failed" }], mark: { ok: false, runtime: "fail" } });
  const about = { openedMs: 3000, day: "2026-12-28", of: { model: "m.gguf (1a)", training: "t.gguf (2b)", computer: "P, 16 GB, Linux x64", commit: "abc1234" }, speed: { reads: 90, writes: 4.4 } };
  const lineOf = (rows) => tableOf([{ name: "medium", about, rows }]).split("\n").find((line) => /English/.test(line));

  it("counts what was read by people, and marks what is under the bar", () => {
    const rows = [...Array.from({ length: 9 }, (_, i) => row(`e${i}`, "en", 1000, { usable: true, preferred: i % 2 ? 0 : -1 })), row("e9", "en", 11_000, { usable: false, preferred: 1 }), row("x3", "fr", 2000)];
    const text = tableOf([{ name: "medium", about, rows }, { name: "large", about: { skipped: "its files are not on this computer" }, rows: [] }]);
    assert.match(text, /\| email \| English \| 10 \| 90 % of 10 \| 50 % of 10 \| 10 of 10 \| 1\.0 s \| \*\*11\.0 s\*\* \| 2\.0 s \|/);
    assert.match(text, /\| email \| French \| 1 \| – \| – \| 0 of 1 \|/);
    assert.match(text, /\| All \| English \| 10 \|/);
    assert.match(text, /reads 90 tokens a second, writes \*\*4\.4\*\* · engine 900 MB at most/);
    assert.match(text, /P, 16 GB, Linux x64 · model m\.gguf \(1a\) · training t\.gguf \(2b\) · commit abc1234/);
    assert.match(text, /## large\n\nNot measured: its files are not on this computer/);
  });
  it("counts an answer that did not come against Cocoon, once people have read the others", () => {
    const good = Array.from({ length: 9 }, (_, i) => row(`e${i}`, "en", 9000, { usable: true, preferred: 0 }));
    const three = ["f1", "f2", "f3"].map(failed);
    assert.equal(lineOf([...good, ...three]), "| email | English | 12 | **75 % of 12** | 75 % of 12 | 9 of 12 | 9.0 s | **none** | 10.0 s |");
    assert.equal(lineOf([...good.map(({ grade, ...rest }) => rest), ...three]), "| email | English | 12 | – | – | 9 of 12 | 9.0 s | **none** | 10.0 s |");
    assert.equal(lineOf(three), "| email | English | 3 | – | – | 0 of 3 | **none** | **none** | **none** |");
    const late = { ...failed("g"), grade: { usable: true, preferred: 1 } };
    assert.match(lineOf([late]), /\| \*\*0 % of 1\*\* \| \*\*0 % of 1\*\* \|/);
  });
  it("asks more of a language than of one task, and never rounds up to the bar", () => {
    const rows = Array.from({ length: 200 }, (_, i) => row(`e${i}`, "en", 1000, { usable: i < 179 }));
    const [task, all] = tableOf([{ name: "medium", about, rows }]).split("\n").filter((line) => /English/.test(line));
    assert.match(task, /\| 89 % of 200 \|/);
    assert.match(all, /\| \*\*89 % of 200\*\* \|/);
    assert.match(lineOf(rows.slice(0, 100).map((one, i) => ({ ...one, grade: { usable: i < 57 } }))), /57 % of 100/);
    assert.match(lineOf(rows.slice(0, 100).map((one, i) => ({ ...one, grade: { usable: i < 80 } }))), /\| 80 % of 100 \|/);
  });
  it("gives a value that was measured", () => {
    assert.deepEqual([at([3, 1, 2, 10], 0.5), at([3, 1, 2, 10], 0.95), at([7], 0.95)], [2, 10, 7]);
  });
});

describe("the command", { timeout: 400_000 }, () => {
  it("asks each case once, goes on where it stopped, and takes the grades in", () => {
    const file = cases("known/cases.jsonl", snack,
      { id: "b", task: "docqa", target: "en", ui: "en", turns: ["When is the meeting?"], files: ["note.txt"] },
      { id: "c", task: "email", target: "fr", ui: "fr", turns: ["Écris un courriel à l’équipe pour dire que la réunion est reportée.", "Plus court."], passages: ["La réunion est reportée au 4 mars."] },
      { id: "d", task: "rewrite", target: "en", ui: "en", turns: ["Make it shorter", "What is this about?"], doc: { kind: "text", title: "Note", paragraphs: ["We will meet again on Monday to go over everything once more."] } });
    write("known/note.txt", "The meeting is on March 4 at 2:30 p.m.");
    const args = ["--cases", file, "--out", path.join(root, "out"), "--sizes", "medium", "--model", "scripted"];
    // The first look at the programs takes six seconds, as on a PC: more than Cocoon keeps a connection that says nothing.
    const slow = path.dirname(write("slow/ps", `#!/bin/sh\n[ -e "$0.seen" ] || { : > "$0.seen"; sleep 6; }\nexec /bin/ps "$@"\n`));
    fs.chmodSync(path.join(slow, "ps"), 0o755);
    const some = run([...args, "--limit", "2"], process.platform === "win32" ? {} : { PATH: `${slow}${path.delimiter}${process.env.PATH}` });
    assert.equal(some.status, 0, some.stderr);
    assert.ok(process.platform === "win32" || fs.existsSync(path.join(slow, "ps.seen")));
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
    const other = { ...snack, checks: ["2:30 p.m."] };
    const refused = (name, item, words) => assert.match(run(["--cases", cases(name, item), ...args.slice(2)]).stderr, words);
    assert.equal(run(["--cases", cases("known/graded.jsonl", other), ...args.slice(2)]).status, 0, "graded otherwise, it is the same case");
    refused("known/changed.jsonl", { ...snack, passages: ["The meeting is on March 5."] }, /medium: the case « a » is not the one that was answered\. Take a new folder/);
    write("known/note.txt", "The meeting is on March 5.");
    assert.match(run(args).stderr, /the case « b » is not/);
    refused("known/more.jsonl", { ...snack, id: "new" }, /^$/);
    const kept = JSON.parse(fs.readFileSync(about, "utf8"));
    assert.deepEqual([kept.openedMs, kept.of.model, kept.of.training], [98_700, "scripted", "none"], "what was said of the first answers stays");
    fs.writeFileSync(about, JSON.stringify({ ...kept, of: { ...kept.of, commit: "0000000" } }));
    refused("known/later.jsonl", { ...snack, id: "later" }, /medium: the commit is « \w+(-dirty)? », and « 0000000 » gave the answers that are there\. Take a new folder/);
    assert.equal(rowsOf("out", "medium").length, 5);
    write("known/note.txt", "The meeting is on March 4 at 2:30 p.m.");
    const less = run([...args, "--tasks", "email"]);
    assert.match(less.stdout, /\| email \| French \| 1 \|/);
    assert.doesNotMatch(less.stdout, /docqa/);
  });

  it("refuses the sealed tests, cases kept for the last word, and answers inside the repository", () => {
    const known = cases("known/one.jsonl", snack);
    const refused = (file, out = path.join(root, "never"), env) => run(["--cases", file, "--out", out, "--model", "scripted", "--limit", "0", "--sizes", "medium"], env);
    fs.symlinkSync(cases("independent-test-v1/rows.jsonl", snack), path.join(root, "harmless.jsonl"));
    cases("Independent-TEST-2/rows.jsonl", snack);
    for (const file of ["independent-test-v1/rows.jsonl", "harmless.jsonl", "Independent-TEST-2/rows.jsonl"]) assert.match(refused(path.join(root, file), undefined, { CONFIRM: "yes" }).stderr, /sealed/);
    for (const kept of ["fresh-1.jsonl", "Confirming.jsonl"]) assert.match(refused(cases(kept, snack), undefined, { CONFIRM: "" }).stderr, /last word/);
    // On a disk that ignores capitals, both names are the repository.
    for (const folder of [repo, repo.toUpperCase()].filter((one) => fs.existsSync(one))) assert.match(refused(known, path.join(folder, "answers", "today")).stderr, /outside the repository/);
    assert.match(refused(known).stderr, /No case is left to ask/);
    assert.match(run(["--cases", known, "--out", path.join(root, "never"), "--tasks", "sheet"]).stderr, /No case is left to ask/);
    assert.match(refused(cases("twice.jsonl", snack, snack)).stderr, /same id/);
    assert.equal(fs.existsSync(path.join(root, "never")), false);
  });

  // A computer under 15.2 GB is refused, by the engine's own rule: some of the CI have 7.
  it("measures the engine, without and with a trained file, and says which size is not there", { skip: process.platform === "win32" || os.totalmem() < 15.2 * 2 ** 30 }, () => {
    const engine = write("bin/llama-server", `#!/usr/bin/env node
const value = (name) => process.argv[process.argv.indexOf(name) + 1];
require("node:fs").appendFileSync(__filename + ".log", require("node:fs").realpathSync(value("-m")) + "\\n");
setTimeout(() => process.exit(), 60_000);
require("node:http").createServer(async (req, res) => {
  let asked = "";
  for await (const part of req) asked += part;
  if (req.url === "/completion") return res.end(JSON.stringify({ timings: { prompt_per_second: 812.34, predicted_per_second: 4.04 } }));
  if (/garden/.test(asked)) return res.writeHead(500).end("{}");
  if (!req.url.endsWith("/chat/completions")) return res.end(JSON.stringify({ model_path: value("-m") }));
  res.writeHead(200, { "content-type": "text/event-stream" });
  res.end("data: " + JSON.stringify({ choices: [{ index: 0, delta: { content: "The meeting is on March 4. " + (/blue hall/.test(asked) ? "Blue hall. " : "") }, finish_reason: "stop" }] }) + "\\n\\ndata: [DONE]\\n\\n");
}).listen(Number(value("--port")), value("--host"));
`);
    fs.chmodSync(engine, 0o755);
    // Files of the right length with nothing in them: they take no room on the disk.
    const { medium } = JSON.parse(fs.readFileSync(path.join(repo, "manifests/models.v1.json"), "utf8")).tiers;
    const { files } = medium.variants.find((one) => one.id === medium.defaultVariantId);
    for (const { filename, sizeBytes } of files) fs.truncateSync(write(`models/${filename}`, ""), sizeBytes);
    const [first] = files;
    // What was said on another day is known to the case that has it, and to no other.
    const file = cases("known/engine.jsonl", { ...snack, earlier: [["Remember that the meeting is in the blue hall."]] }, { ...snack, id: "z" });
    const measured = (sizes, env, given = file) => run(["--cases", given, "--out", path.join(root, "engine"), "--sizes", sizes, "--models", path.join(root, "models")], { COCOON_LLAMA_SERVER_BIN: engine, ...env });
    const got = measured("medium,large", { COCOON_TUNING_PATH: write("trained one.gguf", "GGUF 1"), COCOON_MODEL_PATH: write("other.gguf", "GGUF") });
    assert.equal(got.status, 0, got.stderr);
    assert.match(got.stdout, /medium-trained 2\/2 /, got.stdout);
    for (const name of ["medium", "medium-trained"]) {
      const rows = rowsOf("engine", name);
      assert.ok(rows.every((row) => row.turns[0].status === "done" && row.mb > 0), JSON.stringify(rows));
      assert.deepEqual(rows.map((row) => /Blue/.test(row.turns[0].chat)), [true, false]);
      const about = JSON.parse(fs.readFileSync(path.join(root, "engine", name, "about.json"), "utf8"));
      assert.deepEqual(about.speed, { reads: 812.3, writes: 4 });
      assert.ok(about.of.model.startsWith(`${first.filename} (`), about.of.model);
      assert.match(about.of.training, name === "medium" ? /^none$/ : /^trained one\.gguf \(\w{12}\)$/);
    }
    assert.match(got.stdout, /· training trained one\.gguf \(\w{12}\) ·/);
    const more = cases("known/more-engine.jsonl", { ...snack, id: "y" });
    const table = () => fs.readFileSync(path.join(root, "engine/medium-trained/about.json"), "utf8");
    const asItWas = table();
    // The same name and the same length: only what is in it says that it is another training.
    assert.match(measured("medium", { COCOON_TUNING_PATH: write("trained one.gguf", "GGUF 2") }, more).stderr, /medium-trained: the training is « trained one\.gguf \(\w+\) », and « trained one\.gguf \(\w+\) » gave the answers/);
    // Not there today: the answers of another day stay in the table.
    const gone = measured("medium", { COCOON_TUNING_PATH: "" });
    assert.match(gone.stdout, /## medium-trained\n\nready in/);
    assert.match(measured("medium", { COCOON_TUNING_PATH: "" }, cases("known/y.jsonl", { ...snack, id: "v" }, { ...snack, id: "z" })).stdout, /medium-trained: no trained file for it on this computer[^]*## medium-trained\n\nready in/);
    assert.equal(table(), asItWas);
    const opened = [...new Set(fs.readFileSync(`${engine}.log`, "utf8").trim().split("\n"))];
    assert.ok(!opened.some((one) => one.endsWith("other.gguf")), "the model of COCOON_MODEL_PATH answers in place of no size");
    // A folder of models beside the repository, on the computer of a person who works on Cocoon, may hold a finer one of this size, and the others.
    if (!fs.existsSync(path.join(repo, "../data/models"))) {
      assert.deepEqual(opened, [fs.realpathSync(path.join(root, "models", first.filename))]);
      assert.match(got.stdout, /## large\n\nNot measured: its files are not on this computer/);
    }
    const without = run(["--cases", file, "--out", path.join(root, "without"), "--sizes", "medium", "--trained", "on", "--models", path.join(root, "models")], { COCOON_LLAMA_SERVER_BIN: engine, COCOON_TUNING_PATH: "" });
    assert.match(without.stdout, /Not measured: no trained file for it on this computer/);
    const broken = (bin, given) => run(["--cases", given, "--out", path.join(root, path.basename(bin)), "--sizes", "medium", "--trained", "off", "--models", path.join(root, "models")], { COCOON_LLAMA_SERVER_BIN: bin, COCOON_TUNING_PATH: "" });
    assert.equal(broken(engine, cases("known/garden.jsonl", { ...snack, turns: ["When is the garden open?"] })).status, 0);
    const [{ turns: [turn] }] = rowsOf("llama-server", "medium");
    assert.deepEqual([turn.status, turn.first], ["failed", null], "an answer that failed has no first words");
    const dead = write("bin/dead", "#!/usr/bin/env node\nprocess.exit(1);\n");
    fs.chmodSync(dead, 0o755);
    assert.match(broken(dead, file).stdout, /## medium\n\nNot measured: its engine did not start\. \S/);
    assert.equal(fs.existsSync(path.join(root, "models", first.filename)), true);
  });
});
