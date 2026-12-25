import { applyDocOps, type Cell, type Change, type ChangeSet, type Sheet } from "@cocoon/shared";
import { waitingIn } from "../work.js";

export interface Proposal { setId: string; change: Change }
export interface ProposedCell { proposal: Proposal; cell: Cell | null }

/** Of two on one cell the last is drawn: the chosen one comes last, so what is seen is what is decided. */
export function pendingOf(sets: ChangeSet[], chosen: string | null = null): Proposal[] {
  const all = waitingIn(sets).map(({ set, change }) => ({ setId: set.id, change }));
  return [...all.filter((one) => one.change.id !== chosen), ...all.filter((one) => one.change.id === chosen)];
}

/** The sheets as they would be with the proposed cells: a proposed formula shows its result, calculated here. */
export function previewOf(sheets: Sheet[], proposals: Proposal[]): Sheet[] {
  const ops = proposals.map((p) => p.change.op).filter((op) => op.op === "set_cells" && op.cells.some((c) => c.cell?.formula));
  if (!ops.length) return sheets;
  try {
    const content = applyDocOps({ kind: "sheet", sheets }, ops);
    return content.kind === "sheet" ? content.sheets : sheets;
  } catch {
    // One was made on a sheet that is gone: the formulas are shown as they are written.
    return sheets;
  }
}

/** By row, so that a line of the grid takes only what is its own. */
export function proposedCells(proposals: Proposal[], sheetId: string, preview?: Sheet): Map<number, Map<number, ProposedCell>> {
  const rows = new Map<number, Map<number, ProposedCell>>();
  for (const proposal of proposals) {
    const { op } = proposal.change;
    if (op.op !== "set_cells" || op.sheetId !== sheetId) continue;
    for (const { row, col, cell } of op.cells) {
      if (!rows.has(row)) rows.set(row, new Map());
      rows.get(row)!.set(col, { proposal, cell: cell?.formula ? (preview?.rows[row]?.[col] ?? cell) : cell });
    }
  }
  return rows;
}
