import { useLayoutEffect, type RefObject } from "react";
import { useNarrow } from "./media.js";

/** What stands at the right edge now. Two may cross as one replaces the other: the widest says the room. */
const standing = new Set<HTMLElement>();

function tell(): void {
  const width = Math.max(0, ...[...standing].map((node) => node.offsetWidth));
  const { style } = document.documentElement;
  if (width) style.setProperty("--ct-room-right", `calc(${width}px + var(--ct-gut))`);
  else style.removeProperty("--ct-room-right");
}

/**
 * While a panel stands at the right, `--ct-room-right` on the page says how much room it takes,
 * also as a hand widens it: a toast stops at its edge and never covers what is written in it.
 */
export function useRoomRight(panel: RefObject<HTMLElement | null>, on = true): void {
  const narrow = useNarrow();
  useLayoutEffect(() => {
    const node = panel.current;
    if (!node || narrow || !on) return;
    standing.add(node);
    tell();
    const seen = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(tell);
    seen?.observe(node);
    return () => {
      seen?.disconnect();
      standing.delete(node);
      tell();
    };
  }, [panel, narrow, on]);
}
