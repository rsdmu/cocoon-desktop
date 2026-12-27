import { memo } from "react";
import { cellText, toA1, type Cell, type CellFill, type LocaleCode } from "@cocoon/shared";
import type { ProposedCell } from "./pending.js";

export interface GridRowProps {
  row: number;
  cells: Cell[] | undefined;
  /** The line under it: a word over a number is a heading, and stands where the figures do. */
  below: Cell[] | undefined;
  top: number;
  height: number;
  width: number;
  edges: number[];
  colFrom: number;
  colTo: number;
  /** The selected columns of this row, -1 when there is none. */
  selFrom: number;
  selTo: number;
  proposed: Map<number, ProposedCell> | undefined;
  locale: LocaleCode;
  gridId: string;
  say: (name: string, before: string, after: string) => string;
  sayError: (error: string) => string;
  /** The colour of a cell in a word; « no colour » when it has none. */
  sayFill: (fill: CellFill | undefined) => string;
}

/** What a proposed cell shows: its value, else its formula while nothing has calculated it. */
function proposedText(cell: Cell | null, locale: LocaleCode): string {
  if (!cell) return "";
  return cell.formula && cell.value === null && !cell.error ? cell.formula : cellText(cell, locale);
}

/** One line. It draws itself again only when its own cells, its window or its selection change. */
export const GridRow = memo(function GridRow(p: GridRowProps) {
  const cells = [];
  for (let col = p.colFrom; col < p.colTo; col++) {
    const cell = p.cells?.[col];
    const proposal = p.proposed?.get(col);
    const text = cell ? cellText(cell, p.locale) : "";
    const after = proposal ? proposedText(proposal.cell, p.locale) : "";
    const chosen = col >= p.selFrom && col <= p.selTo;
    const name = toA1(p.row, col);
    const shown = proposal ? proposal.cell?.value : cell?.value;
    const figures = typeof shown === "number" || (typeof shown === "string" && shown !== "" && typeof p.below?.[col]?.value === "number");
    const fill = proposal ? proposal.cell?.fill : cell?.fill;
    // A colour is never alone: its word is read out, shows on hover, and stands beside a proposed one.
    const recoloured = proposal !== undefined && fill !== cell?.fill;
    const told = (words: string, colour: CellFill | undefined) => (colour ? [words, p.sayFill(colour)].filter(Boolean).join(", ") : words);
    cells.push(
      <div
        key={col} id={`${p.gridId}-${name}`} data-a1={name} role="gridcell" aria-colindex={col + 2} aria-selected={chosen}
        aria-label={proposal ? p.say(name, told(text, cell?.fill), told(after, fill)) : told(cell?.error ? `${name}, ${cell.error}, ${p.sayError(cell.error)}` : `${name}${text && `, ${text}`}`, fill)}
        title={fill && p.sayFill(fill)}
        className="csh-cell" data-bold={cell?.bold || undefined} data-fill={fill} data-error={cell?.error ? true : undefined}
        data-end={figures || undefined}
        data-proposed={proposal ? true : undefined} data-change={proposal?.proposal.change.id}
        style={{ left: p.edges[col], width: p.edges[col + 1] - p.edges[col] }}
      >
        {proposal ? <>{text && text !== after && <del>{text}</del>}{(after || text || !recoloured) && <ins>{after || "—"}</ins>}{recoloured && <small>{p.sayFill(fill)}</small>}</> : text}
      </div>,
    );
  }
  return (
    <div role="row" aria-rowindex={p.row + 2} className="csh-row" style={{ top: p.top, height: p.height, width: p.width }}>
      <div role="rowheader" className="csh-rowhead" data-on={p.selFrom >= 0 || undefined}>{p.row + 1}</div>
      {cells}
    </div>
  );
});
