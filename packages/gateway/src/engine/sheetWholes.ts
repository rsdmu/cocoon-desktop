import { recalculate, toA1, type Cell } from "@cocoon/shared";
import { fold, stem, words } from "./language.js";
import { REDUCED } from "./sheetProof.js";
import { saysTotal } from "./sheetRows.js";
import { lineOf } from "./sheetSaid.js";
import { isEmpty, numbersIn } from "./sheets.js";

/** A new sheet that calculates and says nothing: a total of a whole and of its parts, a product of cells that are empty. */

const calculated = (rows: Cell[][]): Cell[][] => recalculate([{ id: "x", name: "x", charts: [], rows }])[0]!.rows;
const labelOf = (rows: Cell[][], r: number): string => fold(String(rows[r]?.[0]?.value ?? "")).trim();
const RUN = /^=\s*SUM\(([A-Z])(\d{1,3}):\1(\d{1,3})\)$/;
/** Whole lines, added or taken: « =B2+B3-B4 ». */
const LINES = /^=\s*[A-Z]\d{1,3}(?:\s*[-+]\s*[A-Z]\d{1,3})+$/;
const REF = /(?<![\w!:])\$?([A-Z])\$?(\d{1,3})(?![\w(:])/g;

/** What is left of an amount: it is a part of it, and not one thing more. */
const REMAINS = /\b(?:left|leftover|rest|remain\w*|balance|net|after|to pay|due|reste\w*|solde|apres|a payer|dus?$)\b/;
const TAKEN_OFF = new RegExp(`${REDUCED.source}|\\b(?:off|deduct\\w*|withh\\w*|tax\\w*|retenues?|deduction\\w*|impots?)\\b`);
/** What is shared out. « Ana 60, Ben half of it, Cleo half of it » are three amounts, and Ana is no whole. */
const THE_WHOLE = /\b(?:costs?|price|bill|amount|budget|fees?|treatment|rent|invoice|gross|income|before|prix|couts?|facture|montant|frais|traitement|loyer|brut|revenus?|avant)\b/;

/**
 * « Treatment 640, Insurance 512, Left for the patient 128, Total 1,280 »: the whole and its parts, counted together.
 * The parts alone are the total; when they are not all there, no total is right, and none stands.
 */
export function apartFromWhole(rows: Cell[][]): void {
  const shown = calculated(rows);
  rows.forEach((row, r) => row.forEach((cell, c) => {
    const [, , first, last] = RUN.exec(cell.formula ?? "") ?? [];
    if (!c || !first || Number(last) !== r || !saysTotal(labelOf(rows, r), true)) return;
    const value = (l: number): number => shown[l]![c]!.value as number;
    const lines = Array.from({ length: r - Number(first) + 1 }, (_, i) => Number(first) - 1 + i).filter((l) => typeof shown[l]?.[c]?.value === "number" && !saysTotal(labelOf(rows, l), true));
    const formula = (l: number): string => (rows[l]![c]!.formula ?? "").replaceAll("$", "");
    /** By its cell, or by its figure: « =640*0.8 ». */
    const reads = (l: number, of: number): boolean =>
      [...formula(l).matchAll(REF)].some((m) => m[0] === toA1(of, c)) || (formula(l).match(/(?<![\w.])\d+(?:\.\d+)?(?![\w.%])/g) ?? []).some((n) => Number(n) === value(of) && value(of) > 1);
    const takesFrom = (l: number, of: number): boolean => reads(l, of) && new RegExp(`^=\\(*(?:${toA1(of, c)}|${String(value(of)).replace(".", "\\.")})\\)*\\s*-`).test(formula(l));
    const partsOf = (whole: number): number[] => lines.filter((l) => l !== whole);
    const isSum = (whole: number): boolean => partsOf(whole).length > 1 && Math.abs(partsOf(whole).reduce((n, l) => n + value(l), 0) - value(whole)) < 0.02;
    const put = (next: string | null): void => void (rows[r]![c] = { ...cell, value: null, formula: next ?? undefined });
    const over = (some: number[]): string | null => (some.at(-1)! - some[0]! === some.length - 1 ? some.length === 1 ? `=${toA1(some[0]!, c)}` : `=SUM(${toA1(some[0]!, c)}:${toA1(some.at(-1)!, c)})` : null);
    for (const rest of lines) {
      const whole = lines.find((l) => l !== rest && takesFrom(rest, l));
      if (whole === undefined || !REMAINS.test(labelOf(rows, rest))) continue;
      const before = lines.filter((l) => l < rest && l !== whole);
      // « Price 120, Discount 30, To pay 90 »: what comes after the discount is what goes on.
      if (whole < rest && before.length && before.every((l) => reads(rest, l) && TAKEN_OFF.test(labelOf(rows, l)))) return put(rest === lines.at(-1) ? `=${toA1(rest, c)}` : over(lines.filter((l) => l >= rest)));
      return put(isSum(whole) ? over(partsOf(whole)) : null);
    }
    const whole = lines.find((l) => THE_WHOLE.test(labelOf(rows, l)) && isSum(l) && partsOf(l).every((part) => reads(part, l)));
    if (whole !== undefined) return put(over(partsOf(whole)));
    // « All hours =B2+B3 » holds both lines: it is counted, and they are not again. « Profit =B2-B3 » beside them: no total is right.
    const held = new Set<number>();
    for (const l of lines) {
      const terms = LINES.test(formula(l)) ? [...formula(l).matchAll(REF)].map((m) => Number(m[2]) - 1) : [];
      if (terms.length < 2 || terms.some((of) => of >= l || !lines.includes(of)) || [...formula(l).matchAll(REF)].some((m) => m[1] !== toA1(l, c)[0])) continue;
      if (formula(l).includes("-")) return put(null);
      for (const of of terms) held.add(of);
    }
    const counted = lines.filter((l) => !held.has(l));
    if (held.size) put(over(counted) ?? `=${counted.map((l) => toA1(l, c)).join("+")}`);
  }));
}

/** « 6 tablecloths at 24 $ »: a thing is ordered, and its two figures have one place each. */
const ORDER = /(?<![\d.,])(\d+(?:[.,]\d+)?) ((?:(?!et |and |ou |or )[a-z'-]+ ){1,4})(?:a|at|@) \$? ?(\d+(?:[.,]\d+)?)(?![\d.,]*\d)(?! ?(?:h\b|am\b|pm\b|a\.m|p\.m|:|%|heures?|o'clock))/g;
const COUNT = /\b(?:qty|qte|quantit\w*|number|nombre|nb|count|units?|unites?)\b/;
const PRICE = /\b(?:price|prix|rate|tarif|cost|cout|each|chacune?)\b/;

/**
 * « =B2*C2 » where both are empty shows 0. When figures of the request stand nowhere in the sheet, they were forgotten:
 * those with one possible place are put in, the other cells are given back, to be told. A sheet to be filled in by hand stays as it is.
 */
export function forgotten(rows: Cell[][], columns: number, request: string): string[] {
  const said = fold(request);
  const there = new Set(rows.flat().flatMap((cell) => [...(typeof cell.value === "number" ? [cell.value] : []), ...numbersIn(`${cell.formula ?? ""} ${typeof cell.value === "string" ? cell.value : ""}`)]));
  const lost = [...numbersIn(request)].filter((n) => n > 1 && !there.has(n) && !there.has(n / 100));
  if (lost.length < 2) return [];
  const orders = [...said.matchAll(ORDER)];
  const open = new Set<string>();
  rows.forEach((row, r) => {
    if (!r || !labelOf(rows, r)) return;
    for (const cell of row.slice(1, columns)) {
      if (!cell.formula || RUN.test(cell.formula)) continue;
      const read = [...cell.formula.matchAll(REF)].map((m) => ({ r: Number(m[2]) - 1, c: m[1]!.charCodeAt(0) - 65 }));
      if (read.length && read.every((at) => at.c > 0 && isEmpty(rows[at.r]?.[at.c]))) for (const at of read) if (rows[at.r]?.[at.c]) open.add(toA1(at.r, at.c));
    }
  });
  const labels = rows.map((_, r) => labelOf(rows, r));
  // « 6 tablecloths at 24 $ and 4 chairs at 15 $ »: each on its own line, by its name. All of them find theirs, or none is put in.
  const places = orders.map(([, many, things, each]) => {
    const line = orders.length === 1 ? undefined : words(things!).map((word) => lineOf(labels, stem(word))).find((r) => r > 0) ?? -1;
    const placeOf = (title: RegExp): string[] => [...open].filter((ref) => (line === undefined || Number(ref.slice(1)) === line + 1) && title.test(fold(String(rows[0]?.[ref.charCodeAt(0) - 65]?.value ?? ""))));
    const [count, price] = [placeOf(COUNT), placeOf(PRICE).filter((ref) => !placeOf(COUNT).includes(ref))];
    return count.length === 1 && price.length === 1 ? [[count[0]!, many!], [price[0]!, each!]] as const : [];
  });
  const filled = places.flat();
  if (places.some((place) => !place.length) || new Set(filled.map(([ref]) => ref)).size < filled.length) return [...open];
  for (const [ref, figure] of filled) {
    rows[Number(ref.slice(1)) - 1]![ref.charCodeAt(0) - 65] = { value: Number(figure.replace(",", ".")), author: "cocoon" };
    open.delete(ref);
  }
  return [...open];
}
