import { cellText, columnName, type Cell, type LocaleCode, type Sheet, type SheetChart } from "@cocoon/shared";
import type { ChartProps } from "./Chart.js";
import { cellAt, isBlank, isOne, rangeName, readRange, usedSize, type Range } from "./range.js";

const list = (sheet: Sheet, r: Range): (Cell | undefined)[] => {
  const out: (Cell | undefined)[] = [];
  const bottom = Math.min(r.bottom, sheet.rows.length - 1);
  for (let row = r.top; row <= bottom; row++) for (let col = r.left; col <= r.right; col++) out.push(cellAt(sheet, row, col));
  return out;
};
const isName = (cell: Cell | undefined) => !!cell && typeof cell.value === "string" && cell.value !== "";

/** The numbers of a chart, read from the calculated cells. The first cell of a range is its name when it is text. */
export function chartData(sheet: Sheet, chart: Pick<SheetChart, "labelsRange" | "valuesRanges">, locale: LocaleCode): Pick<ChartProps, "labels" | "series"> {
  const values = chart.valuesRanges.map(readRange).filter((r): r is Range => r !== null);
  const columns = values.map((r) => ({ r, cells: list(sheet, r) }));
  const headed = columns.some((c) => isName(c.cells[0]));
  const series = columns.map(({ r, cells }) => ({
    name: isName(cells[0]) ? String(cells[0]!.value) : r.left === r.right ? columnName(r.left) : String(r.top + 1),
    values: (headed ? cells.slice(1) : cells).map((c) => (typeof c?.value === "number" && !c.error ? c.value : 0)),
  }));
  const count = Math.max(0, ...series.map((s) => s.values.length));
  const names = readRange(chart.labelsRange);
  const cells = names ? list(sheet, names) : [];
  const own = cells.length > count ? cells.slice(1) : cells;
  return { labels: Array.from({ length: count }, (_, i) => (own[i] ? cellText(own[i]!, locale) : "") || String(i + 1)), series };
}

const isTotal = (cell: Cell | undefined) => isBlank(cell) || /^(sub|sous-)?total/i.test(String(cell!.value));

/** What a selection most likely means: names in the first column, one series in each column of numbers. */
export function chartFrom(sheet: Sheet, selected: Range): Pick<SheetChart, "labelsRange" | "valuesRanges"> | null {
  const r = isOne(selected) ? around(sheet, selected) : { ...selected, bottom: Math.min(selected.bottom, sheet.rows.length - 1), right: Math.min(selected.right, usedSize(sheet).cols - 1) };
  // The total of a table is not one of its parts: it would crush them.
  if (isOne(selected)) while (r.bottom > r.top + 1 && isTotal(cellAt(sheet, r.bottom, r.left))) r.bottom--;
  if (r.bottom <= r.top) return null;
  const column = (col: number) => rangeName({ ...r, left: col, right: col });
  const numbers: number[] = [];
  let kind: "percent" | "plain" | null = null;
  let label: number | null = null;
  for (let col = r.left; col <= r.right; col++) {
    const body = list(sheet, { top: r.top + 1, bottom: r.bottom, left: col, right: col }).filter((c) => !isBlank(c));
    if (body.length && body.every((c) => typeof c!.value === "number" && c!.format !== "date")) {
      // Shares and amounts do not go on one axis: the first kind found is drawn.
      const own = body[0]!.format === "percent" ? "percent" : "plain";
      kind ??= own;
      if (own === kind) numbers.push(col);
    }
    else if (label === null && body.length) label = col;
  }
  if (!numbers.length) return null;
  return { labelsRange: label === null ? "" : column(label), valuesRanges: numbers.slice(0, 6).map(column) };
}

/** The filled block a cell stands in. */
function around(sheet: Sheet, start: Range): Range {
  const r = { ...start };
  const some = (box: Range) => box.top >= 0 && box.left >= 0 && list(sheet, box).some((c) => !isBlank(c));
  for (let grown = true; grown;) {
    grown = false;
    if (some({ ...r, top: r.top - 1, bottom: r.top - 1 })) { r.top--; grown = true; }
    if (some({ ...r, top: r.bottom + 1, bottom: r.bottom + 1 })) { r.bottom++; grown = true; }
    if (some({ ...r, left: r.left - 1, right: r.left - 1 })) { r.left--; grown = true; }
    if (some({ ...r, left: r.right + 1, right: r.right + 1 })) { r.right++; grown = true; }
  }
  return r;
}
