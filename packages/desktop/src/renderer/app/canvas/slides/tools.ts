import type { Slide } from "@cocoon/shared";
import type { MenuItem, T } from "@cocoon/kit";
import type { slidesWords } from "../../../i18n/slides.js";

export type CellAt = { row: number; col: number } | null;
type Say = T<keyof typeof slidesWords.en>;

const after = <Item,>(list: Item[], i: number, item: Item): Item[] => [...list.slice(0, i + 1), item, ...list.slice(i + 1)];

/** What is done to a table, from the cell that had the focus; without one, from its end. */
export function tableActs(slide: Slide, cell: CellAt, setCell: (cell: CellAt) => void, write: (slide: Slide) => void, t: Say): MenuItem[] {
  if (!slide.table) return [];
  const { headers } = slide.table;
  // Rows can be shorter than the head: they are filled before a column moves.
  const rows = slide.table.rows.map((r) => headers.map((_, i) => r[i] ?? ""));
  const put = (nextHeaders: string[], nextRows: string[][]) => write({ ...slide, author: "user", table: { headers: nextHeaders, rows: nextRows } });
  const row = cell ? cell.row : rows.length - 1;
  const col = cell ? cell.col : headers.length - 1;
  return [
    { id: "row", label: t("addRow"), onPress: () => put(headers, after(rows, row, headers.map(() => ""))) },
    { id: "col", label: t("addColumn"), onPress: () => put(after(headers, col, ""), rows.map((r) => after(r, col, ""))) },
    { id: "line", kind: "line" },
    {
      id: "delrow", label: t("deleteRow"),
      why: !cell || cell.row < 0 ? t("pickCell") : rows.length < 2 ? t("lastRow") : undefined,
      onPress: () => { put(headers, rows.filter((_, i) => i !== row)); setCell(null); },
    },
    {
      id: "delcol", label: t("deleteColumn"),
      why: !cell ? t("pickCell") : headers.length < 2 ? t("lastColumn") : undefined,
      onPress: () => { put(headers.filter((_, i) => i !== col), rows.map((r) => r.filter((_, i) => i !== col))); setCell(null); },
    },
  ];
}
