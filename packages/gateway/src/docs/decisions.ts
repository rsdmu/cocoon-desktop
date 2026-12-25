import { GatewayError, type DocsPort, type SettingsPort } from "../ports.js";
import type { Edits } from "./edits.js";
import { buildProposal, choose, mark } from "./proposals.js";
import { toCanvas } from "./record.js";
import type { Records } from "./records.js";
import { acceptedLabel, refusedLabel, WORDS } from "./words.js";

const MAX_PROPOSALS = 100;

/** Cocoon proposes, the person decides. */
export function createDecisions(
  { find, store, tellSets }: Records,
  { commit }: Edits,
  settings: SettingsPort,
): Pick<DocsPort, "propose" | "settle" | "changeSets"> {
  return {
    propose(input) {
      const record = find(input.docId);
      const proposal = buildProposal(record.present, record.revision, input, settings.get().locale);
      const old = record.proposals.filter(({ set }) => input.instead?.includes(set.id));
      const made = proposal.set.changes.length > 0;
      if (!made && !old.length) return proposal.set; // Nothing to decide, nothing to keep.
      for (const { set } of old) mark(record.proposals, set.id, set.changes.filter((c) => c.status === "pending").map((c) => c.id), "replaced");
      if (made) record.proposals = [...record.proposals, proposal].slice(-MAX_PROPOSALS);
      store(record);
      // The new one first: there is always something to accept on the screen.
      tellSets([...(made ? [proposal.set] : []), ...old.map(({ set }) => set)]);
      return proposal.set;
    },

    settle(docId, setId, choice, deviceId) {
      const record = find(docId);
      const proposal = record.proposals.find((p) => p.set.id === setId);
      if (!proposal) throw new GatewayError("not_found", WORDS.setMissing);
      if (typeof choice !== "object" || choice === null) throw new GatewayError("bad_request", WORDS.badRequest);
      let result: ReturnType<typeof choose>;
      try {
        result = choose(proposal, record.present, choice);
      } catch (error) {
        if (error instanceof GatewayError && error.code === "stale") throw new GatewayError("stale", error.words, toCanvas(record));
        throw error;
      }
      const { view, accepted, rejected } = result;
      mark(record.proposals, setId, rejected, "rejected");
      mark(record.proposals, setId, accepted, "accepted");
      if (accepted.length + rejected.length > 0) {
        const titled = proposal.set.changes.some((c) => accepted.includes(c.id) && c.op.op === "set_title");
        if (titled) record.autoTitle = false;
        // One step of undo, whatever was decided: a refusal is taken back like an acceptance.
        commit(record, view, { deviceId, author: accepted.length ? "cocoon" : "user" }, {
          label: accepted.length ? acceptedLabel(accepted.length) : refusedLabel(rejected.length),
          settled: { setId, changeIds: accepted, ...(rejected.length ? { refused: rejected } : {}) },
          touched: [setId],
        });
      }
      return { doc: toCanvas(record), changeSet: proposal.set };
    },

    changeSets: (docId) => find(docId).proposals.map((p) => p.set),
  };
}
