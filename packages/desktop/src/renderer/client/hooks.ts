import { useCallback, useRef, useSyncExternalStore } from "react";
import {
  DEFAULT_SETTINGS,
  type AppState, type CanvasDoc, type ChangeSet, type ChatMessage, type Connector, type Device, type LocaleCode,
  type ModelReadinessStatus, type ModelSetupProgressEvent, type Plugin, type Recording, type Selection, type SessionDetail, type Settings,
} from "@cocoon/shared";
import { localeNow } from "./say.js";
import { selectionCell, stateCell, type StoreState } from "./state.js";

export function useStore<T>(pick: (state: StoreState) => T): T {
  return useSyncExternalStore(stateCell.subscribe, () => pick(stateCell.get()));
}

/** For a `pick` that makes a new object or list each time: `useStore(useShallow(pick))`. */
export function useShallow<T>(pick: (state: StoreState) => T): (state: StoreState) => T {
  const held = useRef<T | undefined>(undefined);
  return (state) => {
    const next = pick(state);
    if (held.current !== undefined && shallowEqual(held.current, next)) return held.current;
    held.current = next;
    return next;
  };
}

function shallowEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length
    && keys.every((key) => Object.is((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
}

const NO_CHANGES: ChangeSet[] = [];
const NO_CONNECTORS: Connector[] = [];
const NO_PLUGINS: Plugin[] = [];
const NO_DEVICES: Device[] = [];
const NOBODY: AppState["me"] = { deviceId: "", kind: "browser", scope: { sessionId: null, docId: null, canEdit: false, canApprove: false } };

export const useSettings = (): Settings => useStore((s) => s.app?.settings ?? DEFAULT_SETTINGS);
export const useLocale = (): LocaleCode => useStore(localeNow);
/** Null until `actions.openSession(id)` has read it. */
export const useSession = (id: string | null | undefined): SessionDetail | null => useStore((s) => (id ? (s.details[id] ?? null) : null));
export const useDoc = (id: string | null | undefined): CanvasDoc | null => useStore((s) => (id ? (s.docs[id] ?? null) : null));
export const useChanges = (docId: string | null | undefined): ChangeSet[] =>
  useStore((s) => (docId ? s.changeSets[docId] : undefined) ?? NO_CHANGES);
export const useMe = (): AppState["me"] => useStore((s) => s.app?.me ?? NOBODY);
export const useConnectors = (): Connector[] => useStore((s) => s.app?.connectors ?? NO_CONNECTORS);
export const usePlugins = (): Plugin[] => useStore((s) => s.app?.plugins ?? NO_PLUGINS);
export const useDevices = (): Device[] => useStore((s) => s.app?.devices ?? NO_DEVICES);
/** The meeting of a conversation: one at most is begun in each. Undefined until it was read. */
export const useMeeting = (sessionId: string): Recording | null | undefined =>
  useStore((s) => (s.app?.voice?.meetings ? s.recordings[sessionId] && (s.recordings[sessionId][0] ?? null) : null));
export const useLink = (): "on" | "off" => useStore((s) => s.link);

export function useModel(): { status: ModelReadinessStatus | null; progress: ModelSetupProgressEvent | null } {
  return useStore(useShallow((s) => ({ status: s.app?.model ?? null, progress: s.modelProgress })));
}

/** The order of the thread, without its words: it does not move while an answer is written. */
export function useMessageIds(sessionId: string | null | undefined): string[] {
  return useStore(useShallow((s) => (sessionId ? (s.details[sessionId]?.messages.map((m) => m.id) ?? []) : [])));
}

/** One message. A component that shows it is drawn again only for it. */
export function useMessage(sessionId: string, messageId: string): ChatMessage | null {
  const pick = useCallback(
    (s: StoreState) => s.details[sessionId]?.messages.find((m) => m.id === messageId) ?? null,
    [sessionId, messageId],
  );
  return useStore(pick);
}

export const setSelection = (selection: Selection | null): void => selectionCell.set(selection);
export const useSelection = (): Selection | null => useSyncExternalStore(selectionCell.subscribe, selectionCell.get);
