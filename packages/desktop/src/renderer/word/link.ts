import type { Change } from "@cocoon/shared";
import type { Bridge, WordSelection } from "./bridge.js";
import { createDocSync, type DocSyncDeps } from "./docSync.js";
import { createLinkState } from "./linkState.js";
import { createProposals, type ProposalsDeps } from "./proposals.js";
import { createTurns } from "./turns.js";

export interface LinkDeps extends Omit<DocSyncDeps, "bridge" | "state" | "turns">, Pick<ProposalsDeps, "changeSet" | "onMissed"> {
  bridge: Bridge;
  onSelection: (selection: (WordSelection & { docId: string }) | null) => void;
}

export type Link = ReturnType<typeof createLink>;

/** The document of Word on one side, Cocoon on the other, and what goes between them. */
export function createLink(deps: LinkDeps) {
  const { bridge } = deps;
  const state = createLinkState();
  const turns = createTurns();
  const docs = createDocSync({ ...deps, state, turns });
  const { settle, follow, insert } = createProposals({ ...deps, state, turns, onWritten: () => void docs.sync().catch(() => undefined) });
  let unwatch = () => {};

  function selected(selection: WordSelection | null): void {
    const { docId } = state.get();
    deps.onSelection(selection && docId ? { docId, ...selection } : null);
  }

  return {
    state,
    tracks: bridge.tracks,
    sync: docs.sync,
    settle,
    follow,
    insert,
    goTo: (change: Change) => bridge.goTo(change),

    async start(): Promise<void> {
      await docs.openSession();
      await docs.sync();
      unwatch();
      unwatch = bridge.watch(docs.changed, selected);
    },

    async newConversation(): Promise<void> {
      await docs.startSession(state.get().title || deps.untitled);
      await docs.sync();
    },

    stop(): void {
      docs.stop();
      unwatch();
    },
  };
}
