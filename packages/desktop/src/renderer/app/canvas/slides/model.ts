import { newId, type Change, type ChangeSet, type Slide } from "@cocoon/shared";

/** What the strip and the slide need to know, without a screen: easy to prove. */
export type Layout = Slide["layout"];
export const LAYOUTS: Layout[] = ["title", "content", "two_columns", "table", "chart"];

export interface Proposal { setId: string; change: Change }

/** A place in the strip: a slide that is there, or one that Cocoon would add. */
/** Of the proposals for a slide, the one chosen, else the first. */
export const proposalOf = (place: Place, chosen: string | null) => place.proposals.find((one) => one.change.id === chosen) ?? place.proposals[0];

export interface Place { id: string; slide: Slide; number: number | null; proposals: Proposal[]; added: boolean }

function pendingSlides(sets: readonly ChangeSet[]): Proposal[] {
  return sets.flatMap((set) =>
    set.changes
      .filter((c) => c.status === "pending" && /^(replace|insert|delete|move)_slide$/.test(c.op.op))
      .map((change) => ({ setId: set.id, change })),
  );
}

export function placesOf(slides: readonly Slide[], sets: readonly ChangeSet[]): Place[] {
  const proposals = pendingSlides(sets);
  const places: Place[] = slides.map((slide, i) => ({
    id: slide.id,
    slide,
    number: i + 1,
    added: false,
    proposals: proposals.filter(({ change: { op } }) => "slideId" in op && op.slideId === slide.id),
  }));
  for (const proposal of proposals) {
    const op = proposal.change.op;
    if (op.op !== "insert_slide") continue;
    const place: Place = { id: op.slide.id, slide: op.slide, number: null, added: true, proposals: [proposal] };
    // One added after another added one finds it here, as long as they come in order.
    const at = op.afterId === null ? 0 : places.findIndex((p) => p.id === op.afterId) + 1;
    places.splice(op.afterId !== null && at === 0 ? places.length : at, 0, place);
  }
  return places;
}

export function blankSlide(layout: Layout = "content"): Slide {
  const slide: Slide = { id: newId("s"), layout: "content", title: "", bullets: layout === "title" ? [] : [""], notes: "", author: "user" };
  return withLayout(slide, layout, { column: "", row: "", figure: String });
}

/** A copy of a slide of the file, or of its copy, says in its id where it comes from: its pictures are there. */
export function copySlide(slide: Slide): Slide {
  const source = /^s[0-9a-f]{16}_\d+/.exec(slide.id)?.[0];
  return { ...structuredClone(slide), id: source ? `${source}_${newId("c")}` : newId("s"), author: "user" };
}

/** What stands on the slide beside its points. A file may hold a table and a chart on one slide: both are shown. */
export function drawn({ layout, table, chart }: Slide): Pick<Slide, "table" | "chart"> {
  return layout === "table" || layout === "chart" ? { table, chart } : {};
}

/** What a table or a chart made here is called when it has no words yet, and how a figure is written. */
export interface Names { column: string; row: string; figure: (n: number) => string }

/** The table and the chart a slide had in the layouts it left, and whether they stood together. Never in the document: a file holds what is seen. */
export interface Left extends Pick<Slide, "table" | "chart"> { both?: boolean }

const given = (name: string, i: number) => `${name} ${i + 1}`.trim();
/** The lines without the names given for want of any. */
const ownWords = (lines: string[], names: Names) => lines.filter((line, i) => line.trim() && line !== given(names.row, i));

/** Does it hold only the names it was made from? Then nothing is lost when it goes. */
const bareTable = ({ headers, rows }: NonNullable<Slide["table"]>, names: Names) =>
  headers.every((header, i) => header === given(names.column, i)) && rows.every((row) => row.slice(1).every((cell) => !cell.trim()));
const bareChart = ({ type, series }: NonNullable<Slide["chart"]>, names: Names) =>
  type === "bar" && series.length === 1 && series[0].name === given(names.column, 0) && series[0].values.every((value) => value === 0);

/** The names of the lines of its table, else of its chart. */
function linesOf(slide: Slide, names: Names): string[] {
  const { table, chart } = drawn(slide);
  return ownWords(table ? table.rows.map((row) => row[0] ?? "") : chart?.labels ?? [], names);
}

/** Its table and its chart said as points, with their figures: « Ann · 120 ». */
function saidOf(slide: Slide, names: Names, own = ownWords): string[] {
  const { table, chart } = drawn(slide);
  const rows = (table?.rows ?? []).map((row) => row.filter((cell) => cell.trim()).join(" · "));
  const figures = chart && !bareChart(chart, names) ? chart.series : [];
  const bars = (chart?.labels ?? []).map((label, i) => [
    label,
    ...figures.map(({ name, values }) => `${figures.length > 1 ? name : ""} ${names.figure(values[i] ?? 0)}`.trim()),
  ].filter((word) => word.trim()).join(" · "));
  // A line written twice is said twice; one that the table and the chart both say, once.
  return [...own(rows, names), ...own(bars, names).filter((bar) => !rows.includes(bar))];
}

/** What to remember of a slide that leaves its layout, with what was remembered before. */
export function leaving(slide: Slide, names: Names, before: Left = {}): Left {
  const { table, chart } = drawn(slide);
  return {
    table: table ? (bareTable(table, names) ? undefined : table) : before.table,
    chart: chart ? (bareChart(chart, names) ? undefined : chart) : before.chart,
    both: table && chart ? true : slide.layout === "chart" ? false : before.both,
  };
}

/**
 * Changes the layout and keeps the words. A table or a chart that the new layout does not show goes, else it would
 * leave with the saved file, unseen; `left` gives it back as it was when its layout comes back.
 */
export function withLayout(slide: Slide, layout: Layout, names: Names, left: Left = {}): Slide {
  const { table, chart } = drawn(slide);
  const next: Slide = { ...slide, layout, author: "user" };
  delete next.table;
  delete next.chart;
  if (layout === "two_columns" && !next.bulletsRight) {
    const half = Math.ceil(next.bullets.length / 2);
    next.bulletsRight = next.bullets.length > 1 ? next.bullets.slice(half) : [""];
    next.bullets = next.bullets.slice(0, Math.max(half, 1));
  }
  if (layout !== "two_columns" && next.bulletsRight) {
    next.bullets = [...next.bullets, ...next.bulletsRight.filter((b) => b.trim())];
    delete next.bulletsRight;
  }
  const points = next.bullets.filter((b) => b.trim());
  if (layout !== "table" && layout !== "chart") {
    const said = saidOf(slide, names);
    // A title needs no empty line under it.
    if (said.length || !points.length) next.bullets = points.length || said.length || layout === "title" ? [...points, ...said] : [""];
    return next;
  }
  const lines = linesOf(slide, names);
  const words = lines.length ? lines : points;
  if (layout === "table") {
    next.table = table ?? left.table ?? {
      headers: [given(names.column, 0), given(names.column, 1)],
      rows: (words.length ? words : ["", ""]).map((w) => [w, ""]),
    };
  } else {
    const labels = words.length ? words : [0, 1, 2].map((i) => given(names.row, i));
    // Zeros, not invented figures: the person gives the numbers.
    next.chart = chart ?? left.chart ?? { type: "bar", labels, series: [{ name: given(names.column, 0), values: labels.map(() => 0) }] };
    if (left.both && (table ?? left.table)) next.table = table ?? left.table;
  }
  // The names of a bare table or chart are not remembered: those that the new one does not say stay as points.
  const bare = [
    ...(table && !next.table && bareTable(table, names) ? ownWords(table.rows.map((row) => row[0] ?? ""), names) : []),
    ...(chart && !next.chart && bareChart(chart, names) ? ownWords(chart.labels, names) : []),
  ];
  // Each line of the new one stands for one point, the last with its words, else with its name alone:
  // a line that became a point came after the others.
  const rest = [...points, ...bare];
  const take = (line: string) => {
    const at = rest.lastIndexOf(line);
    if (at >= 0) rest.splice(at, 1);
    return at >= 0;
  };
  const unsaid = saidOf(next, names, (all) => all).filter((line) => !take(line));
  unsaid.forEach((line) => take(line.split(" · ")[0]));
  next.bullets = rest;
  return next;
}

/** Does the proposal leave the slide itself as it is? */
export function onlyNotes(now: Slide, next: Slide): boolean {
  const parts = (Object.keys({ ...now, ...next }) as Array<keyof Slide>).filter((part) => part !== "notes" && part !== "author");
  return next.notes !== now.notes && parts.every((part) => JSON.stringify(now[part]) === JSON.stringify(next[part]));
}

/** The `afterId` that puts a slide at a place, counted without the slide itself. */
export function afterAt(slides: readonly Slide[], id: string, to: number): string | null {
  const others = slides.filter((s) => s.id !== id);
  const at = Math.max(0, Math.min(to, others.length));
  return at === 0 ? null : others[at - 1].id;
}

/** The words of a slide, for what is selected and for a screen reader. */
export function slideText(slide: Slide): string {
  const lines = [slide.title];
  const { table, chart } = drawn(slide);
  if (table) lines.push(...[table.headers, ...table.rows].map((r) => r.join(" | ")));
  if (chart) {
    const { labels, series } = chart;
    lines.push(...series.map((s) => `${s.name}: ${labels.map((l, i) => `${l} ${s.values[i] ?? ""}`).join(", ")}`));
  }
  lines.push(...slide.bullets, ...(slide.layout === "two_columns" || table || chart ? slide.bulletsRight ?? [] : []));
  return lines.filter((l) => l.trim()).join("\n");
}

/** « 12,5 » and « 1 200 » are numbers too. Null: not a number. */
export function readNumber(text: string): number | null {
  const plain = text.replace(/[\s\u00a0\u202f]/g, "").replace(",", ".");
  if (plain === "") return 0;
  const n = Number(plain);
  return Number.isFinite(n) ? n : null;
}
