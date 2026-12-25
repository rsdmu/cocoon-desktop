import type { Slide } from "@cocoon/shared";
import { copySlide } from "./model.js";

/** What a full slide takes, as it is drawn: the height of each line, and what a slide has for them. */
export interface Room { lines: number[]; first: number; rest: number }

/** How many lines go on each slide: as few slides as it takes, about as full as one another. */
export function shares({ lines, first, rest }: Room): number[] {
  const fill = (most: number): number[] => {
    const out = [0];
    let left = first;
    for (const line of lines) {
      const count = out[out.length - 1];
      // One line taller than a slide stands alone: nothing more can be done for it here.
      if (count > 0 && (line > left || count === most)) {
        out.push(0);
        left = rest;
      }
      out[out.length - 1] += 1;
      left -= line;
    }
    return out;
  };
  const least = fill(Infinity);
  const even = fill(Math.ceil(lines.length / least.length));
  return even.length === least.length ? even : least;
}

/** The slide as it stands on the page, measured. Null: it is not the one drawn there. */
export function roomOf(page: Element | null | undefined, slide: Slide): Room | null {
  const body = page?.querySelector<HTMLElement>(".cv-slide-body");
  const top = body?.firstElementChild?.getBoundingClientRect().top;
  if (!body || top === undefined) return null;
  const table = slide.layout === "table";
  const drawn = [...body.querySelectorAll(table ? "tbody > tr" : ".cv-points > li")];
  const lines = drawn.map((line) => line.getBoundingClientRect());
  if (lines.length !== (table ? slide.table?.rows : slide.bullets)?.length || !lines.some((line) => line.height)) return null;
  const head = body.querySelector("thead")?.getBoundingClientRect().height ?? 0;
  // A point that comes first on its slide loses its hairline and the room above it.
  const above = table ? null : getComputedStyle(drawn[1] ?? drawn[0]);
  const gain = above ? parseFloat(above.paddingTop) + parseFloat(above.borderTopWidth) || 0 : 0;
  return { lines: lines.map((line) => line.height), first: body.clientHeight - (lines[0].top - top), rest: body.clientHeight - head + gain };
}

/** Cuts a slide that is too full into slides where every line is read; the points of a table and the notes stay with the first. */
export function splitSlide(slide: Slide, room: Room | null = null): Slide[] | null {
  const { layout, table } = slide;
  const lines: unknown[] = layout === "content" ? slide.bullets : layout === "table" && table ? table.rows : [];
  if (lines.length < 2) return null;
  const half = Math.ceil(lines.length / 2);
  const measured = room ? shares(room) : [];
  // Full for another reason than its lines, such as a long title: in two all the same.
  const sizes = measured.length > 1 ? measured : [half, lines.length - half];
  let from = 0;
  return sizes.map((size, i) => {
    const part = [from, (from += size)] as const;
    const one: Slide = i === 0 ? { ...slide, author: "user" } : { ...copySlide(slide), notes: "" };
    if (layout === "content") return { ...one, bullets: slide.bullets.slice(...part) };
    return { ...one, bullets: i === 0 ? slide.bullets : [], table: { headers: [...table!.headers], rows: table!.rows.slice(...part) } };
  });
}
