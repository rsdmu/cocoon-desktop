import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Sheet } from "@cocoon/shared";
import type { ProposedCell } from "./pending.js";
import { cellAt, isBlank, type Range } from "./range.js";
import { COL_WIDTH, HEAD_WIDTH, MIN_WIDTH, PROPOSED_WIDTH, offsets, reach, shown } from "./window.js";

interface Options { sheet: Sheet; proposed: Map<number, Map<number, ProposedCell>>; rows: number; cols: number; widths: Record<number, number>; coarse: boolean; zoom: number }

export interface Box { left: number; top: number; width: number; height: number }
export type GridView = ReturnType<typeof useGridView>;

/** What part of the sheet is on the screen, and where a range stands on the paper. */
export function useGridView({ sheet, proposed, rows, cols, widths, coarse, zoom }: Options) {
  const scroller = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, left: 0, width: 960, height: 640 });
  const rowHeight = Math.round((coarse ? 44 : 28) * zoom);
  const edges = useMemo(() => {
    const least = new Map<number, number>();
    for (const [row, cells] of proposed) for (const col of cells.keys()) if (!isBlank(cellAt(sheet, row, col))) least.set(col, PROPOSED_WIDTH);
    const width = (col: number) => widths[col] ?? Math.max(least.get(col) ?? MIN_WIDTH, sheet.columnWidths?.[col] || COL_WIDTH);
    return offsets(cols, (col) => Math.round(width(col) * zoom));
  }, [cols, widths, sheet, proposed, zoom]);

  useEffect(() => {
    const node = scroller.current;
    if (!node) return;
    const read = () => setView((old) => {
      const next = { top: node.scrollTop, left: node.scrollLeft, width: node.clientWidth || 960, height: node.clientHeight || 640 };
      const same = next.top === old.top && next.left === old.left && next.width === old.width && next.height === old.height;
      return same ? old : next;
    });
    read();
    node.addEventListener("scroll", read, { passive: true });
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(read);
    watch?.observe(node);
    return () => { node.removeEventListener("scroll", read); watch?.disconnect(); };
  }, []);

  /** Scrolls as little as it takes. */
  const show = useCallback((r: Range) => {
    const node = scroller.current;
    if (!node || r.top >= rows || r.left >= cols) return;
    node.scrollTop = reach(node.scrollTop, node.clientHeight, rowHeight, r.top * rowHeight, (r.bottom + 1) * rowHeight);
    node.scrollLeft = reach(node.scrollLeft, node.clientWidth, HEAD_WIDTH, edges[r.left], edges[Math.min(r.right + 1, cols)]);
  }, [rows, cols, rowHeight, edges]);

  const box = (r: Range): Box => {
    const left = edges[Math.min(r.left, cols)];
    return {
      left: HEAD_WIDTH + left, top: rowHeight * (r.top + 1),
      width: edges[Math.min(r.right + 1, cols)] - left, height: rowHeight * (Math.min(r.bottom, rows - 1) - r.top + 1),
    };
  };

  return { scroller, rowHeight, edges, rows, cols, show, box, window: shown(view, rowHeight, rows, edges) };
}
