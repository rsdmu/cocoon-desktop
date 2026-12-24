import type { ReactNode } from "react";
import type { Sheet } from "@cocoon/shared";
import type { T } from "@cocoon/kit";
import type { SheetWord } from "../../../i18n/sheet-editor.js";
import type { Reference } from "./draft.js";
import { cellAt, rangeName, rangeOf, type Pos, type Range, type Sel } from "./range.js";
import type { GridView } from "./useGridView.js";

interface GridOverProps {
  sheet: Sheet;
  view: GridView;
  sel: Sel;
  t: T<SheetWord>;
  refs: Reference[];
  flash: Range | null;
  fillTo: Range | null;
  hovered: Pos | null;
  /** `fill` for a mouse, `extend` for a finger, which cannot draw a range otherwise. */
  handle: "fill" | "extend" | null;
  editor: ReactNode;
  under: ReactNode;
  sayError: (error: string) => string;
}

const single = ({ row, col }: Pos): Range => ({ top: row, bottom: row, left: col, right: col });

/** What is drawn over the cells: the selection, the cells of a formula, an error in words, the field. */
export function GridOver({ sheet, view, sel, t, refs, flash, fillTo, hovered, handle, editor, under, sayError }: GridOverProps) {
  const { box, rowHeight } = view;
  const range = rangeOf(sel);
  const all = box(range);
  const active = box(single(sel.anchor));
  const told = hovered ?? sel.anchor;
  const error = editor ? undefined : cellAt(sheet, told.row, told.col)?.error;
  const inside = (r: Range) => r.left < view.cols && r.top < view.rows;
  return (
    <div className="csh-over" role="presentation">
      <div className="csh-range" style={all} />
      <div className="csh-active" style={active} />
      {fillTo && <div className="csh-fillto" style={box(fillTo)} />}
      {flash && inside(flash) && <div className="csh-flash" key={rangeName(flash)} style={box(flash)} />}
      {refs.filter((r) => inside(r.range)).map((r, i) => (
        <div key={r.text} className="csh-ref" data-n={(i % 4) + 1} style={box(r.range)}><span>{r.text}</span></div>
      ))}
      {handle && (
        <span
          className="csh-handle" data-grab={handle} title={t(handle === "fill" ? "fillHandle" : "extendHandle")}
          style={{ left: all.left + all.width, top: all.top + all.height }}
        />
      )}
      {error && <div className="csh-tip" role="note" style={{ left: box(single(told)).left, top: rowHeight * (told.row + 2) + 4 }}>{sayError(error)}</div>}
      {under && !error && <div className="csh-under" data-own style={{ left: active.left, top: active.top + active.height + 6 }}>{under}</div>}
      {editor && <div className="csh-editcell" data-own style={{ left: active.left, top: active.top, minWidth: active.width, height: active.height }}>{editor}</div>}
    </div>
  );
}
