import { cell } from "../client/state.js";
import type { Outcome } from "./applyChange.js";

/** How the document of Word stands in Cocoon. */
export interface LinkState {
  sessionId: string | null;
  docId: string | null;
  title: string;
  cut: boolean;
  sync: "reading" | "current" | "failed";
  /** Proposals that could not be done, and why. */
  problems: Record<string, Exclude<Outcome, "done"> | "failed">;
  /** The proposal being written in Word; one act at a time. */
  writing: string | null;
}

export type LinkCell = ReturnType<typeof createLinkState>;

export function createLinkState() {
  const { get, set, subscribe } = cell<LinkState>({ sessionId: null, docId: null, title: "", cut: false, sync: "reading", problems: {}, writing: null });
  return { get, subscribe, patch: (values: Partial<LinkState>) => set({ ...get(), ...values }) };
}
