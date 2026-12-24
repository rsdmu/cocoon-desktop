import type { Both, Computed, Lang, Place, Quantity, SourceDoc, Table, TableCell } from "../types.js";
import { facts } from "./facts.js";
import { synonyms } from "./lexicon.js";
import { parseNumber, tidy } from "./numbers.js";
import { contentWords, fold, stem } from "./text.js";

/** Counts and sums on the tables of the sources, made by code. In doubt, nothing is computed. */

type Op = "sum" | "average" | "max" | "min" | "percent" | "remaining" | "difference";
const ASKS: Array<[Op, RegExp]> = [
  ["average", /\b(?:average|mean|moyenne|en moyenne)\b/],
  ["max", /\b(?:highest|largest|biggest|maximum|(?:the|has|have|had|with|sold|got|received) (?:the )?most|le plus (?:eleve|grand|haut|gros)|la plus (?:elevee|grande|haute|grosse)|le plus de)\b/],
  ["min", /\b(?:lowest|smallest|minimum|fewest|(?:the|has|with) least|le moins de|le plus (?:bas|petit|faible)|la plus (?:basse|petite|faible))\b/],
  ["percent", /%|\b(?:percent|percentage|per cent|pourcentage|proportion|pour cent)\b/],
  ["difference", /\b(?:difference|ecart|more than|de plus que)\b/],
  ["remaining", /\b(?:left|remaining|remain|still available|available|free|restantes?|restants?|reste|restent|disponibles?|libres?)\b/],
  ["sum", /\b(?:total|totals|sum|altogether|in all|overall|how many|how much|combien|somme|en tout|additionne[rz]?|add up)\b/],
];
/** A sum of these says nothing. */
const NEVER_SUMMED = /\b(?:rate|price|unit|year|annee|taux|prix|age|id|no|number|numero|code|date|phone|telephone|average|moyenne|percent|pourcentage)\b|%|#/;

interface Column { index: number; header: string; score: number }
interface Row { cells: TableCell[]; at: number }

const NB = "\u00a0";
const UNIT_WORDS: Record<string, Both> = { C: { en: "°C", fr: "°C" }, F: { en: "°F", fr: "°F" }, day: { en: "days", fr: "jours" }, week: { en: "weeks", fr: "semaines" }, month: { en: "months", fr: "mois" }, year: { en: "years", fr: "ans" }, deg: { en: "degrees", fr: "degrés" }, m2: { en: "m²", fr: "m²" } };
export function show(q: Quantity, lang: Lang): string {
  const money = q.currency !== undefined;
  const [whole, part = ""] = (money && !Number.isInteger(q.n) ? Math.abs(q.n).toFixed(2) : String(Math.abs(tidy(q.n)))).split(".");
  const sign = q.n < 0 ? "-" : "";
  const grouped = whole!.replace(/\B(?=(\d{3})+$)/g, lang === "fr" ? NB : ",");
  const n = sign + grouped + (part ? (lang === "fr" ? "," : ".") + part : "");
  if (q.unit === "%") return lang === "fr" ? `${n}${NB}%` : `${n}%`;
  if (!money) return q.unit ? `${n}${NB}${UNIT_WORDS[q.unit]?.[lang] ?? q.unit}` : n;
  const sign2 = q.currency === "EUR" ? "€" : q.currency === "GBP" ? "£" : "$";
  const country = q.currency === "CAD" || q.currency === "USD" ? q.currency : "";
  if (lang === "fr") return `${n}${NB}${sign2}${country ? `${NB}${country === "CAD" ? "CA" : "US"}` : ""}`;
  return `${sign}${sign2}${n.replace("-", "")}${country ? ` ${country}` : ""}`;
}

const stems = (text: string): string[] => contentWords(text).flatMap((w) => [stem(w, "en"), stem(w, "fr")]);

function columnsAsked(table: Table, question: string): Column[] {
  const asked = new Set(stems(question));
  const near = new Set(contentWords(question).flatMap((w) => [...synonyms(w, "en"), ...synonyms(w, "fr")]));
  return numeric(table).map((index) => {
    const own = stems(table.headers[index]!);
    const score = own.some((s) => asked.has(s)) ? 2 : own.some((s) => near.has(s)) ? 1 : 0;
    return { index, header: table.headers[index]!, score };
  });
}

function numeric(table: Table): number[] {
  return table.headers.flatMap((_, c) => {
    const filled = table.rows.filter((row, r) => !table.totals.includes(r) && row[c]!.raw);
    return filled.length && filled.filter((row) => row[c]!.value).length >= filled.length * 0.6 ? [c] : [];
  });
}

/** The rows the question names, by the words of their cells; none named, all of them. */
function rowsAsked(table: Table, question: string): { rows: Row[]; where: string[] } {
  const data = table.rows.map((cells, at) => ({ cells, at })).filter((r) => !table.totals.includes(r.at));
  const numbers = new Set(numeric(table));
  const said = ` ${contentWords(question).join(" ")} `;
  const headers = new Set(table.headers.flatMap((h) => contentWords(h)));
  let rows = data;
  const where: string[] = [];
  table.headers.forEach((_, c) => {
    if (numbers.has(c)) return;
    const named = [...new Set(data.map((r) => r.cells[c]!.raw))].filter((raw) => { const own = contentWords(raw); return own.length > 0 && !own.every((w) => headers.has(w)) && said.includes(` ${own.join(" ")} `); });
    if (!named.length) return;
    rows = rows.filter((r) => named.includes(r.cells[c]!.raw));
    where.push(named.join(", "));
  });
  return { rows, where };
}

/** Same unit everywhere, or no sum. */
function gather(rows: Row[], column: number): { values: Array<{ q: Quantity; row: Row }>; skipped: string[] } | null {
  const values = rows.flatMap((row) => { const q = row.cells[column]!.value; return q ? [{ q, row }] : []; });
  const kinds = new Set(values.map(({ q }) => `${q.unit ?? ""}|${q.currency ?? ""}`));
  if (!values.length || kinds.size > 1) return null;
  return { values, skipped: rows.filter((r) => !r.cells[column]!.value).map(name) };
}
const name = (row: Row): string => row.cells.find((c) => c.raw && !c.value)?.raw ?? String(row.at + 1);
const add = (list: Array<{ q: Quantity }>): Quantity => ({ ...list[0]!.q, n: tidy(list.reduce((n, { q }) => n + q.n, 0)) });
const sameUnit = (a: Quantity, b: Quantity): boolean => a.unit === b.unit && a.currency === b.currency;

export function result(text: Both, steps: string, places: Place[], skipped: string[]): Computed {
  const say = skipped.length ? { en: `${text.en} (no value for: ${skipped.join(", ")})`, fr: `${text.fr} (aucune valeur pour${NB}: ${skipped.join(", ")})` } : text;
  // A French draft gives the same keys: one reading is enough.
  return { text: say, steps, facts: facts(text.en, "en", "computed").filter((f) => f.value), places, skipped };
}

const suffix = (where: string[]): string => (where.length ? ` (${where.join("; ")})` : "");
const LABEL: Record<"sum" | "average" | "max" | "min", Both> = { sum: { en: "total", fr: "total" }, average: { en: "average", fr: "moyenne" }, max: { en: "highest", fr: "le plus élevé" }, min: { en: "lowest", fr: "le plus bas" } };

function one(op: keyof typeof LABEL, table: Table, column: Column, rows: Row[], where: string[]): Computed | null {
  if (op === "sum" && NEVER_SUMMED.test(fold(column.header))) return null;
  const got = gather(rows, column.index);
  if (!got || (op === "sum" && got.values[0]!.q.unit === "%")) return null;
  const { values, skipped } = got;
  const places = values.map(({ row }) => row.cells[column.index]!.place);
  const lead = (lang: Lang): string => `${column.header}${suffix(where)}, ${LABEL[op][lang]}${lang === "fr" ? NB : ""}: `;
  if (op === "max" || op === "min") {
    const best = values.reduce((n, { q }) => (op === "max" ? Math.max(n, q.n) : Math.min(n, q.n)), values[0]!.q.n);
    const at = values.filter(({ q }) => q.n === best);
    const who = at.map(({ row }) => name(row)).join(", ");
    return result({ en: `${lead("en")}${show(at[0]!.q, "en")} — ${who}`, fr: `${lead("fr")}${show(at[0]!.q, "fr")} — ${who}` }, values.map(({ q }) => q.n).join(" ; "), at.map(({ row }) => row.cells[column.index]!.place), skipped);
  }
  const sum = add(values);
  const value = op === "sum" ? sum : { ...sum, n: Number((sum.n / values.length).toFixed(2)) };
  const steps = `${values.map(({ q }) => q.n).join(" + ")} = ${sum.n}${op === "average" ? ` ; ÷ ${values.length} = ${value.n}` : ""}`;
  return result({ en: lead("en") + show(value, "en"), fr: lead("fr") + show(value, "fr") }, steps, places, skipped);
}

const WHOLE = /\b(?:total|capacity|capacite|seats|places|budget|stock|inventory|inventaire|planned|prevu|available|size)\b/;
const USED = /\b(?:reserved|booked|taken|sold|used|spent|occupied|paid|reserve(?:e?s)?|vendu(?:e?s)?|utilise(?:e?s)?|depense(?:e?s)?|occupe(?:e?s)?|paye(?:e?s)?|pris(?:es)?)\b/;

/** What two columns say together: what is left, a share, a gap. */
function two(op: "remaining" | "percent" | "difference", table: Table, columns: Column[], rows: Row[], where: string[]): Computed | null {
  const all = numeric(table).map((index) => ({ index, header: table.headers[index]!, score: 0 }));
  const used = all.filter((c) => USED.test(fold(c.header)));
  const whole = all.filter((c) => WHOLE.test(fold(c.header)) && !USED.test(fold(c.header)));
  const pair = op === "difference" ? columns.filter((c) => c.score === 2) : [whole[0], used[0]];
  if ((op === "difference" ? pair.length !== 2 : used.length !== 1 || whole.length !== 1)) return null;
  const complete = rows.filter((r) => pair.every((c) => r.cells[c!.index]!.value));
  const [first, second] = pair.map((c) => gather(complete, c!.index));
  if (!first || !second || !sameUnit(first.values[0]!.q, second.values[0]!.q)) return null;
  const [a, b] = [add(first.values), add(second.values)];
  if (op === "percent" && !a.n) return null;
  const value: Quantity = op === "percent" ? { n: Number(((b.n / a.n) * 100).toFixed(1)), unit: "%" } : { ...a, n: tidy(op === "difference" ? Math.abs(a.n - b.n) : a.n - b.n) };
  const [x, y] = [pair[0]!.header, pair[1]!.header];
  const formula = op === "percent" ? `${b.n} ÷ ${a.n} = ${value.n} %` : `${Math.max(a.n, op === "remaining" ? a.n : b.n)} − ${op === "remaining" ? b.n : Math.min(a.n, b.n)} = ${value.n}`;
  const lead = op === "percent" ? { en: `${y} as a share of ${x}`, fr: `${y}, part de ${x}` } : op === "remaining" ? { en: `Remaining (${x} − ${y})`, fr: `Reste (${x} − ${y})` } : { en: `Difference between ${x} and ${y}`, fr: `Écart entre ${x} et ${y}` };
  const places = complete.flatMap((r) => pair.map((c) => r.cells[c!.index]!.place));
  return result({ en: `${lead.en}${suffix(where)}: ${show(value, "en")}`, fr: `${lead.fr}${suffix(where)}${NB}: ${show(value, "fr")}` }, formula, places, rows.filter((r) => !complete.includes(r)).map(name));
}

/** « How many orders are late »: rows named by their words, when no column of numbers answers. */
function count(table: Table, question: string, rows: Row[], where: string[]): Computed | null {
  const asked = new Set(stems(question));
  const thing = table.headers[0] ?? "";
  if (![...stems(thing), ...stems(table.title ?? "")].some((s) => asked.has(s)) || !rows.length) return null;
  const label = thing || table.title || "";
  return result({ en: `Number of rows, ${label}${suffix(where)}: ${rows.length}`, fr: `Nombre de lignes, ${label}${suffix(where)}${NB}: ${rows.length}` }, `${rows.length} × 1`, rows.map((r) => r.cells[0]!.place), []);
}

const MOST_RESULTS = 4;

export function compute(question: string, docs: SourceDoc[]): Computed[] {
  const plain = fold(question);
  const ops = ASKS.filter(([, re]) => re.test(plain)).map(([op]) => op);
  if (!ops.length) return [];
  const specific = ops.filter((op) => op !== "sum");
  const howMany = /\b(?:how many|how much|combien)\b/.test(plain);
  const out: Computed[] = [];
  for (const table of docs.flatMap((d) => d.tables)) {
    const columns = columnsAsked(table, question);
    const { rows, where } = rowsAsked(table, question);
    const asked = columns.filter((c) => c.score === 2);
    const chosen = asked.length ? asked : columns.filter((c) => c.score === 1);
    const list: Array<Computed | null> = [];
    for (const op of specific) {
      if (op === "remaining" || op === "percent" || op === "difference") {
        // A column that already says what is free needs no subtraction.
        const said = op === "remaining" && columns.some((c) => /\b(?:left|remaining|available|free|restant|disponible|libre)/.test(fold(c.header)));
        // « Free of charge » is not a question about these columns.
        const about = howMany || op === "percent" || columns.some((c) => c.score > 0);
        if (!said && about) list.push(two(op, table, columns, rows, where));
      } else for (const column of chosen) list.push(one(op, table, column, rows, where));
    }
    if (ops.includes("sum")) {
      for (const column of chosen) list.push(one("sum", table, column, rows, where));
      if (!chosen.length && howMany) list.push(count(table, question, rows, where));
    }
    out.push(...list.filter((c): c is Computed => c !== null));
  }
  const operation = arithmetic(question);
  return [...(operation ? [operation] : []), ...out].slice(0, MOST_RESULTS);
}

/** « 15 % de 240 », « 15% of $240 »: written in the question itself. */
function arithmetic(question: string): Computed | null {
  const m = /(\d+(?:[.,]\d+)?)[\s\u00a0\u202f]?%[\s\u00a0\u202f](?:of|de|d['’])[\s\u00a0\u202f]?(\$)?(\d[\d\s\u00a0\u202f,.]*\d|\d)[\s\u00a0\u202f]?(\$)?/i.exec(question);
  if (!m) return null;
  const lang: Lang = / of /i.test(m[0]) ? "en" : "fr";
  const [share, base] = [parseNumber(m[1]!, "fr"), parseNumber(m[3]!, lang)];
  if (!Number.isFinite(base)) return null;
  const q = (n: number): Quantity => ({ n, ...(m[2] || m[4] ? { currency: "$" } : {}) });
  const value = q(tidy((share * base) / 100));
  const percent = { n: share, unit: "%" };
  return result({ en: `${show(percent, "en")} of ${show(q(base), "en")}: ${show(value, "en")}`, fr: `${show(percent, "fr")} de ${show(q(base), "fr")}${NB}: ${show(value, "fr")}` }, `${base} × ${share} ÷ 100 = ${value.n}`, [], []);
}
