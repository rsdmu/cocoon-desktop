/**
 * Reads and calculates an expression with a small parser. Nothing is ever run as code.
 * + - * / ^ ( ) %, functions, English and French ways to write numbers.
 */
import { CalcError, add, compare, div, floor, fromDecimal, fromFloat, mul, neg, pow, round, sub, toFloat } from "./number.mjs";

const MAX_LENGTH = 1000;
const MAX_DEPTH = 60;

const float = (work) => (a) => fromFloat(work(toFloat(a)));
const pick = (sign) => (...all) => all.reduce((best, x) => (compare(x, best) * sign > 0 ? x : best));
const total = (...all) => all.reduce(add);

/** name → [least arguments, most arguments, work] */
const FUNCTIONS = {
  abs: [1, 1, (a) => (a.n < 0n ? neg(a) : a)],
  sqrt: [1, 1, squareRoot],
  round: [1, 2, (a, places) => round(a, places ? decimals(places) : 0)],
  floor: [1, 1, floor],
  ceil: [1, 1, (a) => neg(floor(neg(a)))],
  min: [1, 100, pick(-1)],
  max: [1, 100, pick(1)],
  sum: [1, 100, total],
  average: [1, 100, (...all) => div(total(...all), fromDecimal(String(all.length)))],
  mod: [2, 2, (a, b) => sub(a, mul(b, floor(div(a, b))))],
  ln: [1, 1, float(Math.log)],
  log: [1, 1, float(Math.log10)],
  exp: [1, 1, float(Math.exp)],
  sin: [1, 1, float(Math.sin)],
  cos: [1, 1, float(Math.cos)],
  tan: [1, 1, float(Math.tan)],
};
const ALIASES = { racine: "sqrt", arrondi: "round", moyenne: "average", mean: "average", avg: "average", somme: "sum" };
const CONSTANTS = { pi: Math.PI, "π": Math.PI, e: Math.E };

export const functionNames = Object.keys(FUNCTIONS);

/** 144 → 12 exactly; 2 → 1.4142… */
function squareRoot(a) {
  if (a.n < 0n) return fromFloat(Number.NaN);
  const root = (n) => {
    if (n < 2n) return n;
    let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2));
    for (;;) {
      const next = (x + n / x) >> 1n;
      if (next >= x) return x;
      x = next;
    }
  };
  const n = root(a.n);
  const d = root(a.d);
  if (n * n === a.n && d * d === a.d) return { n, d, exact: a.exact };
  return fromFloat(Math.sqrt(toFloat(a)));
}

function decimals(value) {
  if (value.d !== 1n || value.n < -20n || value.n > 20n) throw new CalcError("round() takes a whole number of decimals, from -20 to 20.", "arrondi() prend un nombre entier de décimales, de -20 à 20.");
  return Number(value.n);
}

const ambiguous = (text) =>
  new CalcError(
    `"${text}" can be read in two ways. Write decimals with a point, thousands without a separator, and put ; between the values of a function.`,
    `«\u202f${text}\u202f» peut se lire de deux façons. Écrivez les décimales avec un point, les milliers sans séparateur, et mettez ; entre les valeurs d'une fonction.`,
  );

// Thousands in groups of three (space or comma) first, then plain digits.
const NUMBER = /^(?:\d{1,3}(?: \d{3})+(?!\d)(?:[.,]\d+)?|\d{1,3}(?:,\d{3})+(?![\d,])(?:\.\d+)?|\d+(?:[.,]\d+)?|\.\d+)/;

/** A comma is read only when it can mean one thing, or when the language settles it. */
function readNumber(text, language, inFunction) {
  const plain = text.replace(/ /g, "");
  const commas = plain.split(",").length - 1;
  if (commas === 0) return plain;
  const point = plain.includes(".");
  if (inFunction && language !== "fr") throw ambiguous(text);
  if (commas > 1 || point) {
    // A French reader never groups with commas, so this is still thousands.
    return plain.replace(/,/g, "");
  }
  if (text.includes(" ")) return plain.replace(",", ".");
  const three = /^\d{1,3},\d{3}$/.test(plain) && !plain.startsWith("0,");
  if (language === "fr") return plain.replace(",", ".");
  if (three) {
    if (language === "en") return plain.replace(",", "");
    throw ambiguous(text);
  }
  return plain.replace(",", ".");
}

function tokenize(source, language) {
  const text = source.replace(/[\u00a0\u202f\u2009]/g, " ").replace(/[×·]/g, "*").replace(/÷/g, "/").replace(/[−–]/g, "-").replace(/\*\*/g, "^").replace(/\$/g, " ");
  const tokens = [];
  const calls = [];
  let at = 0;
  while (at < text.length) {
    const rest = text.slice(at);
    const space = /^\s+/.exec(rest);
    if (space) {
      at += space[0].length;
      continue;
    }
    const number = NUMBER.exec(rest);
    if (number) {
      tokens.push({ type: "number", value: fromDecimal(readNumber(number[0], language, calls.includes(true))) });
      at += number[0].length;
      continue;
    }
    const word = /^(?:π|[a-z]+)/i.exec(rest);
    if (word) {
      tokens.push({ type: "word", value: word[0].toLowerCase() });
      at += word[0].length;
      continue;
    }
    const sign = rest[0];
    if (!"+-*/^()%;,".includes(sign)) throw new CalcError(`"${[...rest][0]}" is not part of a calculation.`, `«\u202f${[...rest][0]}\u202f» ne fait pas partie d'un calcul.`);
    if (sign === "(") calls.push(tokens.at(-1)?.type === "word");
    if (sign === ")") calls.pop();
    tokens.push({ type: sign === "," ? ";" : sign });
    at += 1;
  }
  return tokens;
}

/** @param {string} source @param {"en"|"fr"|undefined} language how its commas are read */
export function calculate(source, language) {
  if (source.length > MAX_LENGTH) throw new CalcError("The calculation is too long.", "Le calcul est trop long.");
  const tokens = tokenize(source, language);
  if (!tokens.length) throw new CalcError("There is nothing to calculate.", "Il n'y a rien à calculer.");
  let at = 0;
  let depth = 0;
  const is = (type) => tokens[at]?.type === type;
  const take = (type) => is(type) && ((at += 1), true);
  const need = (type) => {
    if (!take(type)) throw new CalcError(`"${type}" is missing.`, `Il manque «\u202f${type}\u202f».`);
  };

  // Each level gives { value, percent }: 200 + 15% means 15% of 200, as on a desk calculator.
  function sum() {
    if ((depth += 1) > MAX_DEPTH) throw new CalcError("There are too many parentheses.", "Il y a trop de parenthèses.");
    let left = product();
    while (is("+") || is("-")) {
      const work = tokens[at++].type === "+" ? add : sub;
      const right = product();
      const amount = right.percent && !left.percent ? mul(left.value, right.value) : right.value;
      left = { value: work(left.value, amount), percent: left.percent && right.percent };
    }
    depth -= 1;
    return left;
  }

  function product() {
    let left = signed();
    while (is("*") || is("/")) {
      const work = tokens[at++].type === "*" ? mul : div;
      left = { value: work(left.value, signed().value), percent: false };
    }
    return left;
  }

  function signed() {
    let minus = false;
    while (is("+") || is("-")) minus = (tokens[at++].type === "-") !== minus;
    const right = power();
    return minus ? { ...right, value: neg(right.value) } : right;
  }

  function power() {
    const base = percent();
    if (!take("^")) return base;
    if ((depth += 1) > MAX_DEPTH) throw new CalcError("There are too many powers.", "Il y a trop de puissances.");
    const result = { value: pow(base.value, signed().value), percent: false };
    depth -= 1;
    return result;
  }

  function percent() {
    let value = atom();
    let found = false;
    while (take("%")) {
      value = div(value, fromDecimal("100"));
      found = true;
    }
    return { value, percent: found };
  }

  function atom() {
    const token = tokens[at];
    if (token?.type === "number") {
      at += 1;
      return token.value;
    }
    if (take("(")) {
      const { value } = sum();
      need(")");
      return value;
    }
    if (token?.type === "word") {
      at += 1;
      return named(token.value);
    }
    throw new CalcError("A number is missing.", "Il manque un nombre.");
  }

  function named(word) {
    const name = Object.hasOwn(ALIASES, word) ? ALIASES[word] : word;
    if (!Object.hasOwn(FUNCTIONS, name)) {
      if (Object.hasOwn(CONSTANTS, name)) return fromFloat(CONSTANTS[name]);
      throw new CalcError(`"${word}" is not known. Functions: ${functionNames.join(", ")}.`, `«\u202f${word}\u202f» n'est pas connu. Fonctions\u00a0: ${functionNames.join(", ")}.`);
    }
    need("(");
    const values = [sum().value];
    while (take(";")) values.push(sum().value);
    need(")");
    const [least, most, work] = FUNCTIONS[name];
    if (values.length < least || values.length > most) throw new CalcError(`${word}() does not take ${values.length} value(s).`, `${word}() ne prend pas ${values.length} valeur(s).`);
    return work(...values);
  }

  const { value } = sum();
  if (at < tokens.length) throw new CalcError("An operator is missing between two values.", "Il manque un opérateur entre deux valeurs.");
  return value;
}
