import type { Both, Recipe, Shape, SourceInput, Task } from "../types.js";
import { fold } from "../understand/words.js";
import { joined, pick, step } from "./work.js";
import { NOTE, SAY } from "./words.js";

type Sheet = Extract<SourceInput, { kind: "sheet" }>["sheets"][number];
interface Cell { ref: string; formula: string }

const columnName = (index: number): string => (index < 26 ? "" : columnName(Math.floor(index / 26) - 1)) + String.fromCharCode(65 + (index % 26));
const columnIndex = (name: string): number => [...name].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

const numeric = (raw: string): boolean => /^[-(]?[$€]?\s?\d[\d\s\u00a0\u202f.,]*\s?[$€%]?\)?$/.test(raw.trim());

/** « Add the totals »: no model, one sum under each column of figures. */
function totals(sheet: Sheet, request: string): Cell[] {
  const text = fold(request);
  const fn = /\b(?:averages?|moyennes?)\b/.test(text) ? "AVERAGE" : /\b(?:totals?|totaux|sums?|sommes?)\b/.test(text) ? "SUM" : null;
  // « By category », « if », « of column C »: more than a line of totals.
  if (!fn || /\b(?:by|per|if|where|column|par|si|selon|colonne|percent\w*|pourcentage\w*)\b/.test(text)) return [];
  const rows = sheet.rows;
  const last = rows.findLastIndex((row) => row.some((cell) => cell.trim()));
  if (last < 1 || /^(?:sub|sous-)?total/.test(fold(rows[last]?.[0] ?? ""))) return [];
  const width = Math.max(...rows.map((row) => row.length));
  return Array.from({ length: width }, (_, c) => c).flatMap((c): Cell[] => {
    const cells = rows.slice(1, last + 1).map((row) => row[c] ?? "").filter((cell) => cell.trim());
    const header = fold(rows[0]?.[c] ?? "");
    const figures = cells.length > 0 && cells.every(numeric) && !/\b(?:year|annee|date|id|no|code|phone|telephone)\b/.test(header);
    const name = columnName(c);
    return figures ? [{ ref: `${name}${last + 2}`, formula: `=${fn}(${name}2:${name}${last + 1})` }] : [];
  });
}

const cells: Shape<Cell[]> = {
  grammar: 'root ::= "none" | line ("\\n" line){0,29}\nline ::= [A-Z]{1,2} [1-9] [0-9]{0,3} " =" [^\\n=]{2,120}',
  parse(text) {
    if (text.trim() === "none") return [];
    const found = text.trim().split("\n").map((line) => line.match(/^([A-Z]{1,2}[1-9]\d{0,3}) (=.{2,})$/));
    return found.every((m) => m) ? found.map((m) => ({ ref: m![1]!, formula: m![2]!.trim() })) : undefined;
  },
  maxTokens: 500,
};

const FUNCTIONS = new Set("SUM AVERAGE MIN MAX COUNT COUNTA COUNTIF COUNTIFS SUMIF SUMIFS AVERAGEIF IF IFERROR AND OR NOT ROUND ABS SUMPRODUCT TODAY YEAR MONTH DAY DATE LEFT RIGHT LEN TRIM CONCATENATE INDEX MATCH VLOOKUP".split(" "));

/** A formula stands only on cells of the sheet, known functions and figures the person gave. */
function sound(cell: Cell, sheet: Sheet, request: string): boolean {
  const body = cell.formula.slice(1);
  const bare = body.replace(/"[^"]*"/g, "");
  if ((bare.match(/\(/g) ?? []).length !== (bare.match(/\)/g) ?? []).length || /[^\w\s()+\-*/^%&<>=.,;:$]/.test(bare)) return false;
  if ([...bare.matchAll(/([A-Z]+)\s*\(/g)].some(([, name]) => !FUNCTIONS.has(name ?? ""))) return false;
  const width = Math.max(...sheet.rows.map((row) => row.length));
  const refs = [...bare.matchAll(/\$?([A-Z]{1,2})\$?(\d{1,4})\b/g)];
  // New columns and rows may lean on each other, one step outside what is filled.
  if (!refs.length || refs.some(([, col = "", row]) => columnIndex(col) > width + 1 || Number(row) > sheet.rows.length + 2 || `${col}${row}` === cell.ref)) return false;
  const given = new Set((request.match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => n.replace(",", ".")));
  const figures = bare.replace(/\$?[A-Z]{1,2}\$?\d{1,4}/g, "").match(/\d+(?:\.\d+)?/g) ?? [];
  const [, col = "", row = "0"] = cell.ref.match(/^([A-Z]+)(\d+)$/) ?? [];
  // A cell that holds something is never written over.
  if (sheet.rows[Number(row) - 1]?.[columnIndex(col)]?.trim()) return false;
  return figures.every((n) => given.has(n) || ["0", "1", "2", "12", "100"].includes(n) || given.has(String(Number(n) * 100)));
}

function drawn(sheet: Sheet): string {
  const width = Math.max(...sheet.rows.map((row) => row.length));
  const head = ["", ...Array.from({ length: width }, (_, c) => columnName(c))].join(" | ");
  const rows = sheet.rows.slice(0, 25).map((row, i) => [String(i + 1), ...row].join(" | "));
  return [head, ...rows].join("\n");
}

const promptFor = (sheet: Sheet, task: Task): string =>
  joined(
    drawn(sheet),
    task.out === "fr"
      ? `La dernière ligne remplie est la ligne ${sheet.rows.length}.\nDemande : ${task.input.request}\nÉcrivez une formule par ligne, dans des cellules vides, avec les noms de fonctions anglais. Si c’est impossible, écrivez none.\nExemple : D2 =B2*C2`
      : `The last filled row is row ${sheet.rows.length}.\nRequest: ${task.input.request}\nWrite one formula per line, in empty cells. If it cannot be done, write none.\nExample: D2 =B2*C2`,
  );

export const sheet: Recipe = {
  kinds: ["sheet"],
  async run(task, kit) {
    const all = task.input.sources.flatMap((s) => (s.kind === "sheet" ? s.sheets : [])).filter((s) => s.rows.length);
    const request = fold(task.input.request);
    const mine = all.find((s) => request.includes(fold(s.name))) ?? all[0];
    if (!mine) return { kind: "cells", cells: [], notes: [NOTE.noFormula] };
    const simple = totals(mine, task.input.request);
    const wanted = simple.length ? simple : ((await step(kit, SAY.formulas, () => pick(kit, task, "extract", promptFor(mine, task), cells))) ?? []);
    const kept = wanted.filter((cell) => sound(cell, mine, task.input.request));
    const notes: Both[] = !kept.length ? [NOTE.noFormula] : kept.length < wanted.length ? [NOTE.refused] : [];
    return { kind: "cells", cells: kept.map((cell) => ({ sheet: mine.name, ...cell })), notes };
  },
};
