import type { Slide } from "@cocoon/shared";

/**
 * What stands on one slide under its title, in inches, with points of 16 and cells of 12: nothing is drawn smaller before
 * the slide is said to be too full. The saved file is laid out by the same count (`pptx_model.py`).
 */
const HIGH = 5.55;
const WIDE = 11.73;
/** On both sides of a text. */
const SIDES = 0.2;

const tall = (text: string, width: number, size: number): number => Math.max(1, Math.ceil((text.length * size * 0.53) / 72 / width)) * ((size * 1.25) / 72);
const rowHigh = (row: string[]): number => Math.max(...row.map((cell) => tall(cell, WIDE / row.length - SIDES, 12))) + 0.125;
const pointsHigh = (points: string[]): number => (points.length ? points.reduce((all, point) => all + tall(point, WIDE - SIDES, 16), SIDES) : 0);

type Table = NonNullable<Slide["table"]>;

/** Whether a table stands under these points. */
export const holds = (points: string[], { headers, rows }: Table): boolean => [headers, ...rows].reduce((all, row) => all + rowHigh(row), pointsHigh(points)) <= HIGH;

/** Twenty prices do not stand on one slide: as many tables as it takes, about as long as one another when there may be more slides. */
export function partsOf({ headers, rows }: Table, even: boolean): Table[] {
  const fill = (most: number): Table[] => {
    const parts: Table[] = [];
    for (const row of rows) {
      const last = parts.at(-1);
      if (last && last.rows.length < most && holds([], { headers, rows: [...last.rows, row] })) last.rows.push(row);
      else parts.push({ headers, rows: [row] });
    }
    return parts;
  };
  const least = fill(Infinity);
  const alike = even ? fill(Math.ceil(rows.length / least.length)) : least;
  return alike.length === least.length ? alike : least;
}
