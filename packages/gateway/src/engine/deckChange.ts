import { newId, type DocOp, type LocaleCode, type Slide } from "@cocoon/shared";
import { DeckReader, LEAD, keyOf, read, type Before, type DeckOptions } from "./deck.js";
import { untied } from "./deckFigures.js";
import { slideOf } from "./draft.js";
import { fold } from "./language.js";

/** A deck that is changed: how the model sees it, and what its lines change. What is given back word for word changes nothing. */

const flat = (text: string): string => untied(text).replace(/[|\n]/g, " ").trim();
const flatName = (text: string): string => text.replace(/[|;,=\s]+/g, " ").trim();
/** A slide without a title: its first point must not become one. */
const NO_TITLE = "…";

/** A slide as the lines a model writes, for it to read and write again. */
export function deckLines({ title, bullets, bulletsRight = [], table, chart }: Slide): string[] {
  return [
    [flat(title) || NO_TITLE, ...[...bullets, ...bulletsRight].map(flat).filter(Boolean)].join(" | "),
    ...(table ? [table.headers, ...table.rows].map((row) => `ROW: ${row.map(flat).join(" | ")}`) : []),
    ...(chart ? [`CHART: ${chart.type} | ${chart.series.map((s) => flatName(s.name)).join("; ")} | ${chart.labels.map((label, i) => `${flatName(label)} = ${chart.series.map((s) => String(s.values[i] ?? "")).join("; ")}`).join(" | ")}`] : []),
  ];
}

/** What a deck says, by the words the model was shown and by those the reader makes of them. */
export function beforeOf(deck: Slide[]): Before {
  const texts = new Map<string, string>();
  const know = (shown: string, text: string): void => void (shown && texts.set(shown, text));
  for (const { title, bullets, bulletsRight = [], table, chart } of deck) {
    know(flat(title) || NO_TITLE, title);
    know(slideOf(flat(title), false)?.title ?? "", title);
    for (const point of [...bullets, ...bulletsRight]) for (const shown of [flat(point), slideOf(`x | ${flat(point)}`, false)?.bullets[0] ?? ""]) know(shown, point);
    for (const cell of [table?.headers ?? [], ...(table?.rows ?? [])].flat()) for (const shown of [flat(cell), slideOf(`x | ${flat(cell)}`, false)?.bullets[0] ?? ""]) know(shown, cell);
    for (const name of [...(chart?.labels ?? []), ...(chart?.series.map((s) => s.name) ?? [])]) know(flatName(name), name);
  }
  const parts = deck.map((slide) => ({ slide, lines: deckLines(slide) }));
  const words = (lines: string[], kind: string): string => keyOf(lines.filter((line, i) => i > 0 && line.startsWith(kind)).map((line) => line.slice(kind.length)));
  return {
    tables: new Map(parts.flatMap(({ slide, lines }) => (slide.table ? [[words(lines, "ROW: "), slide.table] as const] : []))),
    charts: new Map(parts.flatMap(({ slide, lines }) => (slide.chart ? [[words(lines, "CHART: "), slide.chart] as const] : []))),
    texts,
    wides: new Set(deck.flatMap(({ table }) => (table ? [table.headers.length] : []))),
    heads: new Set(deck.flatMap(({ table }) => (table ? [keyOf(table.headers)] : []))),
    both: deck.some((slide) => slide.table && slide.chart),
  };
}

/** « Without the table », « remove the charts »: only then is a table that is not given back one that goes. */
const WITHOUT = /\b(?:remove|delete|drop|without|no|take (?:out|off)|get rid of|enlev\w*|supprim\w*|retir\w*|sans|pas de|plus de)\b.{0,30}\b(?:tables?|tableaux?|charts?|graphs?|graphiques?)\b/;
export const wantsWithout = (request: string): boolean => WITHOUT.test(fold(request));

/** The slide as it is written now, in the place of the one it changes: its notes and its columns, and what was not spoken of. */
function onto(was: Slide, now: Slide, stays: boolean): Slide {
  const right = was.bulletsRight ?? [];
  const points = now.bullets;
  // The second column starts where it did, or at the first of its points that is still there.
  const same = points.length === was.bullets.length + right.length ? was.bullets.length : points.findIndex((point) => right.includes(point));
  const columns = right.length && !now.bulletsRight && same > 0 ? { bullets: points.slice(0, same), bulletsRight: points.slice(same) } : {};
  // One of the two in the place of the other is a choice, unless the slide had both.
  const speaks = Boolean(now.table ?? now.chart) && !(was.table && was.chart);
  const { table, chart } = stays && !speaks ? { table: now.table ?? was.table, chart: now.chart ?? was.chart } : now;
  const keeps = (table && chart) || (!now.table && !now.chart && (table || chart)) || "bulletsRight" in columns || (was.layout === "title" && now.layout === "content");
  return { ...now, ...columns, ...(table ? { table } : {}), ...(chart ? { chart } : {}), id: was.id, notes: was.notes, layout: keeps ? was.layout : now.layout };
}

const same = (a: Slide, b: Slide): boolean => {
  const says = ({ title, bullets, bulletsRight, table, chart }: Slide): string => JSON.stringify([title, bullets, bulletsRight ?? [], table ? [table.headers, table.rows] : null, chart ? [chart.type, chart.labels, chart.series.map((s) => [s.name, s.values])] : null]);
  return says(a) === says(b);
};

/** The slides a model gives for one change: the first takes the place of the old one, if there is one. Nothing when it says what the old one says. */
export function slideEdits(text: string, given: Set<number>, locale: LocaleCode, options: DeckOptions & { old?: Slide; after?: string | null; without?: boolean } = {}): DocOp[] {
  const { old, without = false, ...how } = options;
  const [first = "", ...rest] = text.replace(/ ?\[\d{1,3}\]/g, "").split("\n");
  const lines = rest.map((line) => (!line.trim() || read(line.replace(LEAD, ""))[0] || /^\s*(?:[-*•]|\||\d+[.)]\s)/.test(line) ? line : `- ${line}`));
  const reader = new DeckReader(given, locale, { ...how, ...(old ? { free: true } : { split: true }) });
  const slides = [...reader.push([`SLIDE: ${first}`, ...lines, ""].join("\n")), ...reader.end()];
  const [now] = slides;
  if (!now) return [];
  const added = old ? slides.slice(1) : slides;
  let last = old?.id ?? options.after ?? null;
  const ops: DocOp[] = old ? changed(old, now, !without) : [];
  for (const slide of added) {
    ops.push({ op: "insert_slide", afterId: last, slide });
    last = slide.id;
  }
  return ops;
}

/** A deck written anew over the old one: a slide that did not move keeps its place, and only what differs is proposed. */
export function deckEdits(old: Slide[], written: Slide[], without = false): DocOp[] {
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
    // As many slides as there were: each is the one that stood there, in other words.
    const each = !without && markOld - i === markNew - j;
    for (; i < markOld || j < markNew; ) {
      const [was, now] = [i < markOld ? old[i] : undefined, j < markNew ? written[j] : undefined];
      if (was && now) ops.push(...changed(was, now, each));
      else if (was) ops.push({ op: "delete_slide", slideId: was.id });
      else if (now) ops.push({ op: "insert_slide", afterId: last, slide: now });
      if (now) last = was?.id ?? now.id;
      if (was) i += 1;
      if (now) j += 1;
    }
    if (markOld < old.length) {
      ops.push(...changed(old[markOld]!, written[markNew]!, !without));
      last = old[markOld]!.id;
      [i, j] = [markOld + 1, markNew + 1];
    }
  }
  return ops;
}

function changed(was: Slide, now: Slide, stays: boolean): DocOp[] {
  const slide = onto(was, now, stays);
  return same(was, slide) ? [] : [{ op: "replace_slide", slideId: was.id, slide }];
}

/** The slides that lose their table or their chart by these changes, or that go with it: the person is told. */
export function drawingsGone(old: Slide[], ops: DocOp[]): string[] {
  const now = ops.flatMap((op) => (op.op === "replace_slide" || op.op === "insert_slide" ? [op.slide] : []));
  const words = (table: Slide["table"]): string => JSON.stringify(table?.rows);
  return ops.flatMap((op) => {
    const was = op.op === "replace_slide" || op.op === "delete_slide" ? old.find((one) => one.id === op.slideId) : undefined;
    const has = op.op === "replace_slide" ? op.slide : undefined;
    const table = was?.table && !has?.table && !now.some((one) => words(one.table) === words(was.table));
    const chart = was?.chart && !has?.chart && !now.some((one) => one.chart?.labels.join() === was.chart!.labels.join());
    return table || chart ? [was.title] : [];
  });
}
