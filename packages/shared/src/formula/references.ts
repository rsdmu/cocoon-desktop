import { MAX_COLS, MAX_ROWS, type Point, type Ref, sheetPrefix, writeRef } from "./address.js";
import { FRENCH, type Token, tokenize } from "./parse.js";
import { LITERALS } from "./values.js";

/** Rewrites the text of a formula: French names, copies, rows and columns that come or go, sheets renamed. */

/** French names and « ; » become what a file expects. A formula that cannot be read comes back as it was. */
export function normalizeFormula(formula: string): string {
  let tokens: Token[];
  try {
    tokens = tokenize(formula);
  } catch {
    return formula;
  }
  return rewrite(formula, tokens, (tok, next) => {
    if (tok.t === "op") return tok.v;
    if (tok.t !== "name") return null;
    if (next?.t === "op" && next.v === "(") return FRENCH[tok.v] ?? tok.v;
    return LITERALS[tok.v] === undefined ? null : LITERALS[tok.v] ? "TRUE" : "FALSE";
  });
}

/** « =Sheet 1!A1 » becomes « ='Sheet 1'!A1 »: a file wants the marks, a person does not think of them. Only for sheets that are there. */
export function quoteSheets(formula: string, sheets: readonly string[]): string {
  const marked = sheets.filter((name) => sheetPrefix(name).startsWith("'"));
  if (!marked.length || !formula.includes("!")) return formula;
  const names = marked.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const seen = new RegExp(`"(?:[^"]|"")*"|(?<![\\p{L}\\p{N}_.])(${names})!`, "giu");
  return formula.replace(seen, (all, name?: string) => (name === undefined ? all : sheetPrefix(marked.find((one) => sameName(one, name)) ?? name)));
}

function rewrite(formula: string, tokens: Token[], change: (tok: Token, next?: Token) => string | null): string {
  let out = "";
  let at = 0;
  tokens.forEach((tok, i) => {
    const text = change(tok, tokens[i + 1]);
    if (text === null) return;
    out += formula.slice(at, tok.start) + text;
    at = tok.end;
  });
  return out + formula.slice(at);
}

function mapRefs(formula: string, change: (ref: Ref) => Ref | null | undefined): string {
  let tokens: Token[];
  try {
    tokens = tokenize(formula);
  } catch {
    return formula;
  }
  return rewrite(formula, tokens, (tok) => {
    if (tok.t !== "ref") return null;
    const next = change(tok.v);
    return next === undefined ? null : next === null ? "#REF!" : writeRef(next);
  });
}

/** For a copy or a fill: relative addresses move, those with « $ » stay. */
export function shiftFormula(formula: string, dRow: number, dCol: number): string {
  const move = (p: Point): Point | null => {
    const row = p.row < 0 || p.absRow ? p.row : p.row + dRow;
    const col = p.absCol ? p.col : p.col + dCol;
    const outside = (p.row >= 0 && row < 0) || row >= MAX_ROWS || col < 0 || col >= MAX_COLS;
    return outside ? null : { ...p, row, col };
  };
  return mapRefs(formula, (ref) => {
    const from = move(ref.from);
    const to = ref.to && move(ref.to);
    return !from || (ref.to && !to) ? null : { ...ref, from, to };
  });
}

export interface ShapeChange {
  /** The sheet whose rows or columns change. */
  sheet: string;
  axis: "row" | "col";
  kind: "insert" | "delete";
  at: number;
  count: number;
}

/** Keeps addresses on the same cells when rows or columns come or go. `home` is the sheet that holds the formula. */
export function adjustFormula(formula: string, home: string, change: ShapeChange): string {
  const { axis, at, count } = change;
  return mapRefs(formula, (ref) => {
    if (!sameName(ref.sheet ?? home, change.sheet)) return undefined;
    if (axis === "row" && ref.from.row < 0) return undefined;
    const to = ref.to ?? ref.from;
    let low = Math.min(ref.from[axis], to[axis]);
    let high = Math.max(ref.from[axis], to[axis]);
    if (change.kind === "insert") {
      if (low >= at) low += count;
      if (high >= at) high += count;
    } else {
      const gone = at + count;
      if (low >= at && high < gone) return null;
      if (low >= at) low = Math.max(at, low - count);
      if (high >= at) high = high < gone ? at - 1 : high - count;
    }
    const swapped = ref.from[axis] > to[axis];
    return {
      sheet: ref.sheet,
      from: { ...ref.from, [axis]: swapped ? high : low },
      to: ref.to && { ...ref.to, [axis]: swapped ? low : high },
    };
  });
}

export function renameSheetInFormula(formula: string, from: string, to: string): string {
  return mapRefs(formula, (ref) => (ref.sheet !== null && sameName(ref.sheet, from) ? { ...ref, sheet: to } : undefined));
}

function sameName(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}
