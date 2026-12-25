import { newId, parseInput, type DocOp, type LocaleCode, type Slide } from "@cocoon/shared";
import { alike, bare, commas, inDollars, ofGiven, ofItsLine, worked, workedOut, written, yearly } from "./deckFigures.js";
import { capital, ownName, rowsOf, tableFrom, tablesIn, unrepeated } from "./deckTable.js";
import { slideOf } from "./draft.js";
import { fold, languageOf } from "./language.js";
import { cellsOf, stripMarks } from "./markdown.js";
import { numbersIn } from "./sheets.js";

/**
 * The lines a model writes for slides, read as they come:
 *   SLIDE: title | point | point     ROW: cell | cell     CHART: bar | what is counted | Jan = 12 | Feb = 15
 *   POINT: one more point     NOTES: what the speaker says     {=122/214*100} is worked out by code, anywhere.
 */
type Chart = NonNullable<Slide["chart"]>;
type Kind = "slide" | "row" | "chart" | "notes" | "point";

const LEAD = /^[\s>*`#•-]*/;
/** « SLIDE: Prices | ROW: Group | Price »: all on one line. In capitals only: « Ligne : 418 555-0100 » is a point. */
const JOINED = /\s*\|\s*(?=\**(?:ROW|LIGNE|RANG[ÉE]E|CHART|GRAPH|GRAPHIQUE|NOTES?|POINT|PUCE|BULLET)\s*\d*\s*:)/;
const LINES: Array<[Kind, RegExp]> = [
  ["slide", /^(?:SLIDE|DIAPO(?:SITIVE)?)\s*\d*\s*[:.]\s*(.*)$/i],
  ["row", /^(?:ROW|LIGNE|RANG[ÉE]E)\s*\d*\s*:\s*(.*)$/i],
  ["chart", /^(?:CHART|GRAPH|GRAPHIQUE)\s*:\s*(.*)$/i],
  ["notes", /^NOTES?\s*:\s*(.*)$/i],
  // In capitals only: « Point : un seul » is what a slide says.
  ["point", /^(?:POINT|PUCE|BULLET)\s*\d*\s*:\s*(.*)$/],
];
const TYPES: Array<[Chart["type"], RegExp]> = [["line", /^(?:line|ligne|lignes|courbe)s?$/], ["pie", /^(?:pie|secteurs?|camembert|tarte|circulaire)$/], ["bar", /^(?:bars?|columns?|barres?|colonnes?|histogramme)$/]];

/** « SLIDE: Pay | ROW below », « CHART below shows the months »: where the table is, said to nobody. */
const POINTER = /^(?:ROWS?|LIGNES?|CHART|GRAPH(?:IQUE)?)\s+(?:below|above|follows?|ci-dess(?:ous|us)|qui suit|suivantes?)(?:\s+(?:shows?|gives?|montre|donne|presente)\b[^\d]*)?\W*$/;

const MAX_POINTS = 8;
/** A slide holds so many lines, points and rows together, and a chart takes the place of six. */
const ROOM = 10;
const CHART_ROOM = 6;
const MAX_LABELS = 24;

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
  return null;
}

/** A total or a gap of two others that are known, or what is left of a whole that is known. */
function follows(values: number[], sure: boolean[], i: number, given: Set<number>): boolean {
  const [value, others] = [values[i]!, values.filter((_, k) => k !== i && sure[k])];
  const same = (n: number): boolean => Math.abs(n - value) < 0.005;
  if (others.length === values.length - 1 && given.has(Math.round((others.reduce((a, b) => a + b, 0) + value) * 100) / 100)) return true;
  return others.some((a, k) => others.slice(k + 1).some((b) => same(a + b) || same(Math.abs(a - b))));
}

function chartOf(line: string, given: Set<number>, locale: LocaleCode, words: string): { chart: Chart; unsure: string[]; said: string[] } | null {
  const all = line.split(/(?<!\\)\|/).map((p) => p.trim()).filter(Boolean);
  const type = TYPES.find(([, word]) => word.test(fold(all[0] ?? "")))?.[0];
  if (type) all.shift();
  // « {=…} » holds an equals sign too: the first one of the part is the one that counts.
  const isValue = (p: string): boolean => /^[^={]+=/.test(p);
  const values = all.filter(isValue);
  // « Visits | Jan = 12 | Feb = 15 | Up by a quarter »: what comes after the values is a point of the slide.
  const said = all.findIndex(isValue) > 0 ? all.slice(all.findLastIndex(isValue) + 1) : [];
  const parts = all.slice(0, all.length - said.length);
  // « Cost of the project, $60,000 »: a comma inside a number parts nothing.
  const names = parts.filter((p) => !values.includes(p)).join(", ").split(/\s*;\s*|\s*,(?!\d{3}(?!\d))\s*/).filter(Boolean).map(stripMarks);
  const percent = /%|percent|pour ?cent|share|part\b/.test(fold(parts.filter((p) => !values.includes(p)).join(" ")));
  const labels: string[] = [];
  const rows: number[][] = [];
  const sure: boolean[][] = [];
  for (const part of values.slice(0, MAX_LABELS)) {
    const at = part.indexOf("=");
    const label = stripMarks(part.slice(0, at).trim());
    const typed = part.slice(at + 1).trim();
    const several = names.length > 1 && !typed.includes(";") ? typed.split(/,\s+/) : typed.split(";");
    const points = several.map((one) => pointOf(one, given, locale, percent));
    if (!label || points.some((p) => p === null)) continue;
    labels.push(label);
    rows.push(points.map((p) => p!.value));
    sure.push(points.map((p) => p!.sure));
  }
  const count = Math.min(...rows.map((r) => r.length));
  if (labels.length < 2 || count < 1) return null;
  const series = Array.from({ length: count }, (_, i) => ({ name: (count === 1 ? names.join(", ") : names[i]) || (locale === "fr" ? `Série ${i + 1}` : `Series ${i + 1}`), values: rows.map((r) => r[i]!) }));
  series.forEach((one, s) => yearly(one.values, given).forEach((year, i) => (sure[i]![s] ||= year || ofItsLine(labels[i]!, one.values[i]!, words))));
  const unsure = labels.flatMap((label, i) => {
    const wrong = series.filter((one, s) => !sure[i]![s] && !follows(one.values, sure.map((row) => row[s]!), i, given));
    return wrong.length ? [`${label} = ${wrong.map((one) => written(one.values[i]!, locale)).join(" / ")}`] : [];
  });
  // Shares that make more than a whole are not parts of one: several answers were possible.
  const whole = series[0]!.values.reduce((a, b) => a + b, 0);
  const parted = type === "pie" && count === 1 && series[0]!.values.every((v) => v >= 0) && !(percent && Math.abs(whole - 100) > 2);
  return { chart: { type: type === "pie" && !parted ? "bar" : (type ?? "bar"), labels, series }, unsure, said };
}

/** What the columns of a table add up to, when each figure in them was given: a chart may show it. */
function sumsOf(table: Slide["table"] | undefined, given: Set<number>, locale: LocaleCode): number[] {
  return (table?.headers ?? []).flatMap((_, c) => {
    const column = table!.rows.filter((row) => !/^\W*(?:sub-?|sous-)?tota(?:l|ls|ux)\b/.test(fold(row[0] ?? ""))).map((row) => pointOf(row[c] ?? "", given, locale, false));
    return column.every((p) => p?.sure) ? [Math.round(column.reduce((all, p) => all + p!.value, 0) * 100) / 100] : [];
  });
}

/** A whole paragraph as the only point of a slide is read by nobody: its sentences are the points. */
function shorter(point: string): string[] {
  const all = point.split(/(?<=[.!?…])\s+(?=[\p{Lu}\d«“"])/u);
  return all.length > 2 && all.every((one) => one.split(/\s+/).length > 2) ? all.map((one) => one.replace(/(?<!\.)\.$/, "")) : [point];
}

type Drawing = Pick<Slide, "table" | "chart">;

interface Open {
  line: string;
  rows: string[][];
  /** The rows that came after an empty line: a second table may start there. */
  starts: number[];
  charts: string[];
  notes: string[];
}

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
}

export class DeckReader {
  /** Values of charts that nobody gave. */
  readonly unsure: string[] = [];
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
    for (const part of raw.split(JOINED)) this.take(part, out);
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
    if (kind === "slide") {
      if (this.open && this.empty) this.spaced = true;
      const above = this.ahead();
      this.close(out);
      this.open = { line: words, ...above, starts: [], notes: [] };
    } else if (!this.open) return;
    if (this.empty && kind !== "slide") this.open.starts.push(this.open.rows.length);
    if (kind === "slide") this.last = kind;
    else if (kind === "row") this.open.rows.push(...rowsOf(this.cells(words)));
    else if (kind === "chart") this.open.charts.push(words);
    else if (kind === "notes") this.open.notes.push(words);
    else if (kind === "point") this.point(words);
    else if (/^\s*\|.*\|\s*$/.test(raw)) this.open.rows.push(this.cells(raw.trim().replace(/^\||\|$/g, "")));
    // Under a slide or its chart, « | point | point » and plain words go on with the slide.
    else if ((this.last === "slide" || this.last === "chart") && !heading && /^\s*\|?\s*\S/.test(raw) && !/^\s*(?:```|\d+[.)]\s)/.test(raw)) for (const one of line.replace(/^\|\s*/, "").split(/\s*\|\s*/).filter(Boolean)) this.point(one);
    // « ROW: » is often written before the first row only.
    else if (this.last === "row" && line.includes("|") && !heading && !/^\s*[-*•]\s/.test(raw)) this.open.rows.push(this.cells(line));
    else if (this.last === "notes" && line && !/^```/.test(raw.trim())) this.open.notes.push(line);
    else if (/^\s*(?:[-*•]|\d+[.)])\s+\S/.test(raw)) this.point(line.replace(/^\d+[.)]\s+/, ""));
    if (kind || (!line && this.last !== "row")) this.last = kind;
  }

  private point(words: string): void {
    this.open!.line += ` | ${words.replace(/\|/g, "/")}`;
  }

  private cells(line: string): string[] {
    return cellsOf(line).map((cell) => this.said(cell));
  }

  /** The figures of the open slide, in the language of its words: the deck may not be in that of the person. */
  private said(text: string): string {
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

  private close(out: Slide[]): void {
    const { open } = this;
    if (!open) return;
    const speaks = languageOf(open.line, this.locale);
    const [rows = [], ...others] = this.options.split ? tablesIn(open.rows, open.starts) : [open.rows];
    const read = tableFrom(rows);
    let { table } = read;
    for (const sum of sumsOf(table, this.given, this.locale)) this.given.add(sum);
    // Two charts and no SLIDE between them: each gets its slide, when there may be one more.
    const drawn = open.charts.flatMap((line) => chartOf(line, this.given, this.locale, this.options.words ?? "") ?? []).slice(0, this.options.split ? undefined : 1);
    const points = [...drawn.flatMap((one) => one.said).map((one) => this.said(stripMarks(one))), ...read.said];
    const slide = slideOf([...open.line.split("|").filter((one, i) => !i || !POINTER.test(one.trim())).map((one) => this.said(one)), ...points].join(" | "), this.cover);
    const notes = this.options.notes === false ? "" : open.notes.map((n) => stripMarks(this.said(n))).filter(Boolean).join("\n").slice(0, 2000);
    this.open = null;
    if (!slide) return;
    let charts = drawn.map((one) => one.chart);
    // One slide draws one of the two. A table that says no more than the chart goes.
    if (table && charts.length) {
      const inChart = new Set(charts.flatMap((one) => one.series.flatMap((s) => s.values)));
      const figures = table.rows.flatMap((row) => row.flatMap((one) => [...numbersIn(one)]));
      if ((figures.length > 0 && figures.every((n) => inChart.has(n))) || (this.wantsChart && !this.options.split)) table = undefined;
      else if (!this.options.split || (!this.wantsChart && [...inChart].every((n) => figures.includes(n)))) charts = [];
    }
    if (charts.length) {
      this.unsure.push(...drawn.flatMap((one) => one.unsure));
      this.wantsChart = false;
    }
    const all: Drawing[] = [...(table ? [{ table }] : []), ...charts.map((chart) => ({ chart })), ...others.map((one) => ({ table: tableFrom(one).table })).filter((one) => one.table)];
    const [first, ...rest] = all.map((one) => (one.table ? { table: alike(one.table, speaks) } : one));
    const { table: ownTable, chart: ownChart, ...words } = unrepeated({ ...slide, id: slide.id || newId("s"), notes, ...first });
    out.push(...this.laid(words, first ? [ownTable ? { table: ownTable } : { chart: ownChart }, ...rest] : [], speaks));
    this.cover = false;
  }

  /** The slide with what it draws; what has no room there comes on the next ones. */
  private laid(slide: Slide, drawings: Drawing[], speaks: LocaleCode): Slide[] {
    const [first, ...others] = drawings;
    if (!first) return [{ ...slide, bullets: (slide.bullets.length < 3 ? slide.bullets.flatMap(shorter) : slide.bullets).slice(0, MAX_POINTS) }];
    const room = Math.max(3, ROOM - (first.table ? first.table.rows.length + 1 : CHART_ROOM));
    const drawn = (from: Slide, one: Drawing): Slide => ({ ...from, ...one, layout: one.table ? "table" : "chart" });
    const next = (one: Drawing): Slide => {
      // After the title page: « Payday, Hours, Late entry », what the table speaks of.
      const name = ownName(one) || capital(one.table ? one.table.rows.map((row) => row[0]).filter(Boolean).join(", ") : one.chart!.series[0]!.name);
      return drawn({ ...slide, id: newId("s"), title: this.cover && name && name.length <= 60 ? name : `${slide.title} (${speaks === "fr" ? "suite" : "continued"})`, bullets: [], notes: "" }, one);
    };
    if (this.options.split && slide.bullets.length > (this.cover ? 0 : room)) return [{ ...slide, bullets: slide.bullets.slice(0, MAX_POINTS) }, ...drawings.map(next)];
    return [drawn({ ...slide, bullets: slide.bullets.slice(0, room) }, first), ...others.map(next)];
  }
}

function read(line: string): [Kind, string] | [null, string] {
  for (const [kind, pattern] of LINES) {
    const m = pattern.exec(line);
    if (m) return [kind, m[1]!.trim()];
  }
  return [null, line];
}

/** A slide as the lines above, for the model to read and write again. */
export function deckLines(slide: Slide): string[] {
  const flat = (text: string): string => text.replace(/[|\n]/g, " ").trim();
  return [
    [slide.title, ...slide.bullets, ...(slide.bulletsRight ?? [])].map(flat).join(" | "),
    ...(slide.table ? [slide.table.headers, ...slide.table.rows].map((row) => `ROW: ${row.map(flat).join(" | ")}`) : []),
    ...(slide.chart ? [`CHART: ${slide.chart.type} | ${slide.chart.series.map((s) => flat(s.name).replace(/[;,]/g, " ")).join("; ")} | ${slide.chart.labels.map((label, i) => `${flat(label)} = ${slide.chart!.series.map((s) => String(s.values[i] ?? "")).join("; ")}`).join(" | ")}`] : []),
  ];
}

/** One slide as a model gives it for a change. What it does not speak of, a table or a chart, stays; the notes always do. */
export function slideFrom(text: string, given: Set<number>, locale: LocaleCode, old?: Slide, dollars: ReadonlySet<number> = new Set()): Slide | null {
  const [first = "", ...rest] = text.replace(/ ?\[\d{1,3}\]/g, "").split("\n");
  const lines = rest.map((line) => (!line.trim() || read(line.replace(LEAD, ""))[0] || /^\s*(?:[-*•]|\||\d+[.)]\s)/.test(line) ? line : `- ${line}`));
  const reader = new DeckReader(given, locale, { dollars });
  const [slide] = [...reader.push([`SLIDE: ${first}`, ...lines, ""].join("\n")), ...reader.end()];
  if (!slide) return null;
  if (!old) return slide;
  const drawn = slide.table || slide.chart ? {} : { ...(old.table ? { table: old.table } : {}), ...(old.chart ? { chart: old.chart } : {}) };
  const layout = "table" in drawn || "chart" in drawn || (old.layout === "title" && slide.layout === "content") ? old.layout : slide.layout;
  return { ...slide, ...drawn, layout, id: old.id, notes: old.notes };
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

const same = (a: Slide, b: Slide): boolean => {
  const says = ({ title, bullets, bulletsRight, table, chart }: Slide): string => JSON.stringify([title, bullets, bulletsRight ?? [], table ?? null, chart ?? null]);
  return says(a) === says(b);
};

/** A deck written anew over the old one: a slide that did not move keeps its place, and only what differs is proposed. */
export function deckEdits(old: Slide[], written: Slide[]): DocOp[] {
  const title = (slide: Slide): string => fold(slide.title).trim();
  // The slides that keep their title, in the same order, are the marks between which the others are paired.
  const marks: Array<[number, number]> = [];
  let from = 0;
  written.forEach((slide, j) => {
    const i = old.findIndex((o, k) => k >= from && title(o) === title(slide));
    if (i < 0) return;
    marks.push([i, j]);
    from = i + 1;
  });
  const ops: DocOp[] = [];
  let [i, j] = [0, 0];
  let last: string | null = null;
  for (const [markOld, markNew] of [...marks, [old.length, written.length] as [number, number]]) {
    for (; i < markOld || j < markNew; ) {
      const [was, now] = [i < markOld ? old[i] : undefined, j < markNew ? written[j] : undefined];
      if (was && now) ops.push(...changed(was, now));
      else if (was) ops.push({ op: "delete_slide", slideId: was.id });
      else if (now) ops.push({ op: "insert_slide", afterId: last, slide: now });
      if (now) last = was?.id ?? now.id;
      if (was) i += 1;
      if (now) j += 1;
    }
    if (markOld < old.length) {
      ops.push(...changed(old[markOld]!, written[markNew]!));
      last = old[markOld]!.id;
      [i, j] = [markOld + 1, markNew + 1];
    }
  }
  return ops;
}

function changed(was: Slide, now: Slide): DocOp[] {
  const slide: Slide = { ...now, id: was.id, notes: was.notes, layout: was.layout === "title" && now.layout === "content" ? "title" : now.layout };
  return same(was, slide) ? [] : [{ op: "replace_slide", slideId: was.id, slide }];
}
