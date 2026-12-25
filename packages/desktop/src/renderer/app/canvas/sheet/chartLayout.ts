import { niceTicks } from "./chartMath.js";

export interface Series { name: string; values: number[] }

/** The room a word takes at 12 px, near enough to keep clear of it. */
const wide = (text: string) => Math.ceil(text.length * 6.6);
const widest = (texts: string[]) => Math.max(0, ...texts.map(wide));
const TOP = 16, FOOT = 24, LINE = 16;

export type ChartLayout = ReturnType<typeof chartLayout>;

/**
 * Where everything of a chart with two axes stands. What can be read on the mark itself needs no
 * scale and no key: a few bars carry their value, a line carries its name at its end.
 * The value is `exact` where there is room, else `short`; but never short when two that differ
 * would read the same.
 */
export function chartLayout(kind: "bar" | "line", width: number, height: number, labels: string[], series: Series[], short: (value: number) => string, exact: (value: number) => string) {
  const all = series.flatMap((s) => labels.map((_, i) => s.values[i] ?? 0));
  const last = labels.length - 1;
  const fits = (write: typeof short) => widest(all.map(write)) + 4 <= width / labels.length;
  const told = new Set(all.map(exact)).size === new Set(all.map(short)).size;
  const mark = fits(exact) ? exact : told && fits(short) ? short : null;
  const valued = kind === "bar" && series.length === 1 && mark !== null;
  const ticks = niceTicks(Math.min(...all), Math.max(...all), 3);
  const low = ticks[0], high = ticks[ticks.length - 1];
  const y = (v: number) => TOP + ((high - v) / (high - low)) * (height - TOP - FOOT);
  const ends = series.map((s) => y(s.values[last] ?? 0)).sort((a, b) => a - b);
  const named = kind === "line" && series.length > 1 && widest(series.map((s) => s.name)) < width / 3
    && ends.every((end, i) => i === 0 || end - ends[i - 1] >= LINE);
  const left = valued ? 0 : widest(ticks.map(short)) + 10;
  const right = named ? widest(series.map((s) => s.name)) + 12 : 0;
  const band = (width - left - right) / labels.length;
  const x = (i: number) => left + band * (i + 0.5);
  // A name that does not fit is left out rather than cut; only a long one is cut.
  const every = Math.max(1, Math.ceil((Math.min(widest(labels), 88) + 8) / band));
  return { width, height, top: TOP, foot: FOOT, left, right, band, every, ticks, valued, mark: mark ?? short, named, x, y };
}
