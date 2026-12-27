import type { A1Range } from "./address.js";
import type { Node } from "./parse.js";
import { FormulaError, type Value, asBoolean, asNumber, asText, binary, clean, compare, dateToDays, daysToDate, daysToTime, fail, finite, isDate, isTime, limitText, roundTo, settle, timeToDays } from "./values.js";

/** The functions of a sheet. To add one: a line in `FUNCTIONS`, its French name in `parse.ts`, a case in the tests. */

export class Area {
  constructor(readonly sheet: number, readonly range: A1Range) {}
}

export interface Machine {
  value(node: Node): Value;
  area(node: Node): Area | null;
  read(area: Area, row: number, col: number): Value;
  each(area: Area, visit: (v: Value, row: number, col: number) => void): void;
  /** The row of the formula being worked out, from 0. */
  row: number;
}

type Fn = (args: Node[], m: Machine) => Value;

/** What a sum takes from a cell: a number or an hour, not words. */
const amountOf = (v: Value): number | null => (typeof v === "number" ? v : typeof v === "string" ? timeToDays(v) : null);

function numbers(args: Node[], m: Machine): { list: number[]; dates: boolean; times: boolean } {
  const list: number[] = [];
  let dates = 0;
  let times = 0;
  for (const arg of args) {
    const area = m.area(arg);
    if (!area) {
      const v = m.value(arg);
      if (isDate(v)) dates += 1;
      if (isTime(v)) times += 1;
      list.push(asNumber(v));
      continue;
    }
    m.each(area, (v) => {
      if (v instanceof FormulaError) throw v;
      if (isTime(v)) times += 1;
      if (isDate(v)) dates += 1;
      const n = isDate(v) ? dateToDays(v) : amountOf(v);
      if (n !== null) list.push(n);
    });
  }
  return { list, dates: dates > 0 && dates === list.length, times: times > 0 && times === list.length };
}

function total(list: number[]): number {
  let sum = 0;
  let largest = 0;
  for (const n of list) {
    sum += n;
    largest = Math.max(largest, Math.abs(n), Math.abs(sum));
  }
  return finite(settle(sum, largest));
}

/** The first or the second, from the largest or the smallest. */
function nth(largest: boolean): Fn {
  return (args, m) => {
    const { list, dates, times } = numbers(args.slice(0, 1), m);
    const n = Math.ceil(asNumber(m.value(args[1]!)));
    if (n < 1 || n > list.length) fail("#NUM!");
    const found = list.sort((a, b) => (largest ? b - a : a - b))[n - 1]!;
    return dates ? daysToDate(found) : times ? daysToTime(found) : found;
  };
}

/** The place of a number among others: two equal ones have the same place. */
const rank: Fn = (args, m) => {
  const own = asNumber(m.value(args[0]!));
  const { list } = numbers([m.area(args[1]!) ? args[1]! : fail("#VALUE!")], m);
  const up = args[2] ? asBoolean(m.value(args[2])) : false;
  if (!list.some((n) => clean(n) === clean(own))) fail("#N/A");
  return 1 + list.filter((n) => (up ? clean(n) < clean(own) : clean(n) > clean(own))).length;
};

/** The result is a date, or an hour, when all it was made from were. */
function pick(choose: (list: number[]) => number): Fn {
  return (args, m) => {
    const { list, dates, times } = numbers(args, m);
    if (list.length === 0) return 0;
    const n = choose(list);
    return dates ? daysToDate(n) : times ? daysToTime(n) : n;
  };
}

function condition(v: Value): (cell: Value) => boolean {
  if (typeof v !== "string") return (cell) => !(cell instanceof FormulaError) && cell !== null && compare(cell, v) === 0;
  const m = /^(<>|<=|>=|=|<|>)?(.*)$/s.exec(v)!;
  const op = m[1] ?? "=";
  const text = m[2]!;
  const n = text.trim() === "" ? NaN : Number(text);
  const wanted: Value = Number.isFinite(n) ? n : text;
  if (op === "=" || op === "<>") {
    const equal = (cell: Value) =>
      typeof wanted === "number"
        ? (typeof cell === "number" || (typeof cell === "string" && cell.trim() !== "")) && clean(Number(cell)) === clean(wanted)
        : isTime(wanted) ? isTime(cell) && compare(cell, wanted) === 0
        : wanted === "" ? cell === null || cell === "" : typeof cell !== "number" && cell !== null && glob(asText(cell).toLowerCase(), wanted.toLowerCase());
    return (cell) => !(cell instanceof FormulaError) && equal(cell) === (op === "=");
  }
  return (cell) => {
    if (cell === null || cell instanceof FormulaError) return false;
    // « after 10:00 » is asked of hours, « after June 1 » of dates: words are neither.
    const comparable = typeof wanted === "number" ? typeof cell === "number" : isTime(wanted) ? isTime(cell) : isDate(wanted) ? isDate(cell) : typeof cell === "string";
    return comparable && binary(op, cell, wanted) === true;
  };
}

/** « * » any words, « ? » one letter. Never goes back further than the last star, so a hostile pattern stays cheap. */
function glob(text: string, pattern: string): boolean {
  let t = 0;
  let p = 0;
  let star = -1;
  let mark = 0;
  while (t < text.length) {
    if (pattern[p] === "*") {
      star = p++;
      mark = t;
    } else if (p < pattern.length && (pattern[p] === "?" || pattern[p] === text[t])) {
      p += 1;
      t += 1;
    } else if (star >= 0) {
      p = star + 1;
      t = ++mark;
    } else return false;
  }
  while (pattern[p] === "*") p += 1;
  return p === pattern.length;
}

function matching(args: Node[], m: Machine): number[] {
  const area = m.area(args[0]!) ?? fail("#VALUE!");
  const target = args[2] ? m.area(args[2]) ?? fail("#VALUE!") : area;
  const keep = condition(m.value(args[1]!));
  const list: number[] = [];
  m.each(area, (v, row, col) => {
    if (!keep(v)) return;
    const found = m.read(target, target.range.startRow + row, target.range.startCol + col);
    if (found instanceof FormulaError) throw found;
    const n = amountOf(found);
    if (n !== null) list.push(n);
  });
  return list;
}

/** SUMIFS and its family: the rows where every condition holds. Without `target`, how many they are. */
function matchingAll(args: Node[], m: Machine, target: Area | null): { list: number[]; count: number } {
  if (args.length % 2) fail("#VALUE!");
  const tests = Array.from({ length: args.length / 2 }, (_, i) => ({ area: m.area(args[2 * i]!) ?? fail("#VALUE!"), keep: condition(m.value(args[2 * i + 1]!)) }));
  const [first, ...others] = tests;
  const size = ({ range }: Area): string => `${range.endRow - range.startRow}:${range.endCol - range.startCol}`;
  if ([...others.map((t) => t.area), ...(target ? [target] : [])].some((area) => size(area) !== size(first!.area))) fail("#VALUE!");
  const beside = (area: Area, row: number, col: number): Value => m.read(area, area.range.startRow + row, area.range.startCol + col);
  const list: number[] = [];
  let count = 0;
  m.each(first!.area, (v, row, col) => {
    if (!first!.keep(v) || others.some((t) => !t.keep(beside(t.area, row, col)))) return;
    count += 1;
    const found = target ? beside(target, row, col) : null;
    if (found instanceof FormulaError) throw found;
    const n = amountOf(found);
    if (n !== null) list.push(n);
  });
  return { list, count };
}

const ifs = (end: (list: number[]) => number): Fn => (args, m) => end(matchingAll(args.slice(1), m, m.area(args[0]!) ?? fail("#VALUE!")).list);

/** The place, from 0, of a value in a row or a column, or -1. `wild`: « * » and « ? » stand for other letters. */
function placeOf(wanted: Value, area: Area, how: number, wild: boolean, m: Machine): number {
  const { startRow, endRow, startCol, endCol } = area.range;
  if (startRow !== endRow && startCol !== endCol) fail("#N/A");
  const pattern = wild && how === 0 && typeof wanted === "string" && /[*?]/.test(wanted) ? wanted.toLowerCase() : null;
  let found = -1;
  m.each(area, (v, row, col) => {
    if (v === null || v instanceof FormulaError || (typeof v !== typeof wanted && !((isDate(v) || isTime(v)) && typeof wanted === "number"))) return;
    const side = pattern !== null && typeof v === "string" ? (glob(v.toLowerCase(), pattern) ? 0 : 1) : compare(v, wanted);
    if (how === 0 ? found < 0 && side === 0 : how > 0 ? side <= 0 : side >= 0) found = Math.max(row, col);
  });
  return found;
}

function match(args: Node[], m: Machine): Value {
  const wanted = m.value(args[0]!);
  if (wanted instanceof FormulaError) throw wanted;
  const found = placeOf(wanted, m.area(args[1]!) ?? fail("#VALUE!"), args[2] ? asNumber(m.value(args[2])) : 1, true, m);
  return found < 0 ? fail("#N/A") : found + 1;
}

function index(args: Node[], m: Machine): Value {
  const area = m.area(args[0]!) ?? fail("#VALUE!");
  const { startRow, endRow, startCol, endCol } = area.range;
  let row = Math.trunc(asNumber(m.value(args[1]!)));
  let col = args[2] ? Math.trunc(asNumber(m.value(args[2]))) : 1;
  // In a single row, the one number given is the column.
  if (!args[2] && startRow === endRow) [row, col] = [1, row];
  if (row < 1 || col < 1 || startRow + row - 1 > endRow || startCol + col - 1 > endCol) fail("#REF!");
  return m.read(area, startRow + row - 1, startCol + col - 1);
}

/** Functions of one cell: on a range inside SUMPRODUCT, they are worked out row after row. */
const OF_ONE_CELL = new Set("IF IFS IFERROR ISBLANK ISNUMBER ISTEXT N NOT ABS ROUND ROUNDUP ROUNDDOWN INT MOD LEN LEFT RIGHT UPPER LOWER PROPER TRIM YEAR MONTH DAY WEEKDAY DATE".split(" "));

/** The value of an expression at one place of the ranges it holds: (A2:A9="x")*B2:B9, row after row. */
function cellwise(node: Node, m: Machine, row: number, col: number): Value {
  if (node.k === "call" && OF_ONE_CELL.has(node.name)) return m.value({ ...node, args: node.args.map((arg): Node => ({ k: "lit", v: cellwise(arg, m, row, col) })) });
  if (node.k === "bin") return binary(node.op, cellwise(node.a, m, row, col), cellwise(node.b, m, row, col));
  if (node.k === "neg") return -asNumber(cellwise(node.a, m, row, col));
  if (node.k === "pct") return asNumber(cellwise(node.a, m, row, col)) / 100;
  const area = m.area(node);
  if (!area) return m.value(node);
  const { startRow, endRow, startCol, endCol } = area.range;
  return m.read(area, startRow + (startRow === endRow ? 0 : row), startCol + (startCol === endCol ? 0 : col));
}

function areasIn(node: Node, m: Machine): Area[] {
  if (node.k === "bin") return [...areasIn(node.a, m), ...areasIn(node.b, m)];
  if (node.k === "neg" || node.k === "pct") return areasIn(node.a, m);
  if (node.k === "call" && OF_ONE_CELL.has(node.name)) return node.args.flatMap((arg) => areasIn(arg, m));
  const area = m.area(node);
  return area ? [area] : [];
}

const sumProduct: Fn = (args, m) => {
  const areas = args.flatMap((arg) => areasIn(arg, m)).filter(({ range }) => range.startRow !== range.endRow || range.startCol !== range.endCol);
  const size = ({ range }: Area): string => `${range.endRow - range.startRow}:${range.endCol - range.startCol}`;
  if (areas.some((area) => size(area) !== size(areas[0]!))) fail("#VALUE!");
  const list: number[] = [];
  const add = (row: number, col: number): void => {
    let product = 1;
    for (const arg of args) {
      const v = cellwise(arg, m, row, col);
      if (v instanceof FormulaError) throw v;
      // As in Excel, a cell that holds words counts as 0; a calculation on words is an error.
      product *= arg.k === "ref" && !isDate(v) ? amountOf(v) ?? 0 : asNumber(v);
    }
    list.push(product);
  };
  if (areas.length) m.each(areas[0]!, (_, row, col) => add(row, col));
  else add(0, 0);
  return total(list);
};

function lookup(args: Node[], m: Machine): Value {
  const wanted = m.value(args[0]!);
  if (wanted instanceof FormulaError) throw wanted;
  const area = m.area(args[1]!) ?? fail("#VALUE!");
  const col = Math.trunc(asNumber(m.value(args[2]!)));
  if (col < 1) fail("#VALUE!");
  const { startRow, startCol, endRow, endCol } = area.range;
  if (startCol + col - 1 > endCol) fail("#REF!");
  const near = args[3] ? asBoolean(m.value(args[3])) : true;
  let found = -1;
  const keys = new Area(area.sheet, { startRow, endRow, startCol, endCol: startCol });
  m.each(keys, (key, row) => {
    if (key === null || key instanceof FormulaError || typeof key !== typeof wanted) return;
    if (near ? compare(key, wanted) <= 0 : found < 0 && compare(key, wanted) === 0) found = row;
  });
  return found < 0 ? fail("#N/A") : m.read(area, startRow + found, startCol + col - 1);
}

/** The value beside the first one that is the same. */
function find(args: Node[], m: Machine): Value {
  const [keys, values] = [m.area(args[1]!) ?? fail("#VALUE!"), m.area(args[2]!) ?? fail("#VALUE!")];
  const [of, to] = [keys, values].map(({ range }) => [range.endRow - range.startRow, range.endCol - range.startCol]) as [number[], number[]];
  if (of.join() !== to.join() || (args[4] && asNumber(m.value(args[4])) !== 0)) fail("#VALUE!");
  const wanted = m.value(args[0]!);
  if (wanted instanceof FormulaError) throw wanted;
  const place = placeOf(wanted, keys, 0, false, m);
  if (place < 0) return args[3] ? m.value(args[3]) : fail("#N/A");
  const down = of[0]! > 0;
  return m.read(values, values.range.startRow + (down ? place : 0), values.range.startCol + (down ? 0 : place));
}

function monthsLater(args: Node[], m: Machine): Value {
  const date = daysToDate(Math.trunc(asNumber(m.value(args[0]!)))) ?? fail("#NUM!");
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  const first = new Date(Date.UTC(year, month - 1 + Math.trunc(asNumber(m.value(args[1]!))), 1));
  // January 31 and one month more is the last day of February.
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return daysToDate(Math.round((first.getTime() - Date.UTC(1899, 11, 30)) / 86_400_000) + Math.min(day, last) - 1) ?? fail("#NUM!");
}

function truths(args: Node[], m: Machine): boolean[] {
  const list: boolean[] = [];
  for (const arg of args) {
    const area = m.area(arg);
    if (!area) list.push(asBoolean(m.value(arg)));
    else m.each(area, (v) => {
      if (v instanceof FormulaError) throw v;
      if (typeof v === "number" || typeof v === "boolean") list.push(asBoolean(v));
    });
  }
  return list.length ? list : fail("#VALUE!");
}

function part(side: "left" | "right"): Fn {
  return (args, m) => {
    const letters = [...asText(m.value(args[0]!))];
    const n = args[1] ? Math.trunc(asNumber(m.value(args[1]))) : 1;
    if (n < 0) fail("#VALUE!");
    return (side === "left" ? letters.slice(0, n) : letters.slice(Math.max(0, letters.length - n))).join("");
  };
}

function datePart(index: 0 | 1 | 2): Fn {
  return (args, m) => {
    const date = daysToDate(asNumber(m.value(args[0]!))) ?? fail("#NUM!");
    return Number(date.split("-")[index]);
  };
}

const rounding = (how: "round" | "ceil" | "floor"): Fn => (args, m) =>
  finite(roundTo(asNumber(m.value(args[0]!)), args[1] ? asNumber(m.value(args[1])) : 0, how));

const text = (change: (t: string) => Value): Fn => (args, m) => change(asText(m.value(args[0]!)));

const joined: Fn = (args, m) => {
  let out = "";
  for (const arg of args) {
    const area = m.area(arg);
    if (area) m.each(area, (v) => void (out = limitText(out + asText(v))));
    else out = limitText(out + asText(m.value(arg)));
  }
  return out;
};

function average(list: number[]): number {
  return list.length ? total(list) / list.length : fail("#DIV/0!");
}

/** A function Cocoon does not know stays an error: hidden behind another one, it would be a wrong answer. */
function known(v: Value): Value {
  if (v instanceof FormulaError && v.code === "#NAME?") throw v;
  return v;
}

function oneCell(node: Node, m: Machine): Value {
  const range = m.area(node)?.range;
  if (range && (range.startRow !== range.endRow || range.startCol !== range.endCol)) fail("#VALUE!");
  return known(m.value(node));
}

/** Name → fewest arguments, most arguments, what it does. */
export const FUNCTIONS: Record<string, [number, number, Fn]> = {
  SUM: [1, 255, (a, m) => total(numbers(a, m).list)],
  AVERAGE: [1, 255, (a, m) => average(numbers(a, m).list)],
  MIN: [1, 255, pick((list) => list.reduce((x, y) => Math.min(x, y)))],
  MAX: [1, 255, pick((list) => list.reduce((x, y) => Math.max(x, y)))],
  MEDIAN: [1, 255, (a, m) => {
    const list = numbers(a, m).list.sort((x, y) => x - y);
    if (!list.length) fail("#NUM!");
    const mid = list.length >> 1;
    return list.length % 2 ? list[mid]! : (list[mid - 1]! + list[mid]!) / 2;
  }],
  LARGE: [2, 2, nth(true)],
  SMALL: [2, 2, nth(false)],
  RANK: [2, 3, rank],
  PRODUCT: [1, 255, (a, m) => {
    const { list } = numbers(a, m);
    return list.length ? finite(list.reduce((x, y) => x * y, 1)) : 0;
  }],
  COUNT: [1, 255, (a, m) => {
    let n = 0;
    const visit = (v: Value) => void (typeof v === "number" || isDate(v) || isTime(v) ? (n += 1) : 0);
    for (const arg of a) {
      const area = m.area(arg);
      if (area) m.each(area, visit);
      else visit(m.value(arg));
    }
    return n;
  }],
  COUNTA: [1, 255, (a, m) => {
    let n = 0;
    for (const arg of a) {
      const area = m.area(arg);
      if (area) m.each(area, (v) => void (v !== null ? (n += 1) : 0));
      else n += 1;
    }
    return n;
  }],
  COUNTBLANK: [1, 1, (a, m) => {
    const { startRow, endRow, startCol, endCol } = (m.area(a[0]!) ?? fail("#VALUE!")).range;
    let filled = 0;
    m.each(m.area(a[0]!)!, (v) => void (v !== null && v !== "" ? (filled += 1) : 0));
    return (endRow - startRow + 1) * (endCol - startCol + 1) - filled;
  }],
  IF: [1, 3, (a, m) => {
    if (asBoolean(m.value(a[0]!))) return a[1] ? m.value(a[1]) ?? 0 : true;
    return a[2] ? m.value(a[2]) ?? 0 : false;
  }],
  IFERROR: [2, 2, (a, m) => {
    const v = known(m.value(a[0]!));
    return v instanceof FormulaError ? m.value(a[1]!) : v;
  }],
  IFNA: [2, 2, (a, m) => {
    const v = m.value(a[0]!);
    return v instanceof FormulaError && v.code === "#N/A" ? m.value(a[1]!) : v;
  }],
  AND: [1, 255, (a, m) => truths(a, m).every(Boolean)],
  OR: [1, 255, (a, m) => truths(a, m).some(Boolean)],
  NOT: [1, 1, (a, m) => !asBoolean(m.value(a[0]!))],
  IFS: [2, 254, (a, m) => {
    for (let i = 0; i + 1 < a.length; i += 2) if (asBoolean(m.value(a[i]!))) return m.value(a[i + 1]!) ?? 0;
    return fail("#N/A");
  }],
  ISBLANK: [1, 1, (a, m) => oneCell(a[0]!, m) === null],
  ISNUMBER: [1, 1, (a, m) => {
    const v = oneCell(a[0]!, m);
    return typeof v === "number" || isDate(v) || isTime(v);
  }],
  ISTEXT: [1, 1, (a, m) => {
    const v = oneCell(a[0]!, m);
    return typeof v === "string" && !isDate(v) && !isTime(v);
  }],
  N: [1, 1, (a, m) => {
    const v = oneCell(a[0]!, m);
    return v instanceof FormulaError || typeof v === "number" ? v : typeof v === "boolean" ? Number(v) : typeof v === "string" && (isDate(v) || isTime(v)) ? asNumber(v) : 0;
  }],
  MOD: [2, 2, (a, m) => {
    const n = asNumber(m.value(a[0]!));
    const by = asNumber(m.value(a[1]!));
    return by === 0 ? fail("#DIV/0!") : finite(settle(n - by * Math.floor(clean(n / by)), Math.max(Math.abs(n), Math.abs(by))));
  }],
  INT: [1, 1, (a, m) => Math.floor(clean(asNumber(m.value(a[0]!))))],
  ROUND: [1, 2, rounding("round")],
  ROUNDUP: [1, 2, rounding("ceil")],
  ROUNDDOWN: [1, 2, rounding("floor")],
  ABS: [1, 1, (a, m) => Math.abs(asNumber(m.value(a[0]!)))],
  SUMIF: [2, 3, (a, m) => total(matching(a, m))],
  AVERAGEIF: [2, 3, (a, m) => average(matching(a, m))],
  COUNTIF: [2, 2, (a, m) => {
    const area = m.area(a[0]!) ?? fail("#VALUE!");
    const keep = condition(m.value(a[1]!));
    let n = 0;
    m.each(area, (v) => void (keep(v) ? (n += 1) : 0));
    return n;
  }],
  SUMIFS: [3, 255, ifs(total)],
  AVERAGEIFS: [3, 255, ifs(average)],
  COUNTIFS: [2, 254, (a, m) => matchingAll(a, m, null).count],
  MINIFS: [3, 255, ifs((list) => (list.length ? list.reduce((x, y) => Math.min(x, y)) : 0))],
  MAXIFS: [3, 255, ifs((list) => (list.length ? list.reduce((x, y) => Math.max(x, y)) : 0))],
  SUMPRODUCT: [1, 255, sumProduct],
  INDEX: [2, 3, index],
  ROW: [0, 1, (a, m) => 1 + (a[0] ? (m.area(a[0]) ?? fail("#VALUE!")).range.startRow : m.row)],
  MATCH: [2, 3, match],
  VLOOKUP: [3, 4, lookup],
  XLOOKUP: [3, 5, find],
  CONCAT: [1, 255, joined],
  CONCATENATE: [1, 255, joined],
  LEFT: [1, 2, part("left")],
  RIGHT: [1, 2, part("right")],
  MID: [3, 3, (a, m) => {
    const [from, length] = [a[1]!, a[2]!].map((n) => Math.trunc(asNumber(m.value(n)))) as [number, number];
    if (from < 1 || length < 0) fail("#VALUE!");
    return [...asText(m.value(a[0]!))].slice(from - 1, from - 1 + length).join("");
  }],
  SUBSTITUTE: [3, 3, (a, m) => {
    const [all, old, fresh] = a.map((node) => asText(m.value(node))) as [string, string, string];
    return old ? limitText(all.split(old).join(fresh)) : all;
  }],
  LEN: [1, 1, text((t) => t.length)],
  UPPER: [1, 1, text((t) => t.toUpperCase())],
  LOWER: [1, 1, text((t) => t.toLowerCase())],
  PROPER: [1, 1, text((t) => t.toLowerCase().replace(/(?<!\p{L})\p{L}/gu, (letter) => letter.toUpperCase()))],
  TRIM: [1, 1, text((t) => t.trim().replace(/ +/g, " "))],
  TODAY: [0, 0, () => {
    const now = new Date();
    return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())).toISOString().slice(0, 10);
  }],
  DATE: [3, 3, (a, m) => {
    const [y, month, d] = a.map((node) => Math.trunc(asNumber(m.value(node)))) as [number, number, number];
    return daysToDate(Math.round((Date.UTC(y, month - 1, d) - Date.UTC(1899, 11, 30)) / 86_400_000)) ?? fail("#NUM!");
  }],
  DAYS: [2, 2, (a, m) => Math.floor(asNumber(m.value(a[0]!))) - Math.floor(asNumber(m.value(a[1]!)))],
  EDATE: [2, 2, monthsLater],
  WEEKDAY: [1, 2, (a, m) => {
    const days = Math.floor(asNumber(m.value(a[0]!)));
    const from = a[1] ? asNumber(m.value(a[1])) : 1;
    // 1: Sunday is 1. 2: Monday is 1. 3: Monday is 0.
    return from === 1 ? ((days + 6) % 7) + 1 : from === 2 ? ((days + 5) % 7) + 1 : from === 3 ? (days + 5) % 7 : fail("#NUM!");
  }],
  YEAR: [1, 1, datePart(0)],
  MONTH: [1, 1, datePart(1)],
  DAY: [1, 1, datePart(2)],
};

export const SUPPORTED_FUNCTIONS: readonly string[] = Object.keys(FUNCTIONS);
