import { useCallback, useId, useImperativeHandle, useLayoutEffect, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { columnName, toA1, type CellFill, type LocaleCode, type Sheet } from "@cocoon/shared";
import type { T } from "@cocoon/kit";
import { errorWord, type SheetWord } from "../../../i18n/sheet-editor.js";
import type { Reference } from "./draft.js";
import { GridOver } from "./GridOver.js";
import { GridRow } from "./GridRow.js";
import type { ProposedCell } from "./pending.js";
import { rangeOf, type Range, type Sel } from "./range.js";
import { useGridPointer } from "./useGridPointer.js";
import { useGridView, type GridView } from "./useGridView.js";
import { HEAD_WIDTH } from "./window.js";
import "./Grid.css";

export interface GridHandle { focus(): void; page(): number }

export interface GridProps {
  sheet: Sheet;
  rows: number;
  cols: number;
  widths: Record<number, number>;
  sel: Sel;
  locale: LocaleCode;
  t: T<SheetWord>;
  coarse: boolean;
  zoom: number;
  readOnly: boolean;
  proposed: Map<number, Map<number, ProposedCell>>;
  /** What the formula being written names, outlined each in its own way. */
  refs: Reference[];
  flash: Range | null;
  /** The field in the cell while it is edited. */
  editor: ReactNode;
  editing: boolean;
  /** What stands under the active cell: a proposal to settle. */
  under: ReactNode;
  /** A press on a cell goes to the formula being written. True when it took it. */
  onPoint: (range: Range, moving: boolean) => boolean;
  onSelect: (sel: Sel) => void;
  onEdit: () => void;
  onFill: (to: Range) => void;
  onWidth: (col: number, width: number) => void;
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  ref?: Ref<GridHandle>;
}

/** Only the rows and columns on the screen exist: a sheet of 20 000 rows costs what a page of it costs. */
export function Grid(p: GridProps) {
  const { sheet, sel, t } = p;
  const id = `csh${useId().replace(/[^\w]/g, "")}`;
  const view = useGridView(p);
  const { scroller, rowHeight, edges, rows, cols, show } = view;
  const pointer = useGridPointer({ ...p, view });
  const range = rangeOf(sel);

  useImperativeHandle(p.ref, () => ({
    focus: () => scroller.current?.focus({ preventScroll: true }),
    page: () => Math.max(1, Math.floor((scroller.current?.clientHeight || 640) / rowHeight) - 2),
  }), [scroller, rowHeight]);

  // The moving end stays in sight; a whole row or column that is chosen moves nothing.
  const { head } = sel;
  const whole = range.bottom - range.top >= rows - 1 || range.right - range.left >= cols - 1;
  useLayoutEffect(() => {
    if (!whole) show({ top: head.row, bottom: head.row, left: head.col, right: head.col });
  }, [head.row, head.col, whole]); // eslint-disable-line react-hooks/exhaustive-deps

  const sayError = useCallback((error: string) => t(errorWord(error)), [t]);
  const sayFill = useCallback((fill: CellFill | undefined) => t(fill ? `fill_${fill}` : "fill_none"), [t]);
  const say = useCallback(
    (name: string, before: string, after: string) => t("instead", { name, before: before || t("nothing"), after: after || t("nothing") }),
    [t],
  );

  const { rowFrom, rowTo, colFrom, colTo } = view.window;
  const width = HEAD_WIDTH + edges[cols];
  const lines = [];
  for (let row = rowFrom; row < rowTo; row++) {
    const on = row >= range.top && row <= range.bottom;
    lines.push(
      <GridRow
        key={row} row={row} cells={sheet.rows[row]} below={sheet.rows[row + 1]} top={rowHeight * (row + 1)} height={rowHeight} width={width}
        edges={edges} colFrom={colFrom} colTo={colTo} selFrom={on ? range.left : -1} selTo={on ? range.right : -1}
        proposed={p.proposed.get(row)} locale={p.locale} gridId={id} say={say} sayError={sayError} sayFill={sayFill}
      />,
    );
  }

  return (
    <div
      ref={scroller} className="csh-grid" role="grid" data-sheet={sheet.id} tabIndex={0} aria-label={sheet.name} aria-describedby={`${id}-help`}
      aria-rowcount={rows + 1} aria-colcount={cols + 1} aria-multiselectable="true" aria-readonly={p.readOnly}
      aria-activedescendant={`${id}-${toA1(sel.anchor.row, sel.anchor.col)}`}
      onKeyDown={p.onKeyDown} {...pointer.handlers}
    >
      <span id={`${id}-help`} className="csh-sr">{t("gridHelp")}</span>
      <div className="csh-grid-all" role="presentation" style={{ width, height: rowHeight * (rows + 1) }}>
        <Heads view={view} range={range} t={t} />
        {lines}
        <GridOver
          sheet={sheet} view={view} sel={sel} t={t} refs={p.refs} flash={p.flash} fillTo={pointer.fillTo} hovered={pointer.hovered}
          handle={whole || p.editing ? null : p.coarse ? "extend" : p.readOnly ? null : "fill"} editor={p.editor} under={p.under} sayError={sayError}
        />
      </div>
    </div>
  );
}

/** The letters of the columns; the edge of each one is dragged to change its width. */
function Heads({ view, range, t }: { view: GridView; range: Range; t: T<SheetWord> }) {
  const { edges, window: { colFrom, colTo } } = view;
  return (
    <div role="row" aria-rowindex={1} className="csh-heads" style={{ height: view.rowHeight }}>
      <div role="columnheader" aria-colindex={1} className="csh-corner" aria-label={t("selectAll")} style={{ width: HEAD_WIDTH }} />
      {Array.from({ length: colTo - colFrom }, (_, i) => {
        const col = colFrom + i;
        const name = columnName(col);
        return (
          <div
            key={col} role="columnheader" aria-colindex={col + 2} aria-label={t("column", { name })} className="csh-colhead"
            data-on={(col >= range.left && col <= range.right) || undefined} style={{ left: HEAD_WIDTH + edges[col], width: edges[col + 1] - edges[col] }}
          >
            {name}
            <span className="csh-colgrip" data-grab="width" data-col={col} title={t("resize", { name })} />
          </div>
        );
      })}
    </div>
  );
}
