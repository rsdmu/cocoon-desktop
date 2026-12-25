import type { Slide } from "@cocoon/shared";
import { fold } from "./language.js";
import { stripMarks } from "./markdown.js";

/** The ROW lines of a slide as a table, however the model laid them out. */
const MAX_ROWS = 14;
const MAX_COLUMNS = 6;

/** The cells of each row, the empty ones too: « ROW: | Mon | Tue » has an empty corner, « ROW: | Mon | Tue | » only its bars. */
export function cutRows(lines: string[]): string[][] {
  const rows = lines.map((line) => line.split(/(?<!\\)\|/).map((cell) => stripMarks(cell.replace(/\\\|/g, "|").trim())));
  const wide = (some: string[][]): number => Math.max(0, ...some.map((row) => row.length));
  const starts = (row: string[]): boolean => row.length > 1 && row[0] === "";
  const ends = (row: string[]): boolean => row.length > 1 && row.at(-1) === "";
  if (rows.every(starts)) for (const row of rows) row.shift();
  if (rows.every(ends)) for (const row of rows) row.pop();
  // Bars around some of the rows only: without them, these are still as wide as the others.
  const [bars, bare] = [wide(rows.filter((row) => !(starts(row) && ends(row)))), wide(rows.filter((row) => !ends(row)))];
  return rows.map((row) => {
    if (starts(row) && ends(row) && row.length - 2 >= bars) return row.slice(1, -1);
    return ends(row) && row.length - 1 >= bare ? row.slice(0, -1) : row;
  });
}

const isFigure = (cell: string): boolean => /^[\s$€(~≈+−–-]*\d/.test(cell);
const isBlank = (cell: string): boolean => !/[^\s—–-]/.test(cell);
const countOf = (cell: string): number => cell.split(/\s+/).filter(Boolean).length;
const inRows = (cells: string[], wide: number): string[][] => Array.from({ length: Math.ceil(cells.length / wide) }, (_, i) => cells.slice(i * wide, (i + 1) * wide));

/** How much the cells of one column differ in length and in words. */
function spread(column: string[]): number {
  const away = (values: number[]): number => {
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    return values.reduce((all, v) => all + (v - mean) ** 2, 0);
  };
  return away(column.map((cell) => Math.log(cell.length + 2))) + away(column.map((cell) => Math.log(countOf(cell) + 1)));
}

/** Cells in the right columns look alike; in the wrong ones they are as mixed as all together. On real decks: 0.45 at most, and 1.06 at least. */
const ALIKE = 0.6;

/** What stands over a column in most tables: « Item | Detail | Cost of the work | 27 500 $ » has two. */
const USUAL = /^(?:items?|elements?|articles?|postes?|subjects?|sujets?|topics?|themes?|points?|categor(?:y|ies?)|types?|details?|descriptions?|rules?|regles?|amounts?|montants?|costs?|couts?|prices?|prix|quantit(?:y|e)|dates?|quand|when|who|qui|what|quoi|where|ou|notes?|remarks?|remarques?|answers?|reponses?|status|statut|steps?|etapes?|responsables?|person|personne|activit(?:y|e))$/;

/** How many columns a table has when it came on one line: its titles are words, and each column under them holds one sort of thing. */
function columnsIn(line: string[]): number {
  // « … | Under 5 | Free | »: the last cell is empty, as others are, and nothing marks it.
  const all = (wide: number): string[] => (line.length % wide === wide - 1 && line.some((cell) => !cell) ? [...line, ""] : line);
  const wides = Array.from({ length: MAX_COLUMNS - 1 }, (_, i) => i + 2).filter((wide) => all(wide).length % wide === 0 && line.length >= wide * 2 - 1 && !line.slice(0, wide).some((cell) => !cell || isFigure(cell)));
  const columns = (wide: number): string[][] => Array.from({ length: wide }, (_, c) => all(wide).filter((_cell, i) => i >= wide && i % wide === c));
  const mixed = (wide: number): number => {
    const data = all(wide).slice(wide);
    return columns(wide).reduce((sum, column) => sum + spread(column), 0) / (data.length - wide) / (spread(data) / (data.length - 1) || 1);
  };
  // One row of data says nothing here: its columns cannot be compared.
  const [best] = wides.map((wide) => ({ wide, mix: mixed(wide) })).filter(({ mix }) => mix < ALIKE).sort((a, b) => a.mix - b.mix);
  const found = best?.wide ?? wides.find((wide) => {
    const sorts = columns(wide).map((column) => column.filter((cell) => !isBlank(cell)).map(isFigure));
    return sorts.every((column) => new Set(column).size < 2) && sorts.some((column) => column[0]);
  }) ?? 0;
  // « Item | Detail | Old price | New price »: a title may follow the usual ones, so twice as many columns are no contradiction.
  const usual = line.findIndex((cell) => !USUAL.test(fold(cell).trim()));
  return usual > 1 && line.length % usual === 0 && line.length > usual * 2 && (!found || found % usual) ? usual : found;
}

/** Rows that ran together, « Month | Visits | May | 31 | June | 40 », one under the other again. A second table on its own line is said in words. */
function apart(rows: string[][]): { rows: string[][]; said: string[] } {
  const [first = [], ...rest] = rows;
  // « ROW: Answer | Families | Yes | 49 », then « ROW: No | 37 »: the titles and the first row on one line.
  const under = rest[0]?.length ?? 0;
  if (under > 1 && first.length > under && first.length % under === 0 && rest.every((row) => row.length === under)) return { rows: [...inRows(first, under), ...rest], said: [] };
  const wides = rows.map(columnsIn);
  // Only the titles stand on their own line: the rows that ran together are cut to their number.
  if (!wides.length || wides.some((wide) => !wide)) return { rows: rows.flatMap((row) => (row.length > first.length && row.length % first.length === 0 ? inRows(row, first.length) : [row])), said: [] };
  return { rows: inRows(first, wides[0]!), said: rest.flatMap((row, i) => inRows(row, wides[i + 1]!).slice(1).map(inWords)) };
}

export const inWords = (row: string[]): string => row.filter((cell) => /[^\s:-]/.test(cell)).join(" : ");

/** « … | Yes | All prices include tax. »: words in a cell too many of the last row, or alone in it, are a remark under the table. */
function remarks(rows: string[][]): string[] {
  const [wide, last] = [rows[0]?.length ?? 0, rows.at(-1) ?? []];
  const beyond = rows.every((row) => row === last || row.length <= wide) && last.slice(wide).every((cell) => countOf(cell) > 2 && !isFigure(cell)) ? last.splice(wide) : [];
  const said: string[] = [];
  while (rows.length > 2) {
    const [words = "", ...others] = rows.at(-1)!;
    if (countOf(words) < 4 || !others.every(isBlank)) break;
    said.unshift(words);
    rows.pop();
  }
  return [...said, ...beyond];
}

function tableOf(rows: string[][]): Slide["table"] | undefined {
  const lines = rows.filter((row) => row.some(Boolean) && !row.every((cell) => /^[\s:-]*$/.test(cell)));
  if (lines.length < 2) return undefined;
  // A week and its hours make eight columns. One long row among short ones does not: its last words share a cell.
  const columns = Math.max(lines[0]!.length, Math.min(MAX_COLUMNS, Math.max(...lines.map((row) => row.length))));
  const even = lines.map((row) => Array.from({ length: columns }, (_, c) => (c === columns - 1 ? row.slice(c).filter(Boolean).join(" / ") : (row[c] ?? ""))));
  return columns < 2 ? undefined : { headers: even[0]!, rows: even.slice(1) };
}

/** Twenty prices do not stand on one slide: as many tables as it takes, of the same length when there may be more slides. */
export function partsOf(table: NonNullable<Slide["table"]>, even: boolean): Array<NonNullable<Slide["table"]>> {
  const { headers, rows } = table;
  const size = even ? Math.ceil(rows.length / Math.ceil(rows.length / MAX_ROWS)) : MAX_ROWS;
  return Array.from({ length: Math.ceil(rows.length / size) }, (_, i) => ({ headers, rows: rows.slice(i * size, (i + 1) * size) }));
}

/** Rows parted by an empty line: a second table when it has other columns, or titles of its own over its figures. */
export function tablesIn(rows: string[][], starts: number[], split: boolean): string[][][] {
  // Each line is a whole table: « ROW: Who | Brings | Ann | A pie | Bo | A kettle ». Without more slides, the second one is said in words.
  if (rows.every(columnsIn)) return split ? rows.map((row) => [row]) : [rows];
  const out: string[][][] = [];
  const cuts = [0, ...starts.filter((at) => at > 0 && at < rows.length), rows.length];
  for (const [i, from] of cuts.slice(0, -1).entries()) {
    const next = rows.slice(from, cuts[i + 1]);
    const [titles = [], ...under] = next;
    const before = out.at(-1);
    const own = !titles.some(isFigure) && (titles.length !== before?.[0]!.length || under.some((row) => row.some(isFigure)));
    if (before && !(own && before.length > 1 && next.length > 1)) before.push(...next);
    else out.push(next);
  }
  return out;
}

/** The table of a slide, and what its lines say that is no row of it. One row is no table: what it says stays, as a point. */
export function tableFrom(lines: string[][]): { table?: Slide["table"]; said: string[] } {
  // « ROW: Prices », then the rows: the name of the table, not its columns.
  const named = lines.findIndex((row) => row.filter((cell) => !isBlank(cell)).length > 1);
  const { rows, said } = apart(lines.slice(Math.max(named, 0)).map((row) => [...row]));
  const under = remarks(rows);
  const table = tableOf(rows);
  return { table, said: [...lines.slice(0, Math.max(named, 0)).map(inWords).filter(Boolean), ...(table ? [] : rows.map(inWords).filter(Boolean)), ...said, ...under] };
}

/** « ROW: Item | Before | Now | Rent = 40 $ = 45 $ | Power = 9 $ = 8 $ »: a whole table on one line, each « = » a new cell. */
export function rowsOf(cells: string[]): string[][] {
  const head = cells.findIndex((cell) => /\S\s+=\s+\S/.test(cell));
  const lines = cells.slice(head).map((cell) => cell.split(/\s+=\s+/));
  return head >= 2 && lines.every((line) => line.length >= 2 && line.length <= head) ? [cells.slice(0, head), ...lines] : [cells];
}

export const capital = (text: string): string => text.replace(/^\p{Ll}/u, (first) => first.toUpperCase());

/** What a table or a chart says it is about: « Trial cost item », « Deliveries a day ». One or two words over a column are no name. */
export function ownName({ table, chart }: Pick<Slide, "table" | "chart">): string {
  const said = (table?.headers[0] ?? (chart?.series.length === 1 ? chart.series[0]!.name : "")).replace(/\s*\([$€%]\)$/, "");
  return countOf(said) > (table ? 2 : 1) && !/^(?:series|série) \d+$/i.test(said) && said.length <= 60 ? capital(said) : "";
}

/**
 * « Prices | Item | Price », then the table with these titles: what a point says word for word is in the table or the
 * chart already. A point that says the name of a bar in full gives it to the bar.
 */
export function unrepeated(slide: Slide, stays: (point: string) => boolean): Slide {
  const { table, chart, bullets } = slide;
  const key = (text: string): string => fold(text).replace(/[\s:.]+$/, "").trim();
  const names = [...(table ? [...table.headers, ...table.rows.map((row) => row[0]!)] : []), ...(chart?.labels ?? [])].map(key).filter(Boolean);
  const again = bullets.filter((point) => names.includes(key(point)) && !stays(point));
  if (!again.length) return slide;
  const full = new Map((chart?.labels ?? []).flatMap((label) => bullets.filter((point) => !stays(point) && !/\d/.test(point) && countOf(point) <= 6 && key(point).startsWith(`${key(label)} `)).slice(0, 1).map((point) => [label, point] as const)));
  return {
    ...slide,
    bullets: bullets.filter((point) => !again.includes(point) && ![...full.values()].includes(point)),
    ...(chart ? { chart: { ...chart, labels: chart.labels.map((label) => full.get(label) ?? label) } } : {}),
  };
}
