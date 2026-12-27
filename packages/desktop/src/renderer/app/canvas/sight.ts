import { useCallback, useEffect, useRef, useState } from "react";
import type { Change } from "@cocoon/shared";
import { tell } from "../areas.js";
import { placeOf } from "./work.js";

/** How long a change is in sight before the words that decide on it come: a second press on « show » decides nothing. */
const SETTLED_MS = 500;
/** How long an editor has to draw what it was asked to show. */
const DRAWN_MS = 1500;

/** The kinds an editor draws where they stand. Of the others, the foot says the words. */
const DRAWN = new Set([
  "replace_block", "insert_block", "delete_block", "move_block", "set_table_cells", "set_cells", "set_fields",
  "replace_slide", "insert_slide", "delete_slide", "move_slide", "set_email",
]);

const room = () => document.querySelector<HTMLElement>(".cv-work");
const drawingsOf = (id: string) => [...(room()?.querySelectorAll<HTMLElement>(`[data-change="${id.replace(/["\\]/g, "\\$&")}"]`) ?? [])];

/** Goes to a change, in whichever editor holds it. */
export function bring(docId: string, change: Change, asked = true): void {
  tell("reveal", { docId, ...placeOf(change.op), ...(asked ? { asked } : {}) });
  // The fields of an email have no place of their own to name.
  if (change.op.op === "set_email") drawingsOf(change.id)[0]?.scrollIntoView({ block: "center" });
}

/** Most of it is seen, or as much of it as the window can show. */
function isSeen(entry: IntersectionObserverEntry): boolean {
  const { height, width } = entry.boundingClientRect;
  const seen = entry.intersectionRect;
  const most = (room()?.clientHeight ?? height) * 0.4;
  return entry.isIntersecting && seen.height >= Math.min(height * 0.6, most) && seen.width >= width * 0.4;
}

/** The same, asked at once: a busy computer tells late what is seen. Its middle and most of its height are on top. */
function isSeenNow(id: string): boolean {
  return drawingsOf(id).some((one) => {
    const { left, top, width, height } = one.getBoundingClientRect();
    return width > 0 && height > 0 && [0.2, 0.5, 0.8].every((part) => one.contains(document.elementFromPoint?.(left + width / 2, top + height * part) ?? null));
  });
}

/** Whether a drawing of this change stands in the part of the document one sees, at this moment. */
function useInSight(id: string | undefined): boolean {
  const [sight, setSight] = useState<{ id?: string; is: boolean }>({ is: false });
  useEffect(() => {
    const work = room();
    if (!id || !work) return;
    const seen = new Set<Element>();
    const say = () => setSight((was) => (was.id === id && was.is === seen.size > 0 ? was : { id, is: seen.size > 0 }));
    const eye = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (isSeen(entry)) seen.add(entry.target);
        else seen.delete(entry.target);
      }
      say();
    }, { threshold: Array.from({ length: 21 }, (_, i) => i / 20) });
    let watched: HTMLElement[] = [];
    const find = () => {
      const now = drawingsOf(id);
      if (now.length === watched.length && now.every((one, i) => one === watched[i])) return;
      eye.disconnect();
      seen.clear();
      watched = now;
      say();
      for (const one of now) eye.observe(one);
    };
    // Editors draw again as one writes, slides or scrolls a long sheet.
    const drawn = new MutationObserver(find);
    drawn.observe(work, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-change"] });
    find();
    return () => {
      drawn.disconnect();
      eye.disconnect();
    };
  }, [id]);
  return sight.id === id && sight.is;
}

export interface Sight {
  /** The words that decide are offered; else, the one that shows the change. */
  offered: boolean;
  /** No editor draws it: the foot says it in words. */
  told: boolean;
  /** Nothing is decided unseen: true when it may be, else it is shown first. */
  check: () => boolean;
  show: () => void;
}

/** After a decision the next change takes the same place: a second press of the same hand does not decide on it. */
export function useRest(): { rest: () => void; resting: () => boolean } {
  const since = useRef(-Infinity);
  const rest = useCallback(() => { since.current = performance.now(); }, []);
  const resting = useCallback(() => performance.now() - since.current < SETTLED_MS, []);
  return { rest, resting };
}

/** Is the change the foot decides on in sight? */
export function useSight(docId: string, change: Change | undefined): Sight {
  const id = change?.id;
  const inSight = useInSight(id);
  const [offered, setOffered] = useState(true);
  const [lost, setLost] = useState<string | null>(null);
  const told = change !== undefined && (!DRAWN.has(change.op.op) || lost === id);
  const may = told || inSight;

  useEffect(() => {
    // Nothing waits: what comes next comes with the words, and loses them only if it stays out of sight.
    if (!id) return setOffered(true);
    // Not told yet by a busy computer: it is looked at, so that the words do not change under the hand.
    const timer = window.setTimeout(() => setOffered(may || isSeenNow(id)), SETTLED_MS);
    return () => window.clearTimeout(timer);
  }, [may, id]);

  const waiting = useRef(0);
  useEffect(() => () => window.clearTimeout(waiting.current), [id]);
  const show = useCallback(() => {
    if (!change) return;
    bring(docId, change);
    window.clearTimeout(waiting.current);
    waiting.current = window.setTimeout(() => { if (!drawingsOf(change.id).length) setLost(change.id); }, DRAWN_MS);
  }, [docId, change]);
  const check = useCallback(() => {
    const yes = may || (id !== undefined && isSeenNow(id));
    if (!yes) show();
    return yes;
  }, [may, id, show]);
  return { offered, told, check, show };
}
