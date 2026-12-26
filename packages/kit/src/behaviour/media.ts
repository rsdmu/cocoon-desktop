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
const NARROW = "(max-width: 760px)";
export const useNarrow = () => useMedia(NARROW);
export const isNarrow = (): boolean => matches(NARROW)?.matches ?? false;
/** A finger. */
export const useCoarse = () => useMedia("(pointer: coarse)");
export const useReducedMotion = () => useMedia("(prefers-reduced-motion: reduce)");
