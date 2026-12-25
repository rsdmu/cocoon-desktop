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
  return withLayout(slide, layout, { column: "", row: "" });
}

export function copySlide(slide: Slide): Slide {
  return { ...structuredClone(slide), id: newId("s"), author: "user" };
}

/** What stands on the slide beside its points. A file may hold a table and a chart on one slide: both are shown. */
export function drawn({ layout, table, chart }: Slide): Pick<Slide, "table" | "chart"> {
  return layout === "table" || layout === "chart" ? { table, chart } : {};
}

/** The names of the lines of its table or its chart. */
function linesOf({ layout, table, chart }: Slide): string[] {
  const lines = layout === "table" ? table?.rows.map((row) => row[0] ?? "") : layout === "chart" ? chart?.labels : [];
  return (lines ?? []).filter((line) => line.trim());
}

/**
 * Changes the layout and keeps the words. A table or a chart that the new layout does not show goes:
 * else it would leave with the saved file, unseen.
 */
export function withLayout(slide: Slide, layout: Layout, names: { column: string; row: string }): Slide {
  const next: Slide = { ...slide, layout, author: "user" };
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
  // Points that became the lines of a table or a chart come back as points; the names given for want of any do not.
  const own = (lines: string[]) => lines.filter((line, i) => line !== `${names.row} ${i + 1}`.trim());
  const words = points.length ? points : own(linesOf(slide));
  if (layout !== "table" && layout !== "chart") {
    // The lines of a table that goes are said after the points that stand there.
    const rows = own((drawn(slide).table?.rows ?? []).map((row) => row.filter((cell) => cell.trim()).join(" · ")).filter(Boolean));
    const all = rows.length ? [...points, ...rows] : words;
    // A title needs no empty line under it.
    if (rows.length || !points.length) next.bullets = all.length || layout === "title" ? all : [""];
  }
  if (layout === "table" && !next.table) {
    next.table = {
      headers: [`${names.column} 1`.trim(), `${names.column} 2`.trim()],
      rows: (words.length ? words : ["", ""]).map((w) => [w, ""]),
    };
  }
  if (layout === "chart" && !next.chart) {
    const labels = words.length ? words : [1, 2, 3].map((n) => `${names.row} ${n}`.trim());
    // Zeros, not invented figures: the person gives the numbers.
    next.chart = { type: "bar", labels, series: [{ name: `${names.column} 1`.trim(), values: labels.map(() => 0) }] };
  }
  if (layout !== "table") delete next.table;
  if (layout !== "chart") delete next.chart;
  // Said by the lines already: not said again beside them.
  if ((layout === "table" || layout === "chart") && linesOf(next).join("\n") === points.join("\n")) next.bullets = [];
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
