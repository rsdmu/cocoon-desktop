import { recalculate, toA1, type Cell } from "@cocoon/shared";
import { fold } from "./language.js";
import { isEmpty, numbersIn } from "./sheets.js";
import { saysTotal } from "./sheetRows.js";

/**
 * A result that a model typed, « 37.50 », is a figure nobody gave. When the figures of the request and of the
 * table give the same result, their calculation stands in its place; when they do not, the cell stays empty.
 */

/** A cell with a result in it: where, and what was typed. */
export interface Claim { row: number; col: number; value: number; percent: boolean }

const PERCENT = /(\d+(?:[.,]\d+)?)\s?(?:%|percent\b|per cent\b|pour ?cents?\b)/g;
/** « 12 percent », « 9,975 % »: 12 and 9.975. */
export const percentsIn = (text: string): number[] => [...new Set([...fold(text).matchAll(PERCENT)].map((m) => Number(m[1]!.replace(",", "."))))];

/** « Ines pays half of what the others pay »: against the others, and not half of an even part. */
export const HALF_OF_OTHERS = /\b(?:half|moitie)\b[^.;:]{0,40}\b(?:others?|autres?)\b/;
const TWICE = /\b(?:double|twice|half|moitie|deux fois|demi\w*)\b/;
const THRICE = /\b(?:triple|three times|thrice|(?<!two )third|(?<!deux )tiers|trois fois)\b/;
const TWO_THIRDS = /\b(?:two[- ]thirds|deux[- ]tiers)\b/;
/** « A third of what each of the others pays », « le double des autres »: even parts are not what was asked. « Ben the other half » and « a third for each of the others » are even. */
const NOT_EVEN = new RegExp([
  "\\b(?:half|moitie|thirds?|tiers|quarter|quart|double|twice|triple|three times|deux fois|trois fois) ",
  "(?:(?:of |de |du |d'|plus )?(?:what|as much|more|ce que?|the (?:amount|share|part)|la part|montant|part)\\b[^.;:]{0,30}\\b(?:others?|autres?)\\b",
  "|(?:of )?(?:the others?|des autres|les autres|(?:the|each|any|every) other(?: one| person)?)\\b(?! (?:half|third|quarter|moitie|tiers|quart)))",
].join(""));
const FOURFOLD = /\b(?:four times|quarter|quart|quatre fois)\b/;
export const SUB = /^\W*(?:sub-?total|sous-total)/;
export const REDUCED = /\b(?:discount|rebate|rabais|remise|reduction|escompte)\b/;
const EVENLY = /\b(?:equal\w*|evenly|egal\w*|parts egales)\b/;
export const LESS = /\b(?:less|fewer|moins)\b/;
export const MORE = /\b(?:more|extra|plus)\b/;
/** What the label of a line says of its figure: without it, a figure that only happens to fit would be taken. */
const ADDS = /\b(?:total|gross|brut|sum|somme|spent|spending|expenses?|costs?|depenses?|depense|couts?|all|tout)\b/;
const TAKES = /\b(?:left|left over|remain\w*|rest|reste\w*|balance|after|net|due|owe[ds]?|owing|solde|apres|profit|surplus|difference|payer|pay)\b/;
const EACH = /\b(?:per|each|average|share|par|chacune?|chaque|part|moyenne)\b/;
const RATE = /%|\b(?:tax\w*|vat|gst|hst|qst|pst|tps|tvq|tvh|tva|tip|pourboire|service|discount|rebate|rabais|remise|reduction|deduction\w*|retenues?|fees?|frais|interest|interets?)\b/;

const near = (a: number, b: number, percent = false): boolean => Math.abs(a - b) <= (percent ? 0.00051 : 0.0105);
const figure = (n: number): string => String(Number(n.toFixed(6)));

class Proofs {
  private shown: Cell[][] = [];
  private readonly percents: number[];
  private readonly given: number[];
  private readonly said: string;

  constructor(private readonly rows: Cell[][], private readonly columns: number, private open: Claim[], words: string) {
    this.said = fold(words);
    this.percents = percentsIn(words);
    this.given = [...numbersIn(words)].filter((n) => n > 1);
  }

  /** What could not be shown. Changes `rows`. */
  run(): Claim[] {
    for (let before = -1; this.open.length && before !== this.open.length;) {
      before = this.open.length;
      this.shown = recalculate([{ id: "x", name: "x", charts: [], rows: this.rows }])[0]!.rows;
      const found = this.shares() ?? this.sharesButOne() ?? this.alongRows() ?? this.likeTheOthers() ?? this.downColumn() ?? this.byName();
      for (const [claim, formula] of found ?? []) this.rows[claim.row]![claim.col] = { ...this.rows[claim.row]![claim.col]!, value: null, formula };
      this.open = this.open.filter((claim) => !found?.has(claim));
    }
    return this.open;
  }

  private label(r: number): string {
    return fold(String(this.rows[r]?.[0]?.value ?? ""));
  }

  private isTotal(r: number): boolean {
    return saysTotal(this.label(r), true);
  }

  /** The number that stands in a cell; a result that is not shown yet is none. */
  private at(r: number, c: number): number | null {
    const cell = this.shown[r]?.[c];
    return typeof cell?.value === "number" && !cell.error ? cell.value : null;
  }

  private byColumn(): Map<number, Claim[]> {
    const out = new Map<number, Claim[]>();
    for (const claim of this.open) if (!this.isTotal(claim.row)) out.set(claim.col, [...(out.get(claim.col) ?? []), claim]);
    return out;
  }

  /** The first lines of the table, up to its first total: those that share an amount. */
  private people(): number[] {
    const end = this.rows.findIndex((_, r) => r > 0 && this.isTotal(r));
    return Array.from({ length: (end < 0 ? this.rows.length : end) - 1 }, (_, i) => i + 1);
  }

  /** « 18, 27, 45 » of 90 for 2, 3 and 5 hours: parts that add up to an amount of the request, and follow what it says. */
  private shares(): Map<Claim, string> | null {
    const people = this.people();
    if (people.length < 2) return null;
    for (const [col, claims] of this.byColumn()) {
      const parts = people.map((r) => claims.find((claim) => claim.row === r)?.value ?? this.at(r, col));
      if (parts.some((part) => part === null) || claims.some((claim) => !people.includes(claim.row))) continue;
      const percent = claims.every((claim) => claim.percent);
      for (const whole of this.wholes(people, col, parts as number[], percent)) {
        const formulas = this.sharing(people, col, parts as number[], whole, percent);
        if (formulas) return new Map(claims.map((claim) => [claim, formulas[people.indexOf(claim.row)]!]));
      }
    }
    return null;
  }

  private area(people: number[], c: number): string {
    return `SUM(${toA1(people[0]!, c).replace(/(\d)/, "$$$1")}:${toA1(people.at(-1)!, c).replace(/(\d)/, "$$$1")})`;
  }

  /** What the parts add up to: an amount of the request, or what another column adds up to. One part alone is no whole. */
  private wholes(people: number[], col: number, parts: number[], percent: boolean): Array<{ value: number; text: string }> {
    const sum = parts.reduce((a, b) => a + b, 0);
    const slack = (percent ? 0.0001 : 0.01) * parts.length;
    if (percent) return Math.abs(sum - 1) <= slack ? [{ value: 1, text: "1" }] : [];
    const columns = Array.from({ length: this.columns - 1 }, (_, i) => i + 1).filter((c) => c !== col);
    const others = columns.flatMap((c) => {
      const cells = people.map((r) => this.at(r, c) ?? 0);
      return cells.filter(Boolean).length > 1 ? [{ value: cells.reduce((a, b) => a + b, 0), text: this.area(people, c) }] : [];
    });
    const hundred = /%|percent|pourcent/.test(fold(String(this.rows[0]?.[col]?.value ?? ""))) ? [100] : [];
    return [...[...this.given, ...hundred].map((value) => ({ value, text: figure(value) })), ...others].filter(({ value }) => Math.abs(sum - value) <= slack && !parts.some((part) => near(part, value)));
  }

  private sharing(people: number[], col: number, parts: number[], whole: { value: number; text: string }, percent: boolean): string[] | null {
    const n = parts.length;
    const [low, high] = [Math.min(...parts), Math.max(...parts)];
    if (near(low, high, percent)) return percent || NOT_EVEN.test(this.said) ? null : parts.map(() => `=${whole.text}/${n}`);
    for (let c = 1; c < this.columns; c += 1) {
      const by = people.map((r) => (c === col ? null : this.at(r, c)));
      const all = by.reduce<number>((a, b) => a + (b ?? 0), 0);
      if (by.some((one) => one === null) || !all || !parts.every((part, i) => near(part, (whole.value * by[i]!) / all, percent))) continue;
      return people.map((r) => `=${percent ? "" : `${whole.text}*`}${toA1(r, c)}/${this.area(people, c)}`);
    }
    // The one cell that is not known has the rest.
    const unknown = people.filter((r) => this.at(r, col) === null);
    if (unknown.length === 1 && n > 1) return people.map(() => `=${whole.text}${people.filter((r) => r !== unknown[0]).map((r) => `-${toA1(r, col)}`).join("")}`);
    const less = parts.filter((part) => near(part, low)).length;
    if (percent || !parts.every((part) => near(part, low) || near(part, high))) return null;
    const gap = this.given.find((d) => Math.abs(d - (high - low)) <= 0.0205);
    if (gap !== undefined) return parts.map((part) => `=(${whole.text}+${less > 1 ? `${less}*` : ""}${figure(gap)})/${n}${near(part, low) ? `-${figure(gap)}` : ""}`);
    const times = [TWICE.test(this.said) ? 2 : 0, THRICE.test(this.said) ? 3 : 0, TWO_THIRDS.test(this.said) ? 1.5 : 0, FOURFOLD.test(this.said) ? 4 : 0].find((m) => m && Math.abs(high - m * low) <= 0.0105 * (m + 1));
    return times ? parts.map((part) => `=${whole.text}/(${less}+${n - less}*${times})${near(part, high) ? `*${times}` : ""}`) : null;
  }

  /** « 30, 30, 31 » of 90 shared equally: every part but one follows what the request says, and in one way only. */
  private sharesButOne(): Map<Claim, string> | null {
    const people = this.people();
    const n = people.length;
    if (n < 3) return null;
    for (const [col, claims] of this.byColumn()) {
      if (claims.length !== n || claims.some((claim) => claim.percent || !people.includes(claim.row))) continue;
      const parts = people.map((r) => claims.find((claim) => claim.row === r)!.value);
      const ways = this.given.flatMap((whole) => this.waysToShare(people, col, whole)).filter(({ values }) => values.filter((value, i) => near(value, parts[i]!)).length === n - 1);
      if (new Set(ways.map(({ values }) => values.map(figure).join())).size === 1) return new Map(claims.map((claim) => [claim, ways[0]!.formulas[people.indexOf(claim.row)]!]));
    }
    return null;
  }

  /** What each would have of this amount: equal parts when that is said, by what stands in another column, or one of them less, more or double. */
  private waysToShare(people: number[], col: number, whole: number): Array<{ values: number[]; formulas: string[] }> {
    const n = people.length;
    const out: Array<{ values: number[]; formulas: string[] }> = [];
    if (EVENLY.test(this.said)) out.push({ values: people.map(() => whole / n), formulas: people.map(() => `=${figure(whole)}/${n}`) });
    for (let c = 1; c < this.columns; c += 1) {
      const by = people.map((r) => (c === col ? null : this.at(r, c)));
      const all = by.reduce<number>((a, b) => a + (b ?? 0), 0);
      if (all && by.every((one) => one !== null)) out.push({ values: by.map((one) => (whole * one!) / all), formulas: people.map((r) => `=${figure(whole)}*${toA1(r, c)}/${this.area(people, c)}`) });
    }
    const one = (odd: number, usual: string, other: string, a: number, b: number): void => void out.push({ values: people.map((_, i) => (i === odd ? b : a)), formulas: people.map((_, i) => (i === odd ? other : usual)) });
    people.forEach((_, odd) => {
      for (const d of this.given) {
        if (d >= whole / n) continue;
        if (LESS.test(this.said)) one(odd, `=(${figure(whole)}+${figure(d)})/${n}`, `=(${figure(whole)}+${figure(d)})/${n}-${figure(d)}`, (whole + d) / n, (whole + d) / n - d);
        if (MORE.test(this.said)) one(odd, `=(${figure(whole)}-${figure(d)})/${n}`, `=(${figure(whole)}-${figure(d)})/${n}+${figure(d)}`, (whole - d) / n, (whole - d) / n + d);
      }
      if (/\b(?:double|twice|deux fois)\b/.test(this.said)) one(odd, `=${figure(whole)}/${n + 1}`, `=${figure(whole)}/${n + 1}*2`, whole / (n + 1), (2 * whole) / (n + 1));
    });
    return out;
  }

  /** « 340 » for 3 tables at 110, where each other line is its quantity times its price: the same calculation holds for this one. */
  private likeTheOthers(): Map<Claim, string> | null {
    const lines = this.people();
    for (const [col, claims] of this.byColumn()) {
      const [claim, ...more] = claims.filter(({ row }) => lines.includes(row));
      if (!claim || more.length) continue;
      const forms = new Set(lines.flatMap((r) => (r === claim.row || isEmpty(this.rows[r]![col]) ? [] : [(this.rows[r]![col]!.formula ?? "").replace(new RegExp(`(?<=[A-Z])${r + 1}(?!\\d)`, "g"), "#")])));
      const [form = ""] = forms;
      const formula = form.replaceAll("#", String(claim.row + 1));
      const reads = [...form.matchAll(/([A-Z])#/g)].map((m) => this.at(claim.row, m[1]!.charCodeAt(0) - 65));
      if (forms.size === 1 && reads.length && reads.every((n) => n !== null)) return new Map([[claim, formula]]);
    }
    return null;
  }

  /** « 836 » beside 38 and 22: the same calculation in each row of the column. */
  private alongRows(): Map<Claim, string> | null {
    for (const [col, claims] of this.byColumn()) {
      let best = new Map<Claim, string>();
      for (const way of this.ways(col)) {
        const found = new Map(claims.flatMap((claim): Array<[Claim, string]> => {
          const made = way(claim.row);
          return made && claim.value !== 0 && near(made.value, claim.value, claim.percent) ? [[claim, made.formula]] : [];
        }));
        if (found.size > best.size) best = found;
      }
      // A small number alone fits by chance.
      const [first] = best.keys();
      if (first && (best.size > 1 || Math.abs(first.value) > 12 || !Number.isInteger(first.value))) return best;
    }
    return null;
  }

  private ways(col: number): Array<(r: number) => { value: number; formula: string } | null> {
    const columns = Array.from({ length: this.columns - 1 }, (_, i) => i + 1).filter((c) => c !== col);
    const pair = (a: number, b: number, sign: string, work: (x: number, y: number) => number) => (r: number) => {
      const [x, y] = [this.at(r, a), this.at(r, b)];
      return x === null || y === null ? null : { value: work(x, y), formula: `=${toA1(r, a)}${sign}${toA1(r, b)}` };
    };
    const isShare = (r: number, c: number): boolean => this.shown[r]?.[c]?.format === "percent";
    const pairs = columns.flatMap((a) => columns.filter((b) => b !== a).map((b) => [a, b] as const));
    const one = (a: number, work: (x: number) => { value: number; formula: (ref: string) => string }) => (r: number) => {
      const x = this.at(r, a);
      return x === null ? null : { value: work(x).value, formula: work(x).formula(toA1(r, a)) };
    };
    return [
      ...pairs.filter(([a, b]) => a < b).map(([a, b]) => pair(a, b, "*", (x, y) => x * y)),
      ...pairs.map(([a, b]) => pair(a, b, "-", (x, y) => x - y)),
      ...pairs.map(([a, b]) => (r: number) => {
        const [x, y] = [this.at(r, a), this.at(r, b)];
        return x === null || y === null || !isShare(r, b) || isShare(r, a) ? null : { value: x * (1 - y), formula: `=${toA1(r, a)}-${toA1(r, a)}*${toA1(r, b)}` };
      }),
      ...pairs.filter(([a, b]) => a < b).map(([a, b]) => pair(a, b, "+", (x, y) => x + y)),
      ...columns.flatMap((a) => this.percents.map((p) => one(a, (x) => ({ value: (x * p) / 100, formula: (ref) => `=${ref}*${figure(p)}%` })))),
      ...columns.flatMap((a) => this.given.map((n) => (r: number) => (isShare(r, a) ? { value: n * this.at(r, a)!, formula: `=${figure(n)}*${toA1(r, a)}` } : null))),
    ];
  }

  /** « Tax | 42.08 », « Left | 142.50 »: worked out from the lines above, in the way that its label says. */
  private downColumn(): Map<Claim, string> | null {
    for (const claim of this.open) {
      const formula = this.fromAbove(claim);
      if (formula) return new Map([[claim, formula]]);
    }
    return null;
  }

  /** « Subtotal » and « GST 5% », typed wrong: there is one way to work them out, right under the lines and right under the subtotal. */
  private byName(): Map<Claim, string> | null {
    for (const claim of this.open) {
      const { row, col, percent } = claim;
      const label = this.label(row);
      const above = Array.from({ length: row - 1 }, (_, i) => i + 1).filter((r) => !isEmpty(this.rows[r]![col]) || this.open.some((one) => one.row === r && one.col === col));
      if (percent || above.length < 1 || above.some((r) => this.at(r, col) === null)) continue;
      const subs = above.filter((r) => SUB.test(this.label(r)));
      if (SUB.test(label) && !subs.length && !above.some((r) => this.isTotal(r) || RATE.test(this.label(r)))) return new Map([[claim, `=SUM(${toA1(above[0]!, col)}:${toA1(row - 1, col)})`]]);
      const [rate, ...rates] = percentsIn(label);
      const [sub] = subs;
      if (rate && !rates.length && subs.length === 1 && above.filter((r) => r > sub!).every((r) => percentsIn(this.label(r)).length && !REDUCED.test(this.label(r)))) return new Map([[claim, `=${toA1(sub!, col)}*${figure(rate)}%`]]);
    }
    return null;
  }

  private fromAbove({ row, col, value, percent }: Claim): string | null {
    const label = this.label(row);
    const above = Array.from({ length: row - 1 }, (_, i) => row - 1 - i).flatMap((r) => { const v = this.at(r, col); return v === null ? [] : [{ r, v, ref: toA1(r, col) }]; });
    if (percent || !above.length) return null;
    if (this.isTotal(row) || ADDS.test(label)) {
      let sum = 0;
      let found: string | null = null;
      // The longest run of lines that adds up to it, without a line that is not there yet.
      above.forEach(({ r, v }, i) => { if (r === row - 1 - i && near((sum += v), value) && i) found = `=SUM(${toA1(r, col)}:${toA1(row - 1, col)})`; });
      if (found) return found;
    }
    if (RATE.test(label)) {
      const own = this.rows[row]!.flatMap((cell, c) => (c && c !== col && cell.format === "percent" && typeof cell.value === "number" ? [{ p: cell.value, text: toA1(row, c) }] : []));
      const rates = [...own, ...(own.length ? [] : (percentsIn(label).length ? percentsIn(label) : this.percents).map((p) => ({ p: p / 100, text: `${figure(p)}%` })))];
      for (const { v, ref } of above) for (const { p, text } of rates) if (near(v * p, Math.abs(value))) return `=${v * p * value < 0 ? "-" : ""}${ref}*${text}`;
    }
    if (TAKES.test(label)) {
      for (const [i, a] of above.entries()) for (const b of above.slice(i + 1)) {
        if (near(b.v - a.v, value)) return `=${b.ref}-${a.ref}`;
        if (a.v < 0 && near(b.v + a.v, value)) return `=${b.ref}+${a.ref}`;
      }
      for (const { v, ref } of above) for (const n of this.given) if (near(n - v, value)) return `=${figure(n)}-${ref}`;
    }
    if (EACH.test(label)) for (const { v, ref } of above) for (const n of this.given) if (Number.isInteger(n) && near(v / n, value)) return `=${ref}/${n}`;
    return null;
  }
}

/** Puts a calculation where a result was typed, and gives back the results that nothing shows. */
export const proven = (rows: Cell[][], columns: number, claims: Claim[], words: string): Claim[] => (words ? new Proofs(rows, columns, claims, words).run() : claims);
