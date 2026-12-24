import { useCallback, useSyncExternalStore } from "react";

const matches = (query: string) =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(query) : null;

function useMedia(query: string): boolean {
  const subscribe = useCallback(
    (changed: () => void) => {
      const media = matches(query);
      media?.addEventListener?.("change", changed);
      return () => media?.removeEventListener?.("change", changed);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => matches(query)?.matches ?? false, () => false);
}

/** A phone, or a window as narrow as one: the same 760 px as the tokens. */
export const useNarrow = () => useMedia("(max-width: 760px)");
/** A window too narrow for the work and the conversation side by side: a tablet held upright. */
export const useOneSide = () => useMedia("(max-width: 900px)");
/** A finger. */
export const useCoarse = () => useMedia("(pointer: coarse)");
export const useReducedMotion = () => useMedia("(prefers-reduced-motion: reduce)");
