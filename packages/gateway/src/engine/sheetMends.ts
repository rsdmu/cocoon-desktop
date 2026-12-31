import { recalculate, toA1, type Cell } from "@cocoon/shared";
import { worked } from "./deckMend.js";
import { fold } from "./language.js";
import { HALF_OF_OTHERS, percentsIn, REDUCED, SUB } from "./sheetProof.js";
import { saysTotal } from "./sheetRows.js";
import { SHARES } from "./sheetSlips.js";
import { isEmpty, numbersIn } from "./sheets.js";
import type { Wrong } from "./sheetWork.js";

/** Formulas of a new sheet that calculate, and say something that nobody means. Each one here has a single right reading. */

const calculated = (rows: Cell[][]): Cell[][] => recalculate([{ id: "x", name: "x", charts: [], rows }])[0]!.rows;
const labelOf = (rows: Cell[][], r: number): string => fold(String(rows[r]?.[0]?.value ?? "")).trim();
const cellAt = (rows: Cell[][], ref: string): Cell | undefined => rows[Number(ref.slice(1)) - 1]?.[ref.charCodeAt(0) - 65];
const REF = /(?<![\w$!.:])[A-Z]\d{1,3}(?![\w(:])/g;
const TERMS = /^=\s*[A-Z]\d{1,3}(?:\s*[-+]\s*[A-Z]\d{1,3})+$/;
const termsOf = (formula: string): Array<{ sign: string; ref: string }> =>
  TERMS.test(formula) ? [...formula.replace("=", "+").matchAll(/([-+])\s*([A-Z]\d{1,3})/g)].map((m) => ({ sign: m[1]!, ref: m[2]! })) : [];
const RUN = /^=\s*SUM\(([A-Z])(\d{1,3}):\1(\d{1,3})\)$/;

/** « Budget 400 », the expenses, « Spent =SUM(B2:B5) », « Left =B2-B6 »: what is taken from the budget does not hold the budget. */
export function apartFromBudget(rows: Cell[][]): void {
  for (const cell of rows.flat()) {
    const [from, spent, more] = termsOf(cell.formula ?? "");
    const sum = spent && !more && spent.sign === "-" ? cellAt(rows, spent.ref) : undefined;
    const [, col, first, last] = RUN.exec(sum?.formula ?? "") ?? [];
    if (!sum || from!.ref !== `${col}${first}` || Number(last) <= Number(first)) continue;
    // « =SUM(B2:B4) » over the lines 3 to 5: it starts one too early, and ends one too early.
    const next = `${col}${Number(last) + 1}`;
    const early = spent!.ref === `${col}${Number(last) + 2}` && typeof cellAt(rows, next)?.value === "number";
    sum.formula = `=SUM(${col}${Number(first) + 1}:${early ? next : `${col}${last}`})`;
  }
}

const WHOLE = /^\W*(?:grand total|totals?|totaux|total general)\b/;
/** What is paid before the end: it may be in the total or not. */
const PAID = /\b(?:deposit|paid|payment|credit|refund|acompte|depot|avoir|paye|paiement|verse\w*|rembours\w*)\b/;

/** « Subtotal », « Tax », « Total =SUM(D) »: the total holds the subtotal once, and the lines above it not a second time. `waiting`: cells that may still get their figure. `left`: those that will not, and stand in the total all the same. */
export function wholeTotals(rows: Cell[][], waiting: ReadonlySet<string>, left: ReadonlySet<string>): void {
  const shown = calculated(rows);
  rows.forEach((row, r) => row.forEach((cell, c) => {
    const [, , first, last] = RUN.exec(cell.formula ?? "") ?? [];
    if (!c || !first || Number(last) !== r || !WHOLE.test(labelOf(rows, r))) return;
    const isThere = (l: number): boolean => !isEmpty(rows[l]![c]) || left.has(toA1(l, c));
    const subs = rows.flatMap((_, s) => (s > 0 && s < r && SUB.test(labelOf(rows, s)) && isThere(s) ? [s] : []));
    const [sub] = subs;
    const between = Array.from({ length: r - (sub ?? r) - 1 }, (_, i) => sub! + 1 + i).filter(isThere);
    if (rows.some((_, l) => l < r && (waiting.has(toA1(l, c)) || (left.has(toA1(l, c)) && REDUCED.test(labelOf(rows, l)))))) return;
    if (subs.length !== 1 || !between.length || between.some((l) => PAID.test(labelOf(rows, l)) || saysTotal(labelOf(rows, l), true))) return;
    // « After discount =D4-D5 » is the amount that goes on.
    const base = [...between].reverse().find((l) => termsOf(rows[l]![c]!.formula ?? "").length) ?? sub!;
    const after = between.filter((l) => l > base);
    const taken = (l: number): boolean => REDUCED.test(labelOf(rows, l)) && Number(shown[l]![c]!.value) > 0;
    const plain = !after.some((l) => taken(l) || rows[l]![c]!.format === "percent");
    if (!after.length) cell.formula = `=${toA1(base, c)}`;
    else cell.formula = plain ? `=SUM(${toA1(base, c)}:${toA1(r - 1, c)})` : `=${toA1(base, c)}${after.map((l) => `${taken(l) ? "-" : "+"}${toA1(l, c)}`).join("")}`;
  }));
}

const isRate = (rows: Cell[][], c: number): boolean => /%|\bpercent|\bpourcent/.test(fold(String(rows[0]?.[c]?.value ?? "")));
/** The columns of plain numbers that are percentages: their title says so, or the request gives them all as such. */
function percentColumns(rows: Cell[][], words: string): Set<number> {
  const only = new Set(percentsIn(words));
  for (const n of numbersIn(fold(words).replace(/\d+(?:[.,]\d+)?\s?(?:%|percent|per cent|pour ?cent)/g, " "))) only.delete(n);
  return new Set((rows[0] ?? []).flatMap((_, c) => {
    const numbers = rows.slice(1).flatMap((row) => (c && typeof row[c]?.value === "number" && row[c]!.format === undefined ? [row[c]!.value as number] : [])).filter(Boolean);
    return numbers.length && numbers.every((n) => n >= 1) && (isRate(rows, c) || numbers.every((n) => only.has(n))) ? [c] : [];
  }));
}

/**
 * « 836-12% » and « 500*40 » where 40 is under « % »: a percentage is a part of the amount. Two of them
 * taken from one amount can be read in two ways, and that formula is given back.
 */
export function ofTheAmount(rows: Cell[][], words: string): string[] {
  const plain = percentColumns(rows, words);
  const shown = calculated(rows);
  const isPlain = (ref: string): boolean => plain.has(ref.charCodeAt(0) - 65) && cellAt(rows, ref)?.format === undefined && typeof cellAt(shown, ref)?.value === "number";
  const unclear: string[] = [];
  rows.forEach((row, r) => row.forEach((cell, c) => {
    const { formula } = cell;
    if (!formula || plain.has(c) || isRate(rows, c)) return;
    const part = (ref: string): string => (isPlain(ref) ? `${ref}/100` : ref);
    const isPart = (ref: string): boolean => isPlain(ref) || (cellAt(rows, ref)?.format === "percent" && !cellAt(rows, ref)?.formula);
    const [base, ...rest] = termsOf(formula);
    const parts = rest.filter(({ ref }) => isPart(ref));
    if (base && parts.length && base.sign === "+" && !isPart(base.ref) && cellAt(shown, base.ref)?.format !== "percent") {
      if (parts.length < rest.length || (parts.length > 1 && parts.some(({ sign }) => sign === "-"))) unclear.push(toA1(r, c));
      else cell.formula = `=${base.ref}${parts.map(({ sign, ref }) => `${sign}${base.ref}*${part(ref)}`).join("")}`;
      return;
    }
    // A mark of 80 % at a weight of 40 % is no amount.
    const read = formula.match(REF) ?? [];
    const rates = new Set(read.filter((ref) => isPart(ref) || cellAt(shown, ref)?.format === "percent"));
    if (rates.size === 1 && /[*]|1\s*[-+]/.test(formula) && !/(?<![\d.])100(?![\d.])|%|"/.test(formula)) cell.formula = formula.replace(REF, part);
  }));
  return unclear;
}

const TIMES = /\b(?:(double|twice|deux fois)|(triple|three times|thrice|trois fois))\b/;
/** The amount of « (96+10)/4*2 », before it is shared. */
const SHARED = /^=\s*(\([^()]*\)|[\d.]+)\s*\/\s*[\d(]/;

/**
 * « =240/5-15 » and four times « =240/5 »: parts that do not add up to what is shared. « Tim pays double » is put
 * right, since one share more says it all. For the others nobody can say who pays the difference: they are given back.
 */
export function sharesOff(rows: Cell[][], words: string): Wrong[] {
  const said = fold(words);
  if (!SHARES.test(said)) return [];
  const [given, percents] = [numbersIn(words), percentsIn(words)];
  const shown = calculated(rows);
  const end = rows.findIndex((_, r) => r > 0 && saysTotal(labelOf(rows, r), true));
  const people = rows.map((_, r) => r).slice(1, end < 0 ? undefined : end).filter((r) => rows[r]!.some((cell) => !isEmpty(cell)));
  return (rows[0] ?? []).flatMap((_, c): Wrong[] => {
    const formulas = people.map((r) => rows[r]![c]?.formula ?? "");
    const pots = new Set(formulas.map((formula) => (/[A-Z]/.test(formula) ? "" : SHARED.exec(formula)?.[1] ?? "")));
    const [pot = ""] = pots;
    const [first = 0, ...others] = people.map((r) => Number(shown[r]![c]?.value));
    const amount = worked(`=${pot.replace(/[()]/g, "")}+0`);
    if (!c || people.length < 2 || pots.size !== 1 || !pot || amount === null || others.every((part) => part === first)) return [];
    const sum = others.reduce((a, b) => a + b, first);
    const fair = (whole: number): boolean => Math.abs(sum - whole) < 0.02;
    const wholes = [...given].filter((n) => new RegExp(`(?<![\\d.])${String(n).replace(".", "\\.")}(?![\\d.])`).test(pot));
    if (!wholes.length || [amount, ...wholes].some((whole) => fair(whole) || percents.some((p) => fair(whole * (1 + p / 100)) || fair(whole * (1 - p / 100))))) return [];
    const summed = end > 0 && Boolean(rows[end]![c]?.formula);
    if (!summed && !formulas.every((formula) => formula.includes(`/${people.length}`))) return [];
    const [, twice, thrice] = TIMES.exec(said) ?? [];
    const times = twice || HALF_OF_OTHERS.test(said) ? 2 : thrice ? 3 : 0;
    const low = Math.min(first, ...others);
    const more = [first, ...others].map((part) => Math.abs(part - low * times) < 1e-6);
    if (times && more.every((is, i) => is || Math.abs([first, ...others][i]! - low) < 1e-6)) {
      const [many, few] = [more.filter((is) => !is).length, more.filter(Boolean).length];
      people.forEach((r, i) => { rows[r]![c]!.formula = `=${pot}/(${many}+${few}*${times})${more[i] ? `*${times}` : ""}`; });
      return [];
    }
    return people.map((r, i) => ({ ref: toA1(r, c), formula: formulas[i]!, error: `${Number(sum.toFixed(2))} ≠ ${amount}` }));
  });
}

const WAITS = /^=IF\((?:[A-Z]\d+=""|COUNT\([^()]*\)<\d+),"",(.*)\)$/;

/** The formulas as they are when nothing is missing. */
export const unwaited = (rows: Cell[][]): Cell[][] => rows.map((row) => row.map((cell) => {
  const plain = WAITS.exec(cell.formula ?? "")?.[1];
  return plain ? { ...cell, formula: `=${plain}` } : cell;
}));

/**
 * What is worked out from a cell that was left empty stays empty until that cell is filled in: 150 less a share that is not
 * there is not 150, and the total of a bill with a share missing looks whole. An amount that only the person knows, the food
 * of a budget, holds back no total: they add one after the other.
 */
export function waitingFor(rows: Cell[][], open: readonly string[], words: string): void {
  const isShared = SHARES.test(fold(words));
  const isWorkedOut = (ref: string): boolean => isShared || (rows[Number(ref.slice(1)) - 1] ?? []).some((cell, c) => c > 0 && c !== ref.charCodeAt(0) - 65 && !isEmpty(cell));
  const waits = new Set(open.filter((ref) => isEmpty(cellAt(rows, ref))));
  for (let before = -1; before !== waits.size;) {
    before = waits.size;
    rows.forEach((row, r) => row.forEach((cell, c) => {
      const ref = toA1(r, c);
      if (!cell.formula || waits.has(ref) || cell.formula.includes('"')) return;
      const [, col, first, last] = RUN.exec(cell.formula) ?? [];
      const read = col ? Array.from({ length: Number(last) - Number(first) + 1 }, (_, i) => `${col}${Number(first) + i}`) : (cell.formula.replaceAll("$", "").match(REF) ?? []);
      const missing = read.filter((one) => waits.has(one) && (!col || cellAt(rows, one)?.formula || isWorkedOut(one)));
      // All that it adds up is still to come: it shows nothing, not 0, until one of them is there.
      const none = Boolean(col) && !missing.length && read.some((one) => waits.has(one)) && read.every((one) => isEmpty(cellAt(rows, one)));
      if (none) cell.formula = `=IF(COUNT(${col}${first}:${col}${last})<1,"",${cell.formula.slice(1)})`;
      if (none) waits.add(ref);
      if (!missing.length) return;
      const all = read.filter((one) => waits.has(one) || typeof cellAt(rows, one)?.value === "number" || cellAt(rows, one)?.formula).length;
      cell.formula = `=IF(${col && missing.length > 1 ? `COUNT(${col}${first}:${col}${last})<${all}` : `${missing[0]}=""`},"",${cell.formula.slice(1)})`;
      waits.add(ref);
    }));
  }
}
