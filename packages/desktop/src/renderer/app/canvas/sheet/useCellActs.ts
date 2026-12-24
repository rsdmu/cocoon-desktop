import type { Cell, DocOp, LocaleCode, Sheet, SheetChart } from "@cocoon/shared";
import type { T } from "@cocoon/kit";
import type { SheetWord } from "../../../i18n/sheet-editor.js";
import { toast } from "@cocoon/kit";
import { chartFrom } from "./chartData.js";
import { clear, fill, restyle, setCells, sumRange, sumsBelow, type CellEdit } from "./edits.js";
import { functionName } from "./functions.js";
import { at, cellAt, isBlank, isOne, rangeOf, type Range, type Sel } from "./range.js";
import type { CellAct } from "./SheetTools.js";
import { selOf } from "./usePlaces.js";

interface Options {
  sheet: Sheet;
  sel: Sel;
  locale: LocaleCode;
  readOnly: boolean;
  t: T<SheetWord>;
  clipboard: { copy: (cut: boolean) => void; paste: () => void };
  edit: (ops: DocOp[]) => void;
  select: (sel: Sel) => void;
  /** Enters what is being typed before the act. */
  commit: () => void;
  focus: () => void;
  onDraft: (text: string) => void;
  onChart: (chart: Omit<SheetChart, "id">) => void;
}

/** What the tools, the keys and the handle do to the selected cells. */
export function useCellActs(o: Options) {
  const { sheet, sel, readOnly, t } = o;
  const range = rangeOf(sel);
  const active = cellAt(sheet, sel.anchor.row, sel.anchor.col);
  const height = range.bottom - range.top + 1;
  const width = range.right - range.left + 1;

  const write = (cells: CellEdit[]) => { if (cells.length && !readOnly) o.edit([setCells(sheet.id, cells)]); };
  const shape = (op: "insert_rows" | "delete_rows" | "insert_cols" | "delete_cols", from: number) =>
    o.edit([{ op, sheetId: sheet.id, at: from, count: op.endsWith("rows") ? height : width }]);
  // One line alone takes what stands before it, as in every spreadsheet.
  const fillDown = () => {
    const from = height === 1 ? Math.max(0, range.top - 1) : range.top;
    write(fill(sheet, { ...range, top: from, bottom: from }, { ...range, top: from }));
  };
  const fillRight = () => {
    const from = width === 1 ? Math.max(0, range.left - 1) : range.left;
    write(fill(sheet, { ...range, left: from, right: from }, { ...range, left: from }));
  };

  const acts: Record<CellAct, () => void> = {
    copy: () => o.clipboard.copy(false),
    cut: () => o.clipboard.copy(true),
    paste: () => o.clipboard.paste(),
    clear: () => write(clear(sheet, range)),
    fillDown,
    fillRight,
    rowAbove: () => shape("insert_rows", range.top),
    rowBelow: () => shape("insert_rows", range.bottom + 1),
    colLeft: () => shape("insert_cols", range.left),
    colRight: () => shape("insert_cols", range.right + 1),
    deleteRows: () => { shape("delete_rows", range.top); o.select(at(range.top, sel.anchor.col)); },
    deleteCols: () => { shape("delete_cols", range.left); o.select(at(sel.anchor.row, range.left)); },
  };
  const style = (values: Pick<Cell, "format" | "bold">) => { o.commit(); write(restyle(sheet, range, values)); o.focus(); };

  return {
    write,
    act: (what: CellAct) => { o.commit(); acts[what](); o.focus(); },
    format: (format: Cell["format"]) => style({ format }),
    bold: () => style({ bold: !active?.bold }),
    fillTo: (to: Range) => { write(fill(sheet, range, to)); o.select(selOf(to)); },
    /** Several cells: a total under each column. One cell: a formula to look at before Enter. */
    sum: () => {
      o.commit();
      const below = isOne(range) ? null : sumsBelow(sheet, range);
      if (below) { write(below); return o.focus(); }
      const found = isBlank(active) || active?.formula ? sumRange(sheet, sel.anchor) : null;
      if (found) o.onDraft(`=${functionName("SUM", o.locale)}(${found})`);
      else toast({ text: t("noSum") });
    },
    chart: () => {
      o.commit();
      const from = chartFrom(sheet, range);
      if (from) o.onChart({ type: "bar", title: "", ...from });
      else toast({ text: t("noChart") });
    },
  };
}
