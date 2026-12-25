import { useSyncExternalStore } from "react";
import type { AppState, Device } from "@cocoon/shared";

/**
 * What the pairing dialog, the page and the question « allow this device? » must agree on:
 * a request is asked in one place at a time.
 */
interface Desk {
  /** A pairing dialog is open: it asks for its phone itself. */
  pairing: number;
  /** Closed without an answer: they stay in the list of the page. */
  later: ReadonlySet<string>;
}

let desk: Desk = { pairing: 0, later: new Set() };
const listeners = new Set<() => void>();

function set(next: Desk): void {
  desk = next;
  listeners.forEach((listener) => listener());
}

export function useDesk(): Desk {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => desk,
  );
}

/** Called when a pairing dialog opens; the answer is called when it closes. */
export function holdRequests(): () => void {
  set({ ...desk, pairing: desk.pairing + 1 });
  return () => set({ ...desk, pairing: desk.pairing - 1 });
}

/** A question can open while the person types: a key already on its way must not answer for them. */
export const ARMED_AFTER = 500;

export function askLater(id: string): void {
  set({ ...desk, later: new Set(desk.later).add(id) });
}

/** Only this computer says who comes in: never a phone, never the pane of Word. */
export function canManage(me: AppState["me"] | null | undefined): boolean {
  return Boolean(me && me.scope.canApprove && (me.kind === "desktop" || me.kind === "browser"));
}

/** The oldest first, never the client itself. */
export function waitingRequests(devices: Device[], meId: string | undefined): Device[] {
  return devices
    .filter((device) => device.status === "waiting" && device.id !== meId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}
