import { languageOf } from "@cocoon/harness";
import { newId, parseInput, type DocOp, type LocaleCode, type Slide } from "@cocoon/shared";
import { alike, commas, inDollars, ofGiven, ofItsLine, tied, untied, workedOut, written, yearly } from "./deckFigures.js";
import { bare, worked } from "./deckMend.js";
import { capital, cutRows, inWords, ownName, rowsOf, tableFrom, tablesIn, unrepeated } from "./deckTable.js";
import { holds, partsOf } from "./deckRoom.js";
import { amountIn } from "./invoices/amounts.js";
import { slideOf } from "./draft.js";
import { clip, fold } from "./language.js";
import { stripMarks } from "./markdown.js";
import { numbersIn } from "./sheets.js";

/**
 * The lines a model writes for slides, read as they come:
 *   SLIDE: title | point | point     ROW: cell | cell     CHART: bar | what is counted | Jan = 12 | Feb = 15
 *   POINT: one more point     NOTES: what the speaker says     {=122/214*100} is worked out by code, anywhere.
 */
type Chart = NonNullable<Slide["chart"]>;
type Kind = "slide" | "row" | "chart" | "notes" | "point";

export const LEAD = /^[\s>*`#•-]*/;
/** « SLIDE: Prices | ROW: Group | Price »: all on one line. In capitals only: « Ligne : 418 555-0100 » is a point. */
const JOINED = /\s*\|\s*(?=\**(?:ROW|LIGNE|RANG[ÉE]E|CHART|GRAPH|GRAPHIQUE|NOTES?|POINT|PUCE|BULLET|(?:POINT|PUCE|BULLET)S(?=\s*:\s*[^\d\s]))\s*\d*\s*:)/;
const LINES: Array<[Kind, RegExp]> = [
  ["slide", /^(?:SLIDE|DIAPO(?:SITIVE)?)\s*\d*\s*[:.]\s*(.*)$/i],
  ["row", /^(?:ROW|LIGNE|RANG[ÉE]E)\s*\d*\s*:\s*(.*)$/i],
  ["chart", /^(?:CHART|GRAPH|GRAPHIQUE)\s*:\s*(.*)$/i],
  ["notes", /^NOTES?\s*:\s*(.*)$/i],
  // In capitals only: « Point : un seul » is what a slide says, and so is « POINTS: 42 ».
  ["point", /^(?:POINT|PUCE|BULLET|(?:POINT|PUCE|BULLET)S(?=\s*:\s*[^\d\s]))\s*\d*\s*:\s*(.*)$/],
];
const TYPES: Array<[Chart["type"], RegExp]> = [["line", /^(?:line|ligne|lignes|courbe)s?$/], ["pie", /^(?:pie|secteurs?|camembert|tarte|circulaire)$/], ["bar", /^(?:bars?|columns?|barres?|colonnes?|histogramme)$/]];

/** « SLIDE: Costs | pie | Rope = 5 | Paint = 9 »: a chart that is not said to be one. */
const UNSAID = /\|\s*((?:bars?|line|pie|barres?|courbe|secteurs?|camembert)\s*\|(?:[^|=]*\|)?(?:[^|={]+=[^|]*(?:\||$)){2}.*)$/i;
/** « Slide 3 » alone on its line, after the slides: what follows is for the person who speaks. */
const ASIDE = /^(?:slide|diapo(?:sitive)?)\s*(\d{1,2})\s*[:.–—-]?$/i;

/** « SLIDE: Pay | ROW below », « CHART below shows the months »: where the table is, said to nobody. */
const POINTER = /^(?:ROWS?|LIGNES?|CHART|GRAPH(?:IQUE)?)\s+(?:below|above|follows?|ci-dess(?:ous|us)|qui suit|suivantes?)(?:\s+(?:shows?|gives?|montre|donne|presente)\b[^\d]*)?\W*$/;

const MAX_POINTS = 8;
/** A slide holds so many lines, points and rows together, and a chart takes the place of seven. */
const ROOM = 11;
const CHART_ROOM = 7;

interface Point {
  value: number;
  /** Given, or worked out from what was given. */
  sure: boolean;
}

/** « 122 of 214 » said as 57: a share of two numbers that were given, as rounded as it is written. */
function isShare(value: number, shown: string, given: Set<number>): boolean {
  const step = 10 ** -(/[.,](\d+)/.exec(shown)?.[1]?.length ?? 0) / 2 + 1e-9;
  const all = [...given].filter((n) => n > 0).slice(0, 400);
  return all.some((whole) => all.some((part) => part <= whole && Math.abs((part / whole) * 100 - value) <= step));
}

function pointOf(typed: string, given: Set<number>, locale: LocaleCode, percent: boolean): Point | null {
  const formula = /\{\s*=\s*([^{}]+?)\s*\}/.exec(typed)?.[1];
  if (formula) {
    const value = worked(bare(formula));
    return value === null ? null : { value: Math.round(value * 100) / 100, sure: ofGiven(bare(formula), given) };
  }
  const plain = stripMarks(typed).trim();
  for (const language of [locale, locale === "fr" ? "en" : "fr"] as const) {
    const cell = parseInput(plain, language);
    if (typeof cell.value !== "number") continue;
    const share = cell.format === "percent";
    const value = share ? Math.round(cell.value * 1e6) / 1e4 : cell.value;
    return { value, sure: given.has(value) || ((share || percent) && isShare(value, plain, given)) };
  }
  // « 50 € », « 2 000 $ CAD »
  const amount = amountIn(plain, true);
  return amount === null ? null : { value: amount, sure: given.has(amount) };
}

/** A total or a gap of two others that are known, or what is left of a whole that is known. */
function follows(values: number[], sure: boolean[], i: number, given: Set<number>): boolean {
  const [value, others] = [values[i]!, values.filter((_, k) => k !== i && sure[k])];
  const same = (n: number): boolean => Math.abs(n - value) < 0.005;
  if (others.length === values.length - 1 && given.has(Math.round((others.reduce((a, b) => a + b, 0) + value) * 100) / 100)) return true;
  return others.some((a, k) => others.slice(k + 1).some((b) => same(a + b) || same(Math.abs(a - b))));
}

interface Drawn {
  chart: Chart;
  unsure: string[];
  said: string[];
  /** « Feb (about 15) »: the points that the chart leaves out. */
  unread: string[];
}

function chartOf(line: string, given: Set<number>, locale: LocaleCode, words: string, title: string, before?: Before): Drawn | null {
  const cells = line.split(/(?<!\\)\|/).map((p) => p.trim()).filter(Boolean);
  const type = TYPES.find(([, word]) => word.test(fold(cells[0] ?? "")))?.[0];
  // The whole is no part of itself.
  const all = cells.slice(type ? 1 : 0).filter((p) => type !== "pie" || before || !(TOTAL.test(fold(p)) && p.includes("=")));
  // « {=…} » holds an equals sign too: the first one of the part is the one that counts.
  const isValue = (p: string): boolean => /^[^={]+=/.test(p);
  const values = all.filter(isValue);
  // « Visits | Jan = 12 | Feb = 15 | Up by a quarter »: what comes after the values is a point of the slide.
  const said = all.findIndex(isValue) > 0 ? all.slice(all.findLastIndex(isValue) + 1) : [];
  const parts = all.slice(0, all.length - said.length);
  // « Cost of the project, $60,000 »: a comma inside a number parts nothing.
  const names = parts.filter((p) => !values.includes(p)).join(", ").split(/\s*;\s*|\s*,(?!\d{3}(?!\d))\s*/).filter(Boolean).map(stripMarks).map((name) => (name.includes("{") ? commas(workedOut(name, locale), locale) : name));
  const percent = /%|percent|pour ?cent|share|part\b/.test(fold(parts.filter((p) => !values.includes(p)).join(" ")));
  const labels: string[] = [];
  const rows: number[][] = [];
  const sure: boolean[][] = [];
  const unread: string[] = [];
  for (const part of values) {
    const at = part.indexOf("=");
    const label = stripMarks(part.slice(0, at).trim());
    const typed = part.slice(at + 1).trim();
    const several = names.length > 1 && !typed.includes(";") ? typed.split(/,\s+/) : typed.split(";");
    const points = several.map((one) => pointOf(one, given, locale, percent));
    if (!label) continue;
    if (points.some((p) => p === null)) {
      unread.push(`${label} (${clip(stripMarks(typed), 40)})`);
      continue;
    }
    labels.push(label);
    rows.push(points.map((p) => p!.value));
    sure.push(points.map((p) => p!.sure));
  }
  const count = Math.min(...rows.map((r) => r.length));
  if (labels.length < 2 || count < 1) return null;
  const series = Array.from({ length: count }, (_, i) => ({ name: (count === 1 ? names.join(", ") || title : names[i]) || (locale === "fr" ? `Série ${i + 1}` : `Series ${i + 1}`), values: rows.map((r) => r[i]!) }));
  series.forEach((one, s) => yearly(one.values, given).forEach((year, i) => (sure[i]![s] ||= year || ofItsLine(labels[i]!, one.values[i]!, words))));
  const unsure = labels.flatMap((label, i) => {
    const wrong = series.filter((one, s) => !sure[i]![s] && !follows(one.values, sure.map((row) => row[s]!), i, given));
    return wrong.length ? [`${label} = ${wrong.map((one) => written(one.values[i]!, locale)).join(" / ")}`] : [];
  });
  // Shares that make more than a whole are not parts of one: several answers were possible.
  const whole = series[0]!.values.reduce((a, b) => a + b, 0);
  const was = (text: string): string => before?.texts.get(text) ?? text;
  const parted = type === "pie" && count === 1 && series[0]!.values.every((v) => v >= 0) && !(percent && Math.abs(whole - 100) > 2);
  const chart = { type: type === "pie" && !parted && !before ? "bar" as const : (type ?? "bar"), labels: labels.map(was), series: series.map((one) => ({ ...one, name: was(one.name) })) };
  return { chart, unsure, said, unread };
}

/** What the columns of a table add up to, when each figure in them was given: a chart may show it. */
function sumsOf(table: Table, given: Set<number>, locale: LocaleCode): number[] {
  return table.headers.flatMap((_, c) => {
    const column = table.rows.filter((row) => !TOTAL.test(fold(row[0] ?? ""))).map((row) => pointOf(row[c] ?? "", given, locale, false));
    return column.every((p) => p?.sure) ? [Math.round(column.reduce((all, p) => all + p!.value, 0) * 100) / 100] : [];
  });
}

/** A whole paragraph as the only point of a slide is read by nobody: its sentences are the points. */
function shorter(point: string): string[] {
  const all = point.split(/(?<=[.!?…])\s+(?=[\p{Lu}\d«“"])/u);
  return all.length > 2 && all.every((one) => one.split(/\s+/).length > 2) ? all.map((one) => one.replace(/(?<!\.)\.$/, "")) : [point];
}

type Table = NonNullable<Slide["table"]>;
type Drawing = Pick<Slide, "table" | "chart">;
const TOTAL = /^\W*(?:sub-?|sous-)?tota(?:l|ls|ux)\b/;

interface Open {
  line: string;
  rows: string[];
  /** The rows that came after an empty line: a second table may start there. */
  starts: number[];
  charts: string[];
  notes: string[];
}

/** The deck that is being changed, by the lines it was shown in: what is given back word for word is what it was. */
export interface Before {
  tables: ReadonlyMap<string, NonNullable<Slide["table"]>>;
  charts: ReadonlyMap<string, Chart>;
  /** The texts of its slides, as they were. */
  texts: ReadonlyMap<string, string>;
  /** The numbers of columns of its tables, and their titles. */
  wides: ReadonlySet<number>;
  heads: ReadonlySet<string>;
  /** One of its slides has a table and a chart. */
  both: boolean;
}

/** Lines as one key: the spaces between words say nothing. */
export const keyOf = (lines: string[]): string => lines.map((line) => line.replace(/\s+/g, " ").trim()).join("\n");

/** What had no room in the number of slides that was asked for: a slide of its own, after another. */
export interface Over {
  after: string;
  slide: Slide;
  /** The slide with the rows before these, of the same table. */
  rest?: string;
}

const titleOf = (line: string): string => stripMarks(line.split("|")[0]!).trim();
const goesOn = (title: string, speaks: LocaleCode): string => `${title} (${speaks === "fr" ? "suite" : "continued"})`;

export interface DeckOptions {
  /** The first slide is the title page of a new deck. */
  cover?: boolean;
  /** Notes nobody asked for are not kept: they say what no slide shows, and nobody reads them again. */
  notes?: boolean;
  /** The person asked for a chart: until one is drawn, it goes before the table of its slide. */
  chart?: boolean;
  /** The amounts that were given in dollars: what is worked out from them is in dollars too. */
  dollars?: ReadonlySet<number>;
  /** What was given, line by line: the net of an activity comes from the line of that activity. */
  words?: string;
  /** What has no room on its slide gets the next one. Not when the person said how many slides there are. */
  split?: boolean;
  before?: Before;
  /** The slides of the person hold as much as they like: no table and no list is parted. */
  free?: boolean;
}

export class DeckReader {
  /** Values of charts that nobody gave. */
  readonly unsure: string[] = [];
  /** Points of charts that hold no number. */
  readonly unread: string[] = [];
  /** What had no room, when the number of slides was said. */
  readonly over: Over[] = [];
  private readonly ids: string[] = [];
  private readonly asides = new Map<number, string[]>();
  private aside = 0;
  private readonly drawings: Drawing[] = [];
  private line = "";
  private open: Open | null = null;
  private readonly given: Set<number>;
  private readonly dollars: Set<number>;
  private last: Kind | null = null;
  /** What the open slide held at the last empty line, and whether empty lines part the slides. */
  private held: { line: string; rows: number; charts: number } | null = null;
  private empty = false;
  private spaced = false;

  private cover: boolean;
  private wantsChart: boolean;

  constructor(given: Set<number>, private readonly locale: LocaleCode, private readonly options: DeckOptions = {}) {
    this.given = new Set(given);
    this.dollars = new Set(options.dollars);
    this.cover = options.cover ?? false;
    this.wantsChart = options.chart ?? false;
  }

  push(delta: string): Slide[] {
    const out: Slide[] = [];
    this.line += delta;
    for (let at = this.line.indexOf("\n"); at >= 0; at = this.line.indexOf("\n")) {
      this.takeAll(this.line.slice(0, at), out);
      this.line = this.line.slice(at + 1);
    }
    return out;
  }

  end(): Slide[] {
    const out: Slide[] = [];
    this.takeAll(this.line, out);
    this.line = "";
    this.close(out);
    return out;
  }

  private takeAll(raw: string, out: Slide[]): void {
    const parts: string[] = [];
    // « NOTE: bring a hat » was a point of the slide before.
    for (const part of raw.split(JOINED)) if (parts.length && this.knows(part.split("|")[0]!)) parts.push(`${parts.pop()} | ${part}`); else parts.push(part);
    for (const part of parts) {
      this.take(part, out);
      this.empty = false;
    }
    this.empty = !raw.trim();
    if (this.empty) this.held = this.open && { line: this.open.line, rows: this.open.rows.length, charts: this.open.charts.length };
  }

  /** Slides parted by empty lines, and a table right above the next SLIDE: it is for that one. */
  private ahead(): Pick<Open, "rows" | "charts"> {
    const { open, held } = this;
    if (!open || !held || !this.spaced || held.line !== open.line) return { rows: [], charts: [] };
    return { rows: open.rows.splice(held.rows), charts: open.charts.splice(held.charts) };
  }

  private take(raw: string, out: Slide[]): void {
    const line = raw.replace(LEAD, "").replace(/\*\*(?=\s*:)|(?<=:)\*\*/g, "").replace(/`\s*$/, "").trim();
    // « ## Slide 1: Safety » is a heading of Markdown, its points come on the next lines.
    const heading = /^\s*#/.test(raw) && !raw.includes("|");
    const [kind, words] = heading ? [null, ""] : read(line);
    const about = this.open && this.empty ? Number(ASIDE.exec(line)?.[1]) : 0;
    if (about && about <= this.ids.length + 1) this.aside = about;
    else if (kind === "slide") this.aside = 0;
    else if (this.aside && line) this.asides.set(this.aside, [...(this.asides.get(this.aside) ?? []), stripMarks(this.said(words))]);
    if (this.aside) return;
    if (kind === "slide") {
      if (this.open && this.empty) this.spaced = true;
      const above = this.ahead();
      this.close(out);
      const [, chart] = (!this.options.before && UNSAID.exec(words)) || [];
      if (chart) above.charts.push(chart);
      this.open = { line: chart ? words.slice(0, -chart.length).replace(/\|\s*$/, "") : words, ...above, starts: [], notes: [] };
    } else if (!this.open) return;
    if (this.empty && kind !== "slide") this.open.starts.push(this.open.rows.length);
    if (kind === "slide") this.last = kind;
    else if (kind === "row") this.open.rows.push(words);
    else if (kind === "chart") this.open.charts.push(words);
    else if (kind === "notes") this.open.notes.push(words);
    else if (kind === "point") this.point(words);
    else if (/^\s*\|.*\|\s*$/.test(raw)) this.open.rows.push(raw);
    // Under a slide or its chart, « | point | point » and plain words go on with the slide.
    else if ((this.last === "slide" || this.last === "chart") && !heading && /^\s*\|?\s*\S/.test(raw) && !/^\s*(?:```|\d+[.)]\s)/.test(raw)) for (const one of line.replace(/^\|\s*/, "").split(/\s*\|\s*/).filter(Boolean)) this.point(one);
    // « ROW: » is often written before the first row only.
    else if (this.last === "row" && line.includes("|") && !heading && !/^\s*[-*•]\s/.test(raw)) this.open.rows.push(line);
    else if (this.last === "notes" && line && !/^```/.test(raw.trim())) this.open.notes.push(line);
    else if (/^\s*(?:[-*•]|\d+[.)])\s+\S/.test(raw)) this.point(line.replace(/^\d+[.)]\s+/, ""));
    if (kind || (!line && this.last !== "row")) this.last = kind;
  }

  private point(words: string): void {
    this.open!.line += ` | ${words.replace(/\|/g, "/")}`;
  }

  /** A text of the deck that is changed. */
  private readonly knows = (text: string): boolean => this.options.before?.texts.has(untied(text).trim()) ?? false;
  private readonly was = (text: string): string => this.options.before?.texts.get(untied(text).trim()) ?? text;

  /** The tables of the open slide, a long one in parts, and what its rows say that is no row of one. */
  private tables({ line, rows: lines, starts: at }: Open): { tables: Table[][]; said: string[] } {
    const { before, split } = this.options;
    const kept = before?.tables.get(keyOf(lines));
    if (kept) return { tables: [[kept]], said: [] };
    const [rows, starts]: [string[][], number[]] = [[], []];
    for (const [i, cells] of cutRows(lines).entries()) {
      if (at.includes(i)) starts.push(rows.length);
      rows.push(...rowsOf(cells.map((cell) => this.said(cell))));
    }
    const even = rows.filter((row) => !row.every((cell) => /^:?-{2,}:?$/.test(cell)));
    const wide = even[0]?.length ?? 0;
    // As many cells in every row as in a table of the deck: it is that one, with other words. The titles of another table start that one.
    if (even.length > 1 && before?.wides.has(wide) && even.every((row) => row.length === wide)) {
      const cuts = [0, ...even.flatMap((row, i) => (i && before.heads.has(keyOf(row)) ? [i] : [])), even.length];
      return { tables: cuts.slice(1).map((end, i) => [{ headers: even[cuts[i]!]!, rows: even.slice(cuts[i]! + 1, end) }]), said: [] };
    }
    const read = tablesIn(rows, starts, split ?? false).map(tableFrom);
    const tables = read.flatMap((one) => one.table ?? []);
    for (const table of tables) {
      this.drawings.push({ table });
      for (const sum of sumsOf(table, this.given, this.locale)) this.given.add(sum);
    }
    if (this.options.free) return { tables: tables.map((table) => [table]), said: read.flatMap((one) => one.said) };
    const [title, points] = [titleOf(line), line.split("|").slice(1).some((one) => one.trim())];
    const next = goesOn(title, languageOf(line, this.locale));
    // The points that have no room over it keep the title for themselves.
    return { tables: tables.map((table, i) => partsOf(table, split ?? false, [i || (split && points) ? next : title, next])), said: read.flatMap((one) => one.said) };
  }

  /** The figures of the open slide, in the language of its words: the deck may not be in that of the person. */
  private said(text: string): string {
    if (this.knows(text)) return this.was(text);
    const speaks = languageOf(this.open?.line ?? "", this.locale);
    const shown = commas(workedOut(text, speaks, this.dollars), speaks);
    // What is worked out from given figures is given from there on, and in dollars when they are.
    for (const [, sum] of text.matchAll(/\{\s*=\s*([^{}]+?)\s*\}/g)) {
      const [formula, value] = [bare(sum!), worked(bare(sum!))];
      if (value === null || !ofGiven(formula, this.given)) continue;
      const result = Math.round(Math.abs(value) * 100) / 100;
      if (inDollars(formula, this.dollars)) this.dollars.add(result);
      this.given.add(result);
    }
    return shown;
  }

  /** Whether a table has its place among the points of its slide: they say its figures already, or say its rows from now on. */
  private toldOf({ rows }: Table, open: Open, said: string[]): boolean {
    if (rows.length > MAX_POINTS) return false;
    const points = numbersIn(open.line);
    const figures = rows.flatMap((row) => row.flatMap((cell) => [...numbersIn(cell)]));
    if (!figures.length || !figures.every((n) => points.has(n))) said.push(...rows.map(inWords));
    return true;
  }

  private close(out: Slide[]): void {
    const { open } = this;
    if (!open) return;
    const { before, free, split } = this.options;
    const speaks = languageOf(open.line, this.locale);
    const read = this.tables(open);
    let [own = [], ...later] = read.tables;
    const drawn = open.charts.flatMap((line) => {
      const same = before?.charts.get(keyOf([line]));
      return same ? { chart: same, unsure: [], said: [], unread: [] } : (chartOf(line, this.given, this.locale, this.options.words ?? "", titleOf(open.line), before) ?? []);
    });
    // « The budget and the dates on one slide »: a slide draws one table, the short one after it is said in points, once.
    if (free) later = later.map((parts) => parts.filter((table) => !this.toldOf(table, open, read.said)));
    const line = open.line.split("|").filter((one, i) => !i || this.knows(one) || !POINTER.test(one.trim())).map((one) => (this.knows(one) ? one : this.said(one)));
    const slide = slideOf([...line, ...drawn.flatMap((one) => one.said).map((one) => this.said(stripMarks(one))), ...read.said].join(" | "), this.cover, Infinity);
    const notes = this.options.notes === false ? "" : open.notes.map((n) => stripMarks(this.said(n))).filter(Boolean).join("\n").slice(0, 2000);
    this.open = null;
    if (!slide) return void this.ids.push("");
    let charts = drawn.map((one) => one.chart);
    this.drawings.push(...charts.map((chart) => ({ chart })));
    // One slide draws one of the two. The one that says no more than the other goes.
    const kept = Boolean(before?.tables.has(keyOf(open.rows)));
    const both = Boolean(before?.both && own.length && charts.length) && (free || kept || holds(own[0]!, { title: slide.title, points: slide.bullets, chart: true }));
    if (own.length && charts.length && !both) {
      const inChart = new Set(charts.flatMap((one) => one.series.flatMap((s) => s.values)));
      const figures = own.flatMap((table) => table.rows).flatMap((row) => row.flatMap((one) => [...numbersIn(one)]));
      if (figures.length > 0 && figures.every((n) => inChart.has(n))) own = [];
      else if (!this.wantsChart && [...inChart].every((n) => figures.includes(n))) charts = [];
    }
    if (charts.length) {
      this.unsure.push(...drawn.flatMap((one) => one.unsure));
      this.unread.push(...drawn.flatMap((one) => one.unread));
    }
    const rowsBefore = new Map<Slide["table"], Slide["table"]>();
    const drawings = (parts: Table[]): Drawing[] => {
      const all = parts.map((part) => alike(part, speaks, this.knows));
      all.forEach((table, i) => i && rowsBefore.set(table, all[i - 1]));
      return all.map((table) => ({ table }));
    };
    const [tables, chartsOf, others] = [drawings(own), charts.map((chart): Drawing => ({ chart })), later.flatMap(drawings)];
    // The chart that was asked for goes first, when there is room for one of the two only.
    const all = !split && !free && this.wantsChart ? [...chartsOf, ...tables, ...others] : [...tables, ...chartsOf, ...others];
    if (charts.length) this.wantsChart = false;
    const { table: ownTable, chart: ownChart, ...words } = unrepeated({ ...slide, title: this.was(slide.title), bullets: slide.bullets.map(this.was), id: newId("s"), notes, ...all[0] }, this.knows);
    if (all.length) all[0] = ownTable ? { table: ownTable } : { chart: ownChart };
    if (both) all[0] = { ...all[0], ...all.splice(tables.length, 1)[0] };
    const [first, ...next] = this.laid(words, all, speaks, free || kept);
    out.push(this.onOneLine(first!, speaks));
    this.ids.push(first!.id);
    if (split || free) out.push(...next.map((one) => this.onOneLine(one, speaks)));
    else {
      const laid = [first!, ...next];
      next.forEach((one, i) => {
        const rest = one.table && laid.find(({ table }) => table && table === rowsBefore.get(one.table))?.id;
        this.over.push({ after: laid[i]!.id, slide: this.onOneLine(one, speaks), ...(rest ? { rest } : {}) });
      });
    }
    this.cover = false;
  }

  /** The slide with its amounts and its hours each on one line. What the person has stays as it is. */
  private onOneLine(slide: Slide, speaks: LocaleCode): Slide {
    const theirs = new Set(this.options.before?.texts.values());
    const own = (text: string): string => (theirs.has(text) ? text : tied(text, speaks));
    const { table } = slide;
    return { ...slide, title: own(slide.title), bullets: slide.bullets.map(own), ...(table ? { table: { ...table, headers: table.headers.map(own), rows: table.rows.map((row) => row.map(own)) } } : {}) };
  }

  /** The slide with what it draws, then what has no room there. `whole`: it is as the person has it, and stays so. */
  private laid(slide: Slide, drawings: Drawing[], speaks: LocaleCode, whole = false): Slide[] {
    const [first, ...others] = drawings;
    const go = (title: string): string => goesOn(title, speaks);
    const { split } = this.options;
    const points = (from: Slide, most: number): Slide[] => {
      const { bullets } = from;
      if (whole || bullets.length <= most) return [from];
      const size = split ? Math.ceil(bullets.length / Math.ceil(bullets.length / MAX_POINTS)) : most;
      const rest = Array.from({ length: Math.ceil((bullets.length - size) / MAX_POINTS) }, (_, i) => bullets.slice(size + i * MAX_POINTS, size + (i + 1) * MAX_POINTS));
      return [{ ...from, bullets: bullets.slice(0, size) }, ...rest.map((some) => ({ id: newId("s"), layout: "content" as const, title: go(from.title), bullets: some, notes: "", author: "cocoon" as const }))];
    };
    if (!first) return points({ ...slide, bullets: slide.bullets.length < 3 ? slide.bullets.flatMap((one) => (this.knows(one) ? [one] : shorter(one))) : slide.bullets }, MAX_POINTS);
    const drawn = (from: Slide, one: Drawing): Slide => ({ ...from, ...one, layout: one.table ? "table" : "chart" });
    const named = new Set<string>();
    const next = (one: Drawing): Slide => {
      // After the title page: « Payday, Hours, Late entry », what the table speaks of.
      const name = ownName(one) || capital(one.table ? one.table.rows.map((row) => row[0]).filter(Boolean).join(", ") : one.chart!.series[0]!.name);
      const own = this.cover && name && name.length <= 60 ? name : "";
      const title = own && !named.has(own) ? own : go(own || slide.title);
      named.add(own);
      // The rows were counted under the title that goes on: a longer name does not take the place of one.
      const long = one.table && !holds(one.table, { title }) && holds(one.table, { title: go(slide.title) });
      return drawn({ ...slide, id: newId("s"), title: long ? go(slide.title) : title, bullets: [], notes: "" }, one);
    };
    const room = Math.max(3, ROOM - (first.table ? first.table.rows.length + 1 : CHART_ROOM));
    const full = slide.bullets.length > (this.cover ? 0 : room) || (first.table && !holds(first.table, { title: slide.title, points: slide.bullets }));
    if (split && !whole && slide.bullets.length && full) return [...points(slide, MAX_POINTS), ...drawings.map(next)];
    named.add(ownName(first));
    const [on, ...rest] = points(slide, room);
    return [drawn(on!, first), ...rest, ...others.map(next)];
  }

  /** What was written for the person who speaks after the deck, under « Slide 3 »: the notes of that slide. */
  spoken(slides: Slide[]): DocOp[] {
    return slides.flatMap((slide) => {
      const words = this.asides.get(this.ids.indexOf(slide.id) + 1)?.join("\n");
      return words && !slide.notes ? [{ op: "replace_slide", slideId: slide.id, slide: { ...slide, notes: words.slice(0, 2000) } }] : [];
    });
  }

  /** « Visits: July, August »: what a table of the deck has and its chart leaves out. */
  leftOut(): string[] {
    const name = (text: string): string => fold(text).trim();
    return this.drawings.flatMap(({ chart }) => {
      const labels = new Set(chart?.labels.map(name));
      const table = chart && this.drawings.find((one) => one.table && one.table.rows.filter((row) => labels.has(name(row[0]!))).length === labels.size)?.table;
      const missing = table?.rows.filter((row) => !labels.has(name(row[0]!)) && !TOTAL.test(name(row[0]!)) && row.slice(1).some((cell) => /\d/.test(cell))).map((row) => row[0]!) ?? [];
      return missing.length ? [`${chart!.series.map((one) => one.name).join(", ")} (${missing.join(", ")})`] : [];
    });
  }
}

export function read(line: string): [Kind, string] | [null, string] {
  for (const [kind, pattern] of LINES) {
    const m = pattern.exec(line);
    if (m) return [kind, m[1]!.trim()];
  }
  return [null, line];
}

const SPOKEN = new RegExp([
  "speaker'?s? notes?|speaking notes|talking points|notes? (?:for the speaker|(?:under|for|on|with|to) (?:each|every|all|the) slides?)",
  "(?:what|something) (?:to|i|we) (?:(?:should|will|can|could|must|have to|need to) )?say|(?:a|the|my) script|script for",
  "notes? (?:de l'|du |de la |de |pour l'|pour la |pour le )?(?:orateur|oratrice|presentat(?:eur|rice|ion))|notes? (?:sous|pour|a|dans|avec) (?:chaque|toutes les|les|la) diapo\\w*",
  "(?:ce que|quoi) (?:(?:je|on|nous) )?(?:(?:vais|va|dois|doit|peux|peut|devrais|pourrais) )?(?:dire|dis|dit)\\b|texte a dire",
].join("|"));
/** « With what I should say on each slide »; « from my notes » is what the slides are made of. */
export const asksNotes = (request: string): boolean => SPOKEN.test(fold(request).replace(/’/g, "'"));

/** « With a chart », not « without charts » nor « an org chart ». */
export const asksChart = (request: string): boolean =>
  /(?<!\b(?:no|without|not|sans|pas de|aucun|org|flow|organization|organizational) (?:any |a |des )?)\b(?:charts?|graphs?|graphiques?|histogram(?:me)?s?|camemberts?)\b/.test(fold(request));
