import type { CanvasDoc, DocOp } from "@cocoon/shared";
import { applyOps, canonical, type View } from "../docs/view.js";
import type { Run } from "./run.js";
import type { Edit } from "./sheets.js";

/**
 * Changes that wait for a yes. « Say thirty minutes », then « and in Spanish? » before anything was
 * accepted: the Spanish is of the text with thirty minutes. The new work is done on the text to come,
 * and its proposal holds the changes that were waiting: one yes gives all that was asked.
 */
export interface Waiting {
  /** Each with the id of its change; without one it was taken in before, and the request is tried again. */
  edits: Array<{ id?: string; edit: Edit }>;
}

/** For « try again »: what a request had found waiting, and the document it had found it on. */
const found = new Map<string, { edits: Edit[]; on: string }>();
const KEPT = 50;

const pending = (run: Run, docId: string) => run.deps.docs.changeSets(docId).flatMap((set) => set.changes.filter((c) => c.status === "pending").map((change) => ({ set: set.id, change })));

export const waits = (run: Run): boolean => run.doc !== null && pending(run, run.doc.id).length > 0;

/** From here on the open document of the request is the text to come. */
export function lookAhead(run: Run): void {
  const { doc } = run;
  if (!doc) return;
  const now = pending(run, doc.id).map(({ change: { id, op, reason } }) => ({ id, edit: { op, ...(reason ? { reason } : {}) } }));
  const before = found.get(run.live.message.id);
  const wanted: Waiting["edits"] = now.length || before?.on !== canonical(doc.content) ? now : before.edits.map((edit) => ({ edit }));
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
  const { docs } = run.deps;
  const still = pending(run, docId);
  const taken = run.waiting.edits.filter(({ id }) => !id || still.some(({ change }) => change.id === id)).map(({ edit }) => edit);
  found.set(run.live.message.id, { edits: taken, on: canonical(docs.get(docId).content) });
  if (found.size > KEPT) found.delete(found.keys().next().value!);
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
  const out: Edit[] = [];
  for (const edit of edits) {
    const { op } = edit;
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
