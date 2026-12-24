import { newId, type Change, type ChangeSet, type Slide } from "@cocoon/shared";

/** What the strip and the slide need to know, without a screen: easy to prove. */
export type Layout = Slide["layout"];
export const LAYOUTS: Layout[] = ["title", "content", "two_columns", "table", "chart"];

export interface Proposal { setId: string; change: Change }

/** A place in the strip: a slide that is there, or one that Cocoon would add. */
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

/** Changes the layout and keeps the words: nothing a person wrote is lost on the way. */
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
  if ((layout === "content" || layout === "two_columns") && next.bullets.length === 0) next.bullets = [""];
  if (layout === "table" && !next.table) {
    const words = next.bullets.filter((b) => b.trim());
    next.table = {
      headers: [`${names.column} 1`.trim(), `${names.column} 2`.trim()],
      rows: (words.length ? words : ["", ""]).map((w) => [w, ""]),
    };
  }
  if (layout === "chart" && !next.chart) {
    const words = next.bullets.filter((b) => b.trim());
    const labels = words.length ? words : [1, 2, 3].map((n) => `${names.row} ${n}`.trim());
    // Zeros, not invented figures: the person gives the numbers.
    next.chart = { type: "bar", labels, series: [{ name: `${names.column} 1`.trim(), values: labels.map(() => 0) }] };
  }
  return next;
}

/** Cuts a slide that is too full in two; the notes stay with the first. */
export function splitSlide(slide: Slide): [Slide, Slide] | null {
  if (slide.layout === "content" && slide.bullets.length > 1) {
    const half = Math.ceil(slide.bullets.length / 2);
    return [
      { ...slide, bullets: slide.bullets.slice(0, half), author: "user" },
      { ...copySlide(slide), bullets: slide.bullets.slice(half), notes: "" },
    ];
  }
  if (slide.layout === "table" && slide.table && slide.table.rows.length > 1) {
    const { headers, rows } = slide.table;
    const half = Math.ceil(rows.length / 2);
    return [
      { ...slide, table: { headers, rows: rows.slice(0, half) }, author: "user" },
      { ...copySlide(slide), table: { headers: [...headers], rows: rows.slice(half) }, notes: "" },
    ];
  }
  return null;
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
  if (slide.layout === "table" && slide.table) lines.push(...[slide.table.headers, ...slide.table.rows].map((r) => r.join(" | ")));
  else if (slide.layout === "chart" && slide.chart) {
    const { labels, series } = slide.chart;
    lines.push(...series.map((s) => `${s.name}: ${labels.map((l, i) => `${l} ${s.values[i] ?? ""}`).join(", ")}`));
  } else lines.push(...slide.bullets, ...(slide.bulletsRight ?? []));
  return lines.filter((l) => l.trim()).join("\n");
}

/** « 12,5 » and « 1 200 » are numbers too. Null: not a number. */
export function readNumber(text: string): number | null {
  const plain = text.replace(/[\s\u00a0\u202f]/g, "").replace(",", ".");
  if (plain === "") return 0;
  const n = Number(plain);
  return Number.isFinite(n) ? n : null;
}
