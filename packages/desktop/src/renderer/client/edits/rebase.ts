import type { CanvasDoc, DocOp } from "@cocoon/shared";
import { applyToDoc, fitOf } from "./ops.js";

const tryApply = (doc: CanvasDoc, op: DocOp): CanvasDoc | null => {
  try {
    return applyToDoc(doc, [op]);
  } catch {
    return null;
  }
};

/** Puts ops written on `base` onto `now`. `lost` are those whose place someone else has changed. */
export function rebase(base: CanvasDoc, ops: readonly DocOp[], now: CanvasDoc): { kept: DocOp[]; lost: DocOp[] } {
  const kept: DocOp[] = [];
  const lost: DocOp[] = [];
  // Both sides move along: an op on a block made just before it is judged with that block there.
  let was = base;
  let is = now;
  for (const op of ops) {
    const fit = fitOf(op, was, is);
    const next = fit === "fits" ? tryApply(is, op) : null;
    if (next) {
      kept.push(op);
      is = next;
    } else if (fit !== "done") lost.push(op);
    was = tryApply(was, op) ?? was;
  }
  return { kept, lost };
}
