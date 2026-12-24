import { useRef, useState, type MouseEvent, type PointerEvent } from "react";
import type { Sheet } from "@cocoon/shared";
import { cellAt, rangeName, rangeOf, type Pos, type Range, type Sel } from "./range.js";
import type { GridView } from "./useGridView.js";
import { HEAD_WIDTH, MIN_WIDTH, indexAt } from "./window.js";

type Drag =
  | { kind: "cells" | "rows" | "cols" | "point"; from: Pos }
  | { kind: "fill"; range: Range }
  | { kind: "extend" }
  | { kind: "width"; col: number; x: number; width: number };

interface Options {
  view: GridView;
  sheet: Sheet;
  sel: Sel;
  zoom: number;
  editing: boolean;
  onPoint: (range: Range, moving: boolean) => boolean;
  onSelect: (sel: Sel) => void;
  onEdit: () => void;
  onFill: (to: Range) => void;
  onWidth: (col: number, width: number) => void;
}

/** The fields and buttons that float on the grid answer for themselves. */
const isOwn = (event: { target: EventTarget }) => !!(event.target as HTMLElement).closest("[data-own]");

/** While the fill handle is dragged: down or across, whichever goes further. */
function stretched(r: Range, to: Pos): Range | null {
  const down = to.row > r.bottom ? to.row - r.bottom : Math.max(0, r.top - to.row);
  const across = to.col > r.right ? to.col - r.right : Math.max(0, r.left - to.col);
  if (!down && !across) return null;
  return down >= across
    ? { ...r, top: Math.min(r.top, to.row), bottom: Math.max(r.bottom, to.row) }
    : { ...r, left: Math.min(r.left, to.col), right: Math.max(r.right, to.col) };
}

/** The mouse acts when it goes down and as it moves; a finger only when it taps, so that it can scroll. */
export function useGridPointer(o: Options) {
  const { view, sheet, sel } = o;
  const { scroller, edges, rows, cols, rowHeight } = view;
  const drag = useRef<Drag | null>(null);
  const [fillTo, setFillTo] = useState<Range | null>(null);
  const [hovered, setHovered] = useState<Pos | null>(null);

  const place = (event: { clientX: number; clientY: number }) => {
    const node = scroller.current!;
    const from = node.getBoundingClientRect();
    const x = event.clientX - from.left, y = event.clientY - from.top;
    return {
      pos: {
        row: Math.min(rows - 1, Math.max(0, Math.floor((y + node.scrollTop - rowHeight) / rowHeight))),
        col: Math.min(cols - 1, indexAt(edges, Math.max(0, x + node.scrollLeft - HEAD_WIDTH))),
      },
      onRows: x < HEAD_WIDTH, onCols: y < rowHeight,
      onScrollbar: node.clientWidth > 0 && (x > node.clientWidth || y > node.clientHeight),
    };
  };
  const line = (from: Pos, to: Pos, kind: "rows" | "cols"): Sel => kind === "rows"
    ? { anchor: { row: from.row, col: 0 }, head: { row: to.row, col: cols - 1 } }
    : { anchor: { row: 0, col: from.col }, head: { row: rows - 1, col: to.col } };

  const press = (event: MouseEvent, finger: boolean) => {
    const { pos, onRows, onCols, onScrollbar } = place(event);
    if (onScrollbar) return;
    if (onRows && onCols) return o.onSelect({ anchor: { row: 0, col: 0 }, head: { row: rows - 1, col: cols - 1 } });
    const kind = onRows ? "rows" : onCols ? "cols" : "cells";
    if (kind === "cells" && o.onPoint(rangeOf({ anchor: pos, head: pos }), false)) {
      event.preventDefault();
      if (!finger) drag.current = { kind: "point", from: pos };
      return;
    }
    // A second tap on the same cell writes in it.
    if (kind === "cells" && finger && pos.row === sel.anchor.row && pos.col === sel.anchor.col) return o.onEdit();
    const from = event.shiftKey ? sel.anchor : pos;
    o.onSelect(kind === "cells" ? { anchor: from, head: pos } : line(from, pos, kind));
    if (!finger) drag.current = { kind, from };
  };

  const grab = (part: HTMLElement, x: number): Drag => {
    if (part.dataset.grab === "fill") return { kind: "fill", range: rangeOf(sel) };
    if (part.dataset.grab === "extend") return { kind: "extend" };
    const col = Number(part.dataset.col);
    return { kind: "width", col, x, width: edges[col + 1] - edges[col] };
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button > 0 || isOwn(event)) return;
    const part = (event.target as HTMLElement).closest<HTMLElement>("[data-grab]");
    if (part) {
      event.preventDefault();
      drag.current = grab(part, event.clientX);
    } else if (event.pointerType !== "touch") press(event, false);
    if (drag.current) scroller.current!.setPointerCapture?.(event.pointerId);
  };

  const hover = (event: PointerEvent) => {
    const { pos, onRows, onCols } = place(event);
    const wrong = !onRows && !onCols && !!cellAt(sheet, pos.row, pos.col)?.error;
    if (!wrong) setHovered(null);
    else if (hovered?.row !== pos.row || hovered.col !== pos.col) setHovered(pos);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const now = drag.current;
    if (!now) return hover(event);
    const { pos } = place(event);
    switch (now.kind) {
      case "width": return o.onWidth(now.col, Math.max(MIN_WIDTH, Math.round((now.width + event.clientX - now.x) / o.zoom)));
      case "point": return void o.onPoint(rangeOf({ anchor: now.from, head: pos }), true);
      case "extend": return o.onSelect({ anchor: sel.anchor, head: pos });
      case "fill": return setFillTo(stretched(now.range, pos));
      default: {
        const next = now.kind === "cells" ? { anchor: now.from, head: pos } : line(now.from, pos, now.kind);
        if (rangeName(rangeOf(next)) !== rangeName(rangeOf(sel))) o.onSelect(next);
      }
    }
  };

  const end = (event: PointerEvent) => {
    if (drag.current?.kind === "fill" && fillTo && event.type === "pointerup") o.onFill(fillTo);
    drag.current = null;
    setFillTo(null);
  };

  return {
    fillTo,
    hovered,
    handlers: {
      onPointerDown, onPointerMove, onPointerUp: end, onPointerCancel: end,
      onPointerLeave: () => setHovered(null),
      // A press on a cell while a formula is written must not take the focus from its field.
      onMouseDown: (event: MouseEvent) => { if (o.editing && !isOwn(event)) event.preventDefault(); },
      onClick: (event: MouseEvent) => {
        const finger = (event.nativeEvent as globalThis.PointerEvent).pointerType === "touch";
        if (finger && !isOwn(event) && !(event.target as HTMLElement).closest("[data-grab]")) press(event, true);
      },
      onDoubleClick: (event: MouseEvent) => {
        const { onRows, onCols } = place(event);
        if (!onRows && !onCols && !isOwn(event)) o.onEdit();
      },
    },
  };
}
