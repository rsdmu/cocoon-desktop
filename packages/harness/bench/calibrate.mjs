#!/usr/bin/env node
// How far the scorer agrees with the grades already given: node calibrate.mjs ROWS RUN GRADES [RUN GRADES …]
import fs from "node:fs";
import { score } from "./score.mjs";

const read = (file) => fs.readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line));
const [rows, ...rest] = process.argv.slice(2);
const items = new Map(read(rows).map((row) => [row.id, row]));
const table = { usable: { ok: 0, fail: 0 }, unusable: { ok: 0, fail: 0 } };
const flags = {};
for (let i = 0; i + 1 < rest.length; i += 2) {
  const runs = new Map(read(rest[i]).map((row) => [row.id, row]));
  for (const grade of read(rest[i + 1])) {
    const run = runs.get(grade.id);
    const mark = score(items.get(grade.id), run.turns.at(-1).output, run.failure);
    const side = grade.usable ? "usable" : "unusable";
    table[side][mark.ok ? "ok" : "fail"] += 1;
    for (const [name, value] of Object.entries(mark)) {
      if (value !== "fail") continue;
      flags[name] ??= { usable: 0, unusable: 0 };
      flags[name][side] += 1;
    }
  }
}
console.log(JSON.stringify({ table, flags }, null, 2));
