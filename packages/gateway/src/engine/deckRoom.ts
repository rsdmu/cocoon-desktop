import type { Slide } from "@cocoon/shared";

/**
 * What stands on one slide, in inches of a page of 13.33 by 7.5, with points of 16 and cells of 12: nothing is drawn smaller
 * before the slide is said to be too full. Measured where the slide is drawn, on a telephone too; the saved file, laid out by
 * the same count of letters (`pptx_model.py`), has a little more room.
 */
const HIGH = 5.2;
const WIDE = 11.73;
/** Between a table and the chart beside it. */
const GAP = 0.53;
/** On both sides of a text. */
const SIDES = 0.2;
/** Over and under the words of a cell, with its line. */
const AIR = 0.159;
/** Under the points: more of it when a table and a chart stand there. */
const UNDER = { table: 0.36, both: 0.84 };
const BETWEEN = 0.03;
/** The width of a title, its letters, and what each line after the first takes. */
const TITLE = { wide: 9.6, size: 30.7, line: 0.48 };

const lines = (text: string, width: number, size: number): number => Math.max(1, Math.ceil((text.length * size * 0.53) / 72 / width));
const tall = (text: string, width: number, size: number): number => lines(text, width, size) * ((size * 1.25) / 72);

type Table = NonNullable<Slide["table"]>;

/** What shares the slide with a table. */
interface With {
  title: string;
  points?: string[];
  /** A chart at its side. */
  chart?: boolean;
}

/** Whether a table stands on its slide with the rest. */
export function holds({ headers, rows }: Table, { title, points = [], chart = false }: With): boolean {
  const width = chart ? (WIDE - GAP) / 2 : WIDE;
  const above = points.reduce((all, point) => all + tall(point, WIDE - SIDES, 16) + BETWEEN, points.length ? UNDER[chart ? "both" : "table"] : 0);
  const rowHigh = (row: string[]): number => Math.max(...row.map((cell) => tall(cell, width / row.length - SIDES, 12))) + AIR;
  return [headers, ...rows].reduce((all, row) => all + rowHigh(row), above + (lines(title, TITLE.wide, TITLE.size) - 1) * TITLE.line) <= HIGH;
}

/**
 * Twenty prices do not stand on one slide: as many tables as it takes, about as long as one another when there may be more slides.
 * `titles`: that of the first slide, and that of the ones that go on.
 */
export function partsOf({ headers, rows }: Table, even: boolean, titles: [string, string]): Table[] {
  const fill = (most: number): Table[] => {
    const parts: Table[] = [];
    for (const row of rows) {
      const last = parts.at(-1);
      const title = titles[parts.length > 1 ? 1 : 0];
      if (last && last.rows.length < most && holds({ headers, rows: [...last.rows, row] }, { title })) last.rows.push(row);
      else parts.push({ headers, rows: [row] });
    }
    return parts;
  };
  const least = fill(Infinity);
  const alike = even ? fill(Math.ceil(rows.length / least.length)) : least;
  return alike.length === least.length ? alike : least;
}
