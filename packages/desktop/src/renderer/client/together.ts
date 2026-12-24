import type { CanvasDoc } from "@cocoon/shared";

type Way = "undo" | "redo";
interface Act { before: string; after: string; steps: number }

/**
 * What a person did in one press can be several steps for the gateway. Such an act is known by the
 * text it found and the one it made: undone from the one, or done again from the other, it goes
 * whole, whatever was written and taken back in between.
 */
export interface Together {
  keep: (before: CanvasDoc, after: CanvasDoc, steps: number) => void;
  /** How many steps this undo or redo must walk from this text. */
  steps: (doc: CanvasDoc | undefined, way: Way) => number;
}

export function createTogether(): Together {
  const acts = new Map<string, Act[]>();
  const words = (doc: CanvasDoc) => JSON.stringify(doc.content);
  return {
    keep(before, after, steps) {
      if (steps > 1) acts.set(after.id, [...(acts.get(after.id) ?? []), { before: words(before), after: words(after), steps }]);
    },
    steps(doc, way) {
      const known = doc && acts.get(doc.id);
      if (!known) return 1;
      const here = words(doc);
      return known.findLast((act) => act[way === "undo" ? "after" : "before"] === here)?.steps ?? 1;
    },
  };
}
