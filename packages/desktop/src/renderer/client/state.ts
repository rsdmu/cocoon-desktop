import type { AppState, CanvasDoc, ChangeSet, ModelSetupProgressEvent, Selection, SessionDetail } from "@cocoon/shared";

export interface StoreState {
  link: "on" | "off";
  app: AppState | null;
  details: Record<string, SessionDetail>;
  docs: Record<string, CanvasDoc>;
  changeSets: Record<string, ChangeSet[]>;
  modelProgress: ModelSetupProgressEvent | null;
  voiceProgress: ModelSetupProgressEvent | null;
}

/** A value outside React, replaced and never changed in place, so that `Object.is` says what moved. */
export function cell<T>(first: T) {
  let value = first;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next: T): void {
      if (Object.is(next, value)) return;
      value = next;
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

export const emptyState = (): StoreState => ({ link: "off", app: null, details: {}, docs: {}, changeSets: {}, modelProgress: null, voiceProgress: null });

export const stateCell = cell<StoreState>(emptyState());
export const selectionCell = cell<Selection | null>(null);

export const getState = stateCell.get;
export function update(change: (state: StoreState) => StoreState): void {
  stateCell.set(change(stateCell.get()));
}
