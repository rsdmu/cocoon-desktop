import { type Ref, readRef } from "./address.js";
import { FormulaError, LITERALS, type Value } from "./values.js";

/** Reads a formula into a tree. Nothing in it is ever run as code. */

const MAX_FORMULA = 8_192;
const MAX_DEPTH = 64;

export type Token =
  | { t: "num"; v: number; start: number; end: number }
  | { t: "str"; v: string; start: number; end: number }
  | { t: "ref"; v: Ref; start: number; end: number }
  | { t: "name"; v: string; start: number; end: number }
  | { t: "err"; v: string; start: number; end: number }
  | { t: "op"; v: string; start: number; end: number };

const NUMBER = /(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
const STRING = /"((?:[^"]|"")*)"/y;
const NAME = /[\p{L}_][\p{L}\p{N}_.]*/uy;
const ERROR = /#(?:DIV\/0!|REF!|NAME\?|VALUE!|N\/A|NUM!|CYCLE!)/y;
const OPERATOR = /<>|<=|>=|[-+*/^&%=<>(),;]/y;

export class SyntaxProblem extends Error {}

function match(re: RegExp, text: string, at: number): RegExpExecArray | null {
  re.lastIndex = at;
  return re.exec(text);
}

export function tokenize(formula: string): Token[] {
  if (formula.length > MAX_FORMULA) throw new SyntaxProblem();
  const out: Token[] = [];
  let i = formula.startsWith("=") ? 1 : 0;
  while (i < formula.length) {
    if (/\s/.test(formula[i]!)) {
      i += 1;
      continue;
    }
    const start = i;
    const ref = readRef(formula, i);
    let m: RegExpExecArray | null;
    if (ref) {
      i = ref.end;
      out.push({ t: "ref", v: ref.ref, start, end: i });
    } else if ((m = match(STRING, formula, i))) {
      i += m[0].length;
      out.push({ t: "str", v: m[1]!.replace(/""/g, '"'), start, end: i });
    } else if ((m = match(NUMBER, formula, i))) {
      i += m[0].length;
      out.push({ t: "num", v: Number(m[0]), start, end: i });
    } else if ((m = match(NAME, formula, i))) {
      i += m[0].length;
      out.push({ t: "name", v: m[0].toUpperCase(), start, end: i });
    } else if ((m = match(ERROR, formula, i))) {
      i += m[0].length;
      out.push({ t: "err", v: m[0], start, end: i });
    } else if ((m = match(OPERATOR, formula, i))) {
      i += m[0].length;
      out.push({ t: "op", v: m[0] === ";" ? "," : m[0], start, end: i });
    } else throw new SyntaxProblem();
  }
  return out;
}

export type Node =
  | { k: "lit"; v: Value }
  | { k: "ref"; ref: Ref }
  | { k: "neg"; a: Node }
  | { k: "pct"; a: Node }
  | { k: "bin"; op: string; a: Node; b: Node }
  | { k: "call"; name: string; args: Node[] };

const LEVELS: string[][] = [["=", "<>", "<", ">", "<=", ">="], ["&"], ["+", "-"], ["*", "/"], ["^"]];

export function parse(formula: string): Node {
  const tokens = tokenize(formula);
  let i = 0;
  let depth = 0;
  const isOp = (v: string) => tokens[i]?.t === "op" && tokens[i]!.v === v;
  const expect = (v: string) => {
    if (!isOp(v)) throw new SyntaxProblem();
    i += 1;
  };
  function level(n: number): Node {
    if (n === LEVELS.length) return unary();
    let left = level(n + 1);
    for (let tok = tokens[i]; tok?.t === "op" && LEVELS[n]!.includes(tok.v); tok = tokens[i]) {
      i += 1;
      left = { k: "bin", op: tok.v, a: left, b: level(n + 1) };
    }
    return left;
  }
  // As in Excel, the sign goes before the power: -2^2 is 4.
  function unary(): Node {
    if (++depth > MAX_DEPTH) throw new SyntaxProblem();
    let node: Node;
    if (isOp("-")) {
      i += 1;
      node = { k: "neg", a: unary() };
    } else if (isOp("+")) {
      i += 1;
      node = unary();
    } else {
      node = primary();
      while (isOp("%")) {
        i += 1;
        node = { k: "pct", a: node };
      }
    }
    depth -= 1;
    return node;
  }
  function primary(): Node {
    const tok = tokens[i++];
    if (!tok) throw new SyntaxProblem();
    if (tok.t === "num" || tok.t === "str") return { k: "lit", v: tok.v };
    if (tok.t === "err") return { k: "lit", v: new FormulaError(tok.v) };
    if (tok.t === "ref") return { k: "ref", ref: tok.v };
    if (tok.t === "op") {
      if (tok.v !== "(") throw new SyntaxProblem();
      const inner = level(0);
      expect(")");
      return inner;
    }
    if (!isOp("(")) {
      const literal = LITERALS[tok.v];
      return { k: "lit", v: literal ?? new FormulaError("#NAME?") };
    }
    i += 1;
    const args: Node[] = [];
    if (!isOp(")")) {
      do {
        // An argument left out, as in IF(A1,,0), counts as empty.
        args.push(isOp(",") || isOp(")") ? { k: "lit", v: null } : level(0));
      } while (isOp(",") && ++i);
    }
    expect(")");
    return { k: "call", name: FRENCH[tok.v] ?? tok.v, args };
  }
  const root = level(0);
  if (i !== tokens.length) throw new SyntaxProblem();
  return root;
}

/** Names of Excel in French, read as their English ones, which are those a file holds. */
export const FRENCH: Record<string, string | undefined> = {
  SOMME: "SUM", MOYENNE: "AVERAGE", NB: "COUNT", NBVAL: "COUNTA", SI: "IF", ET: "AND", OU: "OR", NON: "NOT",
  ARRONDI: "ROUND", "ARRONDI.SUP": "ROUNDUP", "ARRONDI.INF": "ROUNDDOWN", "SOMME.SI": "SUMIF", "NB.SI": "COUNTIF",
  "MOYENNE.SI": "AVERAGEIF", SIERREUR: "IFERROR", CONCATENER: "CONCATENATE", "CONCATÉNER": "CONCATENATE",
  GAUCHE: "LEFT", DROITE: "RIGHT", NBCAR: "LEN", MAJUSCULE: "UPPER", MINUSCULE: "LOWER", SUPPRESPACE: "TRIM",
  AUJOURDHUI: "TODAY", ANNEE: "YEAR", "ANNÉE": "YEAR", MOIS: "MONTH", JOUR: "DAY", RECHERCHEV: "VLOOKUP",
  "SOMME.SI.ENS": "SUMIFS", "NB.SI.ENS": "COUNTIFS", "MOYENNE.SI.ENS": "AVERAGEIFS", "MIN.SI.ENS": "MINIFS", "MAX.SI.ENS": "MAXIFS",
  SOMMEPROD: "SUMPRODUCT", EQUIV: "MATCH", ENT: "INT", JOURSEM: "WEEKDAY", "SI.CONDITIONS": "IFS", ESTVIDE: "ISBLANK", ESTNUM: "ISNUMBER",
  "GRANDE.VALEUR": "LARGE", "PETITE.VALEUR": "SMALL", RANG: "RANK", "SI.NON.DISP": "IFNA", ESTTEXTE: "ISTEXT", LIGNE: "ROW", RECHERCHEX: "XLOOKUP",
  STXT: "MID", SUBSTITUE: "SUBSTITUTE", NOMPROPRE: "PROPER", JOURS: "DAYS", "MOIS.DECALER": "EDATE", "MOIS.DÉCALER": "EDATE",
  "NB.VIDE": "COUNTBLANK", PRODUIT: "PRODUCT", MEDIANE: "MEDIAN", "MÉDIANE": "MEDIAN",
};
