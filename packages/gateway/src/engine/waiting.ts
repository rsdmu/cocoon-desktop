import type { CanvasDoc, DocOp } from "@cocoon/shared";
import { applyOps, type View } from "../docs/view.js";
import type { Run } from "./run.js";
import type { Edit } from "./sheets.js";

/**
 * Changes that wait for a yes. « Say thirty minutes », then « and in Spanish? » before anything was
 * accepted: the Spanish is of the text with thirty minutes. The new work is done on the text to come,
 * and its proposal holds the changes that were waiting: one yes gives all that was asked.
 */
export interface Waiting {
  /** Each with the id of its change. */
  edits: Array<{ id: string; edit: Edit }>;
}

const pending = (run: Run, docId: string) => run.deps.docs.changeSets(docId).flatMap((set) => set.changes.filter((c) => c.status === "pending").map((change) => ({ set: set.id, change })));

export const waits = (run: Run): boolean => run.doc !== null && pending(run, run.doc.id).length > 0;

/** From here on the open document of the request is the text to come. */
export function lookAhead(run: Run): void {
  const { doc } = run;
  if (!doc) return;
  const wanted = pending(run, doc.id).map(({ change: { id, op, reason, sources } }) => ({ id, edit: { op, ...(reason ? { reason } : {}), ...(sources ? { sources } : {}) } }));
  let view: View = { title: doc.title, content: doc.content, layout: {} };
  const edits = wanted.filter(({ edit }) => {
    try {
      view = applyOps(view, [edit.op]);
      return true;
    } catch {
      return false; // It has lost its place: accepting it would do nothing either.
    }
  });
  if (!edits.length) return;
  run.doc = { ...doc, title: view.title, content: view.content };
  run.waiting = { edits };
}

/** The new proposal says all that the ones that wait said, and takes their place. What the person settled meanwhile is left out. */
export function takeIn(run: Run, docId: string, edits: Edit[]): { ops: Edit[]; instead?: string[] } {
  if (!run.waiting) return { ops: edits };
  const still = pending(run, docId);
  const taken = run.waiting.edits.filter(({ id }) => still.some(({ change }) => change.id === id)).map(({ edit }) => edit);
  return { ops: joined([...taken, ...edits]), instead: [...new Set(still.map((one) => one.set))] };
}

const MOVES: ReadonlySet<DocOp["op"]> = new Set(["insert_rows", "delete_rows", "insert_cols", "delete_cols"]);

/** What an edit is about, when a later edit of the same thing makes it useless. */
function about(op: DocOp): string | null {
  switch (op.op) {
    case "set_title":
      return "title";
    case "set_email":
      return `email ${Object.keys(op).sort().join()}`;
    case "set_cells":
      return `cells ${op.sheetId} ${op.cells.map((c) => `${c.row}:${c.col}`).join()}`;
    case "set_table_cells":
      return `cells ${op.blockId} ${op.cells.map((c) => `${c.row}:${c.col}`).join()}`;
    case "set_fields":
      return `fields ${op.fields.map((field) => field.id).join()}`;
    case "replace_block":
    case "delete_block":
      return op.blockId;
    case "insert_block":
      return op.block.id;
    case "replace_slide":
    case "delete_slide":
      return op.slideId;
    case "insert_slide":
      return op.slide.id;
    default:
      return null;
  }
}

/** A paragraph changed twice is one change, from what the person has to the last words: never two to accept for one. */
export function joined(edits: Edit[]): Edit[] {
  let out: Edit[] = [];
  for (const edit of edits) {
    const { op } = edit;
    // The whole table written again holds its cells.
    if (op.op === "replace_block" || op.op === "delete_block") out = out.filter(({ op: old }) => old.op !== "set_table_cells" || old.blockId !== op.blockId);
    const key = about(op);
    const at = key === null ? -1 : out.findLastIndex((one) => about(one.op) === key);
    const old = out[at]?.op;
    const later = out.slice(at + 1);
    // The address of a cell is another cell once rows have moved.
    if (!old || (op.op === "set_cells" && later.some((one) => MOVES.has(one.op.op)))) out.push(edit);
    else if (old.op === "insert_block" && op.op === "replace_block") out[at] = { ...edit, op: { ...old, block: { ...op.block, id: op.blockId } } };
    else if (old.op === "insert_slide" && op.op === "replace_slide") out[at] = { ...edit, op: { ...old, slide: { ...op.slide, id: op.slideId } } };
    else if (old.op === op.op) out[at] = edit;
    else {
      // Taken out: what was put after it still needs it, so it goes at the end.
      const needed = later.some((one) => "afterId" in one.op && one.op.afterId === key);
      if (old.op.startsWith("replace_") || !needed) out.splice(at, 1);
      if (old.op.startsWith("replace_") || needed) out.push(edit);
    }
  }
  return out;
}
