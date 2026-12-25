import type { Cell, Sheet } from "../workspace.js";
import { type Ref, toRange } from "./address.js";
import { Area, FUNCTIONS, type Machine } from "./functions.js";
import { type Node, SyntaxProblem, parse } from "./parse.js";
import { FormulaError, type Value, asNumber, binary, clean, fail } from "./values.js";

/** Calculates a workbook, each formula after those it depends on. */

/** More columns than any workbook has: one number names a cell. */
const KEY = 16_384;

const parsed = new Map<string, Node>();
function parseCached(formula: string): Node {
  let node = parsed.get(formula);
  if (!node) {
    try {
      node = parse(formula);
    } catch (error) {
      if (!(error instanceof SyntaxProblem)) throw error;
      node = { k: "lit", v: new FormulaError("#NAME?") };
    }
    if (parsed.size > 20_000) parsed.clear();
    parsed.set(formula, node);
  }
  return node;
}

function collectRefs(node: Node, out: Ref[]): void {
  if (node.k === "ref") out.push(node.ref);
  else if (node.k === "bin") {
    collectRefs(node.a, out);
    collectRefs(node.b, out);
  } else if (node.k === "neg" || node.k === "pct") collectRefs(node.a, out);
  // The number of a row does not depend on what the row holds.
  else if (node.k === "call" && node.name !== "ROW") for (const arg of node.args) collectRefs(arg, out);
}

interface Job {
  sheet: number;
  row: number;
  col: number;
  node: Node;
  state: 0 | 1 | 2;
  cyclic: boolean;
  result: Value;
}

/** Calculates every formula, in the order they depend on each other. What did not change is the same object as before. */
export function recalculate(sheets: Sheet[]): Sheet[] {
  const names = new Map(sheets.map((s, i) => [s.name.toLowerCase(), i]));
  const widths = sheets.map((s) => s.rows.reduce((w, row) => Math.max(w, row.length), 0));
  // Formulas by sheet and column, rows in order: a long range finds its few formulas without reading every cell.
  const jobs = sheets.map(() => new Map<number, Job[]>());
  const at = sheets.map(() => new Map<number, Job>());
  const all: Job[] = [];
  sheets.forEach((s, sheet) =>
    s.rows.forEach((cells, row) =>
      cells.forEach((cell, col) => {
        if (!cell?.formula) return;
        const job: Job = { sheet, row, col, node: parseCached(cell.formula), state: 0, cyclic: false, result: null };
        all.push(job);
        const column = jobs[sheet]!.get(col);
        if (column) column.push(job);
        else jobs[sheet]!.set(col, [job]);
        at[sheet]!.set(row * KEY + col, job);
      }),
    ),
  );
  if (all.length === 0) return sheets;

  const locate = (ref: Ref, home: number): Area | null => {
    const sheet = ref.sheet === null ? home : names.get(ref.sheet.toLowerCase());
    return sheet === undefined ? null : new Area(sheet, toRange(ref));
  };
  const needs = (job: Job): Job[] => {
    const refs: Ref[] = [];
    collectRefs(job.node, refs);
    const out: Job[] = [];
    for (const ref of refs) {
      const area = locate(ref, job.sheet);
      if (!area) continue;
      const { startRow, endRow, startCol, endCol } = area.range;
      for (let col = startCol; col <= Math.min(endCol, widths[area.sheet]! - 1); col += 1) {
        const column = jobs[area.sheet]!.get(col);
        if (!column) continue;
        for (let i = firstFrom(column, startRow); i < column.length && column[i]!.row <= endRow; i += 1) out.push(column[i]!);
      }
    }
    return out;
  };
  const read = (sheet: number, row: number, col: number): Value => {
    const job = at[sheet]!.get(row * KEY + col);
    if (job) return job.result;
    const cell = sheets[sheet]!.rows[row]?.[col];
    return cell ? (cell.error ? new FormulaError(cell.error) : cell.value) : null;
  };

  const machines = sheets.map((_, sheet) => machine(sheet, locate, read, sheets, widths));
  const calculate = (job: Job): Value => {
    const own = machines[job.sheet]!;
    own.row = job.row;
    return job.cyclic ? new FormulaError("#CYCLE!") : own.value(job.node);
  };
  for (const root of all) if (root.state === 0) walk(root, needs, calculate);
  return writeBack(sheets, at);
}

function firstFrom(column: Job[], row: number): number {
  let low = 0;
  let high = column.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (column[mid]!.row < row) low = mid + 1;
    else high = mid;
  }
  return low;
}

/** Depth first, with a list of its own instead of the call stack: a running total can be 50 000 rows deep. */
function walk(root: Job, needs: (job: Job) => Job[], calculate: (job: Job) => Value): void {
  const stack: Array<{ job: Job; needs: Job[]; next: number }> = [{ job: root, needs: needs(root), next: 0 }];
  root.state = 1;
  while (stack.length) {
    const top = stack[stack.length - 1]!;
    const next = top.needs[top.next++];
    if (!next) {
      top.job.result = calculate(top.job);
      top.job.state = 2;
      stack.pop();
    } else if (next.state === 0) {
      next.state = 1;
      stack.push({ job: next, needs: needs(next), next: 0 });
    } else if (next.state === 1) {
      for (let i = stack.length - 1; i >= 0; i -= 1) {
        stack[i]!.job.cyclic = true;
        if (stack[i]!.job === next) break;
      }
    }
  }
}

function machine(
  home: number,
  locate: (ref: Ref, home: number) => Area | null,
  readCell: (sheet: number, row: number, col: number) => Value,
  sheets: Sheet[],
  widths: number[],
): Machine {
  const m: Machine = {
    row: 0,
    area: (node) => (node.k === "ref" ? locate(node.ref, home) ?? fail("#REF!") : null),
    read: (area, row, col) => readCell(area.sheet, row, col),
    each: (area, visit) => {
      const { startRow, startCol } = area.range;
      const endRow = Math.min(area.range.endRow, sheets[area.sheet]!.rows.length - 1);
      const endCol = Math.min(area.range.endCol, widths[area.sheet]! - 1);
      for (let row = startRow; row <= endRow; row += 1)
        for (let col = startCol; col <= endCol; col += 1) visit(readCell(area.sheet, row, col), row - startRow, col - startCol);
    },
    value: (node) => {
      try {
        return evaluate(node, m);
      } catch (error) {
        if (error instanceof FormulaError) return error;
        throw error;
      }
    },
  };
  return m;
}

function evaluate(node: Node, m: Machine): Value {
  switch (node.k) {
    case "lit": return node.v;
    case "neg": return -asNumber(m.value(node.a));
    case "pct": return asNumber(m.value(node.a)) / 100;
    case "bin": return binary(node.op, m.value(node.a), m.value(node.b));
    case "ref": {
      const area = m.area(node)!;
      const { startRow, startCol, endRow, endCol } = area.range;
      return startRow === endRow && startCol === endCol ? m.read(area, startRow, startCol) : fail("#VALUE!");
    }
    case "call": {
      const fn = Object.hasOwn(FUNCTIONS, node.name) ? FUNCTIONS[node.name]! : fail("#NAME?");
      if (node.args.length < fn[0] || node.args.length > fn[1]) fail("#VALUE!");
      return fn[2](node.args, m);
    }
  }
}

function writeBack(sheets: Sheet[], at: Array<Map<number, Job>>): Sheet[] {
  let changed = false;
  const out = sheets.map((sheet, s) => {
    if (at[s]!.size === 0) return sheet;
    let rows: Cell[][] | null = null;
    for (const job of at[s]!.values()) {
      const cell = sheet.rows[job.row]![job.col]!;
      const error = job.result instanceof FormulaError ? job.result.code : undefined;
      // A formula that points to an empty cell shows 0, as in Excel.
      const value = job.result instanceof FormulaError ? null : typeof job.result === "number" ? clean(job.result) + 0 : job.result ?? 0;
      if (cell.value === value && cell.error === error) continue;
      rows ??= [...sheet.rows];
      if (rows[job.row] === sheet.rows[job.row]) rows[job.row] = [...sheet.rows[job.row]!];
      const { error: _old, ...rest } = cell;
      rows[job.row]![job.col] = error ? { ...rest, value, error } : { ...rest, value };
    }
    if (!rows) return sheet;
    changed = true;
    return { ...sheet, rows };
  });
  return changed ? out : sheets;
}
