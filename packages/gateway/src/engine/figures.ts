import { columnName, type Cell, type LocaleCode, type Sheet } from "@cocoon/shared";
import type { Passage } from "./context.js";
import { clip, fold } from "./language.js";
import { isEmpty } from "./sheets.js";

/**
 * What a table adds up to, worked out by code over every row. A model adds a column badly, and it
 * may see only some of the rows of a long one.
 */
const WORDS = {
  en: { from: (n: number, name: string) => `Worked out from all ${n} rows of ${name}:`, total: "total", average: "average", highest: "highest", lowest: "lowest", missing: (n: number) => `${n} ${n === 1 ? "row" : "rows"} without a number`, rows: (n: number) => `${n} ${n === 1 ? "row" : "rows"}`, place: "all rows, worked out by Cocoon" },
  fr: { from: (n: number, name: string) => `Calculé sur les ${n} lignes de ${name} :`, total: "total", average: "moyenne", highest: "le plus haut", lowest: "le plus bas", missing: (n: number) => `${n} ${n === 1 ? "ligne" : "lignes"} sans nombre`, rows: (n: number) => `${n} ${n === 1 ? "ligne" : "lignes"}`, place: "toutes les lignes, calculé par Cocoon" },
};
const TOTAL_ROW = /^(?:sub-?total|sous-total|grand total|totals?|totaux|total general|average|moyennes?)\b/;
/** A number that names a thing: nobody adds phone numbers. */
const NAMES = /(?:^|[^\p{L}])(?:id|no|nos|n°|num(?:ber|ero|eros)?|#|year|annee|code|phone|tel|telephone|postal|zip|room|local|rank|rang|apt|apartment|appartement|logement|chambre)(?:$|[^\p{L}])/u;
/** Numbers that make no sense added up. */
const RATES = /%|\b(?:price|prix|rate|taux|average|moyenne|age|score|cote|percent\w*|pourcentage|unit\w*|each|chacun|temperature)\b/;
const MOST_COLUMNS = 8;
const MOST_GROUPS = 12;

const rounded = (n: number): string => String(Math.round(n * 100) / 100);
const words = (cell: Cell | undefined): string => (cell?.value === null || cell?.value === undefined ? "" : clip(String(cell.value).replace(/\s+/g, " ").trim(), 40));

interface Column {
  at: number;
  title: string;
  adds: boolean;
  percent: boolean;
}

/** The first table of a sheet: a row of titles, then rows up to the first empty one, without its totals. */
function tableIn(sheet: Sheet): { head: Cell[]; rows: Cell[][] } | null {
  const first = sheet.rows.findIndex((row) => row.filter((c) => !isEmpty(c)).length > 1);
  if (first < 0) return null;
  const head = sheet.rows[first]!;
  if (head.some((c) => typeof c.value === "number" || c.formula)) return null;
  const after = sheet.rows.slice(first + 1);
  const end = after.findIndex((row) => row.every(isEmpty));
  const rows = (end < 0 ? after : after.slice(0, end)).filter((row) => !TOTAL_ROW.test(fold(words(row.find((c) => !isEmpty(c))))));
  return rows.length < 3 ? null : { head, rows };
}

const numberAt = (row: Cell[], at: number): number | null => (typeof row[at]?.value === "number" && !row[at]?.error ? (row[at]!.value as number) : null);

function numberColumns(head: Cell[], rows: Cell[][]): Column[] {
  return head.flatMap((cell, at) => {
    const values = rows.map((row) => numberAt(row, at)).filter((n) => n !== null);
    const filled = rows.filter((row) => !isEmpty(row[at])).length;
    const title = words(cell) || columnName(at);
    const counts = values.length > 4 && values.every((n, i) => i === 0 || n === values[i - 1]! + 1);
    if (values.length < 3 || values.length < filled * 0.7 || NAMES.test(fold(title)) || counts) return [];
    const percent = rows.some((row) => row[at]?.format === "percent");
    return [{ at, title, percent, adds: !RATES.test(fold(title)) && !percent }];
  }).slice(0, MOST_COLUMNS);
}

/** The column that names the rows: the one with the most different words. None when they are not different enough. */
function labelColumn(head: Cell[], rows: Cell[][]): number {
  const different = head.map((_, at) => new Set(rows.map((row) => (typeof row[at]?.value === "string" && !/^\d{1,2}[:h]\d{2}/.test(row[at].value) ? words(row[at]) : "")).filter(Boolean)).size);
  const most = Math.max(...different);
  return most < rows.length * 0.7 ? -1 : different.indexOf(most);
}

function lineOf(column: Column, rows: Cell[][], label: number, locale: LocaleCode): string {
  const say = WORDS[locale];
  const found = rows.flatMap((row) => {
    const n = numberAt(row, column.at);
    return n === null ? [] : [{ n, name: words(row[label]) }];
  });
  const shown = (n: number): string => (column.percent ? `${rounded(n * 100)}%` : rounded(n));
  const sum = found.reduce((all, one) => all + one.n, 0);
  const edge = (n: number): string => {
    const names = found.filter((one) => one.n === n && one.name).map((one) => one.name);
    return `${shown(n)}${names.length && names.length <= 3 ? ` (${names.join(", ")})` : ""}`;
  };
  const all = found.map((one) => one.n);
  return `${column.title}: ${[
    ...(column.adds ? [`${say.total} ${rounded(sum)}`] : []),
    `${say.average} ${shown(sum / found.length)}`,
    `${say.highest} ${edge(all.reduce((a, b) => Math.max(a, b)))}`,
    `${say.lowest} ${edge(all.reduce((a, b) => Math.min(a, b)))}`,
    ...(found.length < rows.length ? [say.missing(rows.length - found.length)] : []),
  ].join("; ")}`;
}

/** « City: Laval 5 rows, Amount 1200; Lévis 3 rows, Amount 800 »: for a column whose words come back. */
function groupsOf(head: Cell[], rows: Cell[][], columns: Column[], label: number, locale: LocaleCode): string[] {
  return head.flatMap((cell, at) => {
    if (at === label || columns.some((c) => c.at === at)) return [];
    // « Groceries » and « groceries » are one.
    const groups = new Map<string, { name: string; mine: Cell[][] }>();
    for (const row of rows) {
      const name = words(row[at]);
      if (name) groups.set(fold(name), { name: groups.get(fold(name))?.name ?? name, mine: [...(groups.get(fold(name))?.mine ?? []), row] });
    }
    const named = [...groups.values()].reduce((n, g) => n + g.mine.length, 0);
    if (groups.size < 2 || groups.size > MOST_GROUPS || named < rows.length * 0.7 || named < groups.size * 2) return [];
    const adding = columns.filter((c) => c.adds).slice(0, 3);
    const lines = [...groups.values()].map(({ name, mine }) => `${name}: ${[WORDS[locale].rows(mine.length), ...adding.map((c) => `${c.title} ${rounded(mine.reduce((n, row) => n + (numberAt(row, c.at) ?? 0), 0))}`)].join(", ")}`);
    return [`${words(cell) || columnName(at)} — ${lines.join("; ")}`];
  }).slice(0, 2);
}

export function figuresOf(sheets: Sheet[], base: { sourcePath: string; fileName: string }, locale: LocaleCode): Passage[] {
  return sheets.slice(0, 4).flatMap((sheet) => {
    const table = tableIn(sheet);
    if (!table) return [];
    const { head, rows } = table;
    const columns = numberColumns(head, rows);
    const label = labelColumn(head, rows);
    const lines = [...columns.map((column) => lineOf(column, rows, label, locale)), ...groupsOf(head, rows, columns, label, locale)];
    if (!lines.length) return [];
    const text = [WORDS[locale].from(rows.length, sheet.name), ...lines].join("\n");
    return [{ text, citation: { ...base, location: `${sheet.name}, ${WORDS[locale].place}`, excerpt: clip(text, 280) } }];
  });
}
