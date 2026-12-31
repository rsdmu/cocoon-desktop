#!/usr/bin/env node
/**
 * Measures the whole of Cocoon on cases, size by size, with and without the trained file, and writes one table.
 *
 *   npm run measure -- --cases <file.jsonl> [--cases …] --out <folder>
 *       [--sizes small,medium,large] [--trained off,on] [--tasks email,sheet] [--limit <cases>] [--timeout <seconds>]
 *       [--models <folder>]   where the files of the models are, when they are not where this folder looks for them
 *
 * A case: { id, task, target: "en"|"fr", ui: "en"|"fr", turns: [requests] } and, when it needs them,
 *   passages: [text] (attached as one file, named by `file`), files: [paths beside the cases], doc: { kind, title, subject?, paragraphs } (open already),
 *   earlier: [[requests of another day]], checks: [what must be there].
 * What was answered is not asked again: the same command goes on after a stop, and once all is there it only writes the table.
 * One folder holds the answers of one commit, one computer, one model and one trained file, to cases that did not change: else it is refused.
 * Grades of people go into <folder>/<size>/grades.json: { "<id>": { "usable": true, "preferred": 1 | 0 | -1 } }.
 * Cases and answers are private: they stay outside the repository.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { openCocoon } from "./measure/cocoon.mjs";
import { markOf } from "./measure/score.mjs";
import { tableOf } from "./measure/table.mjs";

/** As it is on the disk: links followed, and the capitals it really has. What is not there yet hangs from the folder that is. */
const real = (file) => (fs.existsSync(file) ? fs.realpathSync.native(file) : path.join(real(path.dirname(file)), path.basename(file)));
const REPO = real(path.resolve(import.meta.dirname, ".."));
const SIZES = ["small", "medium", "large"];

const jsonl = (file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)) : []);
const json = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null);
const inside = (file) => !path.relative(REPO, file).startsWith("..") && !path.isAbsolute(path.relative(REPO, file));

function wanted() {
  const { values } = parseArgs({
    options: {
      cases: { type: "string", multiple: true }, out: { type: "string" }, sizes: { type: "string", default: SIZES.join() }, trained: { type: "string", default: "off,on" },
      tasks: { type: "string" }, limit: { type: "string" }, timeout: { type: "string", default: "600" }, model: { type: "string", default: "local" }, models: { type: "string" },
    },
  });
  if (!values.cases || !values.out) throw new Error("Say where the cases are and where the answers go: --cases <file.jsonl> --out <folder>");
  const sizes = values.sizes.split(","), trained = values.trained.split(",");
  if (sizes.some((one) => !SIZES.includes(one))) throw new Error(`--sizes: ${SIZES.join(", ")}`);
  if (trained.some((one) => !["off", "on"].includes(one))) throw new Error("--trained: off, on");
  const cases = values.cases.map((file) => fs.realpathSync.native(file)), out = real(path.resolve(values.out));
  if (cases.some((file) => /independent-test/i.test(file))) throw new Error("The sealed tests are not read here.");
  if (cases.some((file) => /confirming|fresh/i.test(file)) && process.env.CONFIRM !== "yes") throw new Error("These cases are kept for the last word. CONFIRM=yes opens them, never to tune.");
  if ([...cases, out].some(inside)) throw new Error("Cases and answers stay outside the repository.");
  return { ...values, sizes, trained, cases, out, tasks: values.tasks?.split(","), limit: Number(values.limit ?? Infinity), timeoutMs: Number(values.timeout) * 1000 };
}

/** One of each kind in turn, so that a run cut short stays balanced. */
function casesOf({ cases, tasks, limit }) {
  const all = cases.flatMap((file) => jsonl(file).map((item) => ({ ...item, folder: path.dirname(file) }))).filter((item) => !tasks || tasks.includes(item.task));
  if (new Set(all.map((item) => item.id)).size < all.length) throw new Error("Two cases have the same id.");
  const met = {};
  const turn = new Map(all.map((item) => [item, (met[item.task + item.target] = (met[item.task + item.target] ?? 0) + 1)]));
  const items = all.sort((a, b) => turn.get(a) - turn.get(b)).slice(0, limit);
  if (!items.length) throw new Error("No case is left to ask.");
  return items;
}

const hashOf = (...parts) => parts.reduce((hash, part) => hash.update(part), createHash("sha256")).digest("hex").slice(0, 12);
/** What Cocoon is given of a case. How it is graded may change afterwards. */
const askedIn = ({ ui, turns, passages, file, files = [], doc, earlier, folder }) =>
  hashOf(JSON.stringify([ui, turns, passages, file, files, doc, earlier]), ...files.map((one) => fs.readFileSync(path.resolve(folder, one))));

const PIECE = 1 << 20;
/** A file by its name, its length and 64 pieces spread over it: another training changes them all, and gigabytes are not read. */
function nameOf(file) {
  const { size } = fs.statSync(file), open = fs.openSync(file, "r"), pieces = [];
  try {
    for (let i = 0; i < 64; i += 1) {
      const piece = Buffer.alloc(Math.min(PIECE, size));
      fs.readSync(open, piece, 0, piece.length, Math.floor(((size - piece.length) * i) / 63));
      pieces.push(piece);
    }
  } finally {
    fs.closeSync(open);
  }
  return `${path.basename(file)} (${hashOf(String(size), ...pieces)})`;
}

/** Why this size cannot be measured here, or null: its engine is then ready. The engine itself says whether it holds the trained file. */
async function missing(cocoon, { size, trained, model }) {
  if (model !== "local") return trained ? "the scripted assistant has no trained file" : null;
  if ((await cocoon.status()).activeTier !== size) return "its files are not on this computer";
  const { error } = await cocoon.warmUp();
  const engine = await cocoon.engine();
  if (!engine) return `its engine did not start. ${error ?? ""}`.trim();
  if (Boolean(engine.training) === trained) return null;
  return trained ? "no trained file for it on this computer" : "its trained file cannot be put off";
}

const ANOTHER = "Take a new folder, or the answers of two measures would stand in one table.";
async function measure(run, items, { model, models, timeoutMs }) {
  const { folder, size, trained } = run;
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, "rows.jsonl"), about = path.join(folder, "about.json");
  const have = new Map(jsonl(file).map((row) => [row.id, row.asked]));
  const changed = items.find((item) => have.has(item.id) && have.get(item.id) !== askedIn(item));
  if (changed) throw new Error(`${run.name}: the case « ${changed.id} » is not the one that was answered. ${ANOTHER}`);
  const left = items.filter((item) => !have.has(item.id));
  if (!left.length) return;
  // With the trained file: the one that is installed, or the one of COCOON_TUNING_PATH. Without: none, whatever is there.
  const cocoon = await openCocoon({ repo: REPO, model, models, timeoutMs, log: path.join(folder, "cocoon.log"), env: { COCOON_TIER: size, ...(!trained && { COCOON_TUNING_PATH: "" }) } });
  try {
    const started = performance.now();
    const skipped = await missing(cocoon, { size, trained, model });
    if (skipped) {
      // The answers of another day stay, with what was said of them.
      if (!have.size) fs.writeFileSync(about, JSON.stringify({ skipped }));
      return console.log(`${run.name}: ${skipped}`);
    }
    const openedMs = Math.round(performance.now() - started), engine = await cocoon.engine();
    const of = {
      model: engine ? nameOf(engine.model) : model, training: engine?.training ? nameOf(engine.training) : "none",
      computer: `${os.cpus()[0]?.model.trim()}, ${Math.round(os.totalmem() / 2 ** 30)} GB, ${os.type()} ${os.arch()}`,
      commit: execFileSync("git", ["describe", "--always", "--dirty", "--exclude=*"], { cwd: REPO, encoding: "utf8" }).trim(),
    };
    const before = have.size ? (json(about)?.of ?? {}) : of;
    const other = Object.keys(of).find((key) => of[key] !== before[key]);
    if (other) throw new Error(`${run.name}: the ${other} is « ${of[other]} », and « ${before[other]} » gave the answers that are there. ${ANOTHER}`);
    if (!have.size) fs.writeFileSync(about, JSON.stringify({ openedMs, day: new Date().toISOString().slice(0, 10), of, speed: engine ? await cocoon.speed() : null }, null, 2));
    for (const [n, item] of left.entries()) {
      const turns = await cocoon.ask(item);
      const row = { id: item.id, asked: askedIn(item), family: item.family, task: item.task, target: item.target, turns, mb: (await cocoon.engine())?.mb, load: Math.round(os.loadavg()[0]), mark: markOf(item, turns) };
      fs.appendFileSync(file, `${JSON.stringify(row)}\n`);
      console.log(`${run.name} ${n + 1}/${left.length} ${item.task} ${item.target} ${turns.map((turn) => `${turn.status} ${turn.first}/${turn.ms} ms`).join(", ")}`);
    }
  } finally {
    await cocoon.close();
  }
}

process.umask(0o077);
const options = wanted();
const items = casesOf(options);
const byId = new Map(items.map((item) => [item.id, item]));
const runs = options.sizes.flatMap((size) => options.trained.map((one) => {
  const name = one === "on" ? `${size}-trained` : size;
  return { name, size, trained: one === "on", folder: path.join(options.out, name) };
}));
for (const run of runs) await measure(run, items, options);

const table = tableOf(runs.map(({ name, folder }) => {
  const grades = json(path.join(folder, "grades.json")) ?? {};
  // The marks of code are made again: its rules may have become better since the answer.
  const rows = jsonl(path.join(folder, "rows.jsonl")).filter((row) => byId.has(row.id)).map((row) => ({ ...row, mark: markOf(byId.get(row.id), row.turns), grade: grades[row.id] }));
  return { name, rows, about: json(path.join(folder, "about.json")) };
}));
fs.writeFileSync(path.join(options.out, "table.md"), table);
console.log(`\n${table}`);
