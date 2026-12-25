import { useSyncExternalStore } from "react";

/**
 * The change the words at the foot decide on, when several wait. A press on another one in the
 * document chooses it; the foot goes from one to the next. Nobody has to look for which one it is.
 */
let chosen: string | null = null;
const listeners = new Set<() => void>();

export function choose(changeId: string | null): void {
  if (changeId === chosen) return;
  chosen = changeId;
  for (const listener of listeners) listener();
}

/** What is chosen at this moment, for an effect that runs after another one chose. */
export const chosenNow = (): string | null => chosen;

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useChosen = (): string | null => useSyncExternalStore(subscribe, chosenNow);
