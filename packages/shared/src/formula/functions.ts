import type { A1Range } from "./address.js";
import type { Node } from "./parse.js";
import { FormulaError, type Value, asBoolean, asNumber, asText, binary, clean, compare, dateToDays, daysToDate, fail, finite, isDate, limitText, roundTo, settle } from "./values.js";

/** The functions of a sheet. To add one: a line in `FUNCTIONS`, its French name in `parse.ts`, a case in the tests. */

export class Area {
  constructor(readonly sheet: number, readonly range: A1Range) {}
}

export interface Machine {
  value(node: Node): Value;
  area(node: Node): Area | null;
  read(area: Area, row: number, col: number): Value;
  each(area: Area, visit: (v: Value, row: number, col: number) => void): void;
}

type Fn = (args: Node[], m: Machine) => Value;

function numbers(args: Node[], m: Machine): { list: number[]; dates: boolean } {
  const list: number[] = [];
  let dates = 0;
  for (const arg of args) {
    const area = m.area(arg);
    if (!area) {
      const v = m.value(arg);
      if (isDate(v)) dates += 1;
      list.push(asNumber(v));
      continue;
    }
    m.each(area, (v) => {
      if (v instanceof FormulaError) throw v;
      if (typeof v === "number") list.push(v);
      else if (isDate(v)) {
        dates += 1;
        list.push(dateToDays(v)!);
      }
    });
  }
  return { list, dates: dates > 0 && dates === list.length };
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

/** The result is a date when all it was made from were. */
function pick(choose: (list: number[]) => number): Fn {
  return (args, m) => {
    const { list, dates } = numbers(args, m);
    if (list.length === 0) return 0;
    const n = choose(list);
    return dates ? daysToDate(n) : n;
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
        : wanted === "" ? cell === null || cell === "" : typeof cell !== "number" && cell !== null && glob(asText(cell).toLowerCase(), wanted.toLowerCase());
    return (cell) => !(cell instanceof FormulaError) && equal(cell) === (op === "=");
  }
  return (cell) => {
    if (cell === null || cell instanceof FormulaError) return false;
    const comparable = typeof wanted === "number" ? typeof cell === "number" : typeof cell === "string";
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
    if (typeof found === "number") list.push(found);
  });
  return list;
}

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
  PRODUCT: [1, 255, (a, m) => {
    const { list } = numbers(a, m);
    return list.length ? finite(list.reduce((x, y) => x * y, 1)) : 0;
  }],
  COUNT: [1, 255, (a, m) => {
    let n = 0;
    const visit = (v: Value) => void (typeof v === "number" || isDate(v) ? (n += 1) : 0);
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
  IF: [1, 3, (a, m) => {
    if (asBoolean(m.value(a[0]!))) return a[1] ? m.value(a[1]) ?? 0 : true;
    return a[2] ? m.value(a[2]) ?? 0 : false;
  }],
  IFERROR: [2, 2, (a, m) => {
    const v = m.value(a[0]!);
    return v instanceof FormulaError ? m.value(a[1]!) : v;
  }],
  AND: [1, 255, (a, m) => truths(a, m).every(Boolean)],
  OR: [1, 255, (a, m) => truths(a, m).some(Boolean)],
  NOT: [1, 1, (a, m) => !asBoolean(m.value(a[0]!))],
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
  VLOOKUP: [3, 4, lookup],
  CONCAT: [1, 255, joined],
  CONCATENATE: [1, 255, joined],
  LEFT: [1, 2, part("left")],
  RIGHT: [1, 2, part("right")],
  LEN: [1, 1, text((t) => t.length)],
  UPPER: [1, 1, text((t) => t.toUpperCase())],
  LOWER: [1, 1, text((t) => t.toLowerCase())],
  TRIM: [1, 1, text((t) => t.trim().replace(/ +/g, " "))],
  TODAY: [0, 0, () => {
    const now = new Date();
    return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())).toISOString().slice(0, 10);
  }],
  YEAR: [1, 1, datePart(0)],
  MONTH: [1, 1, datePart(1)],
  DAY: [1, 1, datePart(2)],
};

export const SUPPORTED_FUNCTIONS: readonly string[] = Object.keys(FUNCTIONS);
