import type { Change } from "@cocoon/shared";
import { GatewayError, type DocsPort, type SettingsPort } from "../ports.js";
import type { Edits } from "./edits.js";
import { buildProposal, choose, mark, refresh } from "./proposals.js";
import { toCanvas, type DocRecord, type Proposal, type Replaced } from "./record.js";
import type { Records } from "./records.js";
import { acceptedLabel, refusedLabel, WORDS } from "./words.js";

const MAX_PROPOSALS = 100;

const waitingIn = ({ set }: Proposal): string[] => set.changes.filter((change) => change.status === "pending").map((change) => change.id);

/** A set that takes another in says its changes again as they were: the same words in the same place. */
const said = ({ op }: Change): string => JSON.stringify(op);
/** What the person refused by hand in a set. */
const refusedIn = ({ set }: Proposal): Set<string> => new Set(set.changes.filter((change) => change.status === "rejected").map(said));

/** What a set had taken the place of waits again, as far as it still fits the text and nobody refused it since. */
function bringBack({ proposals, present }: DocRecord, instead: Replaced[], refused: Set<string>): Replaced[] {
  const all = instead.flatMap(({ setId, changeIds }) => {
    const proposal = proposals.find((one) => one.set.id === setId);
    return proposal ? [{ proposal, setId, changes: proposal.set.changes.filter((change) => changeIds.includes(change.id)) }] : [];
  });
  for (const { setId, changes } of all) for (const change of changes) mark(proposals, setId, [change.id], refused.has(said(change)) ? "rejected" : "pending");
  refresh(proposals, present);
  return all.flatMap(({ proposal, setId, changes }) => {
    const back = waitingIn(proposal).filter((id) => changes.some((change) => change.id === id));
    mark(proposals, setId, changes.filter((change) => !back.includes(change.id) && !refused.has(said(change))).map((change) => change.id), "replaced");
    return back.length ? [{ setId, changeIds: back }] : [];
  });
}

/** Cocoon proposes, the person decides. */
export function createDecisions(
  { find, store, tellSets }: Records,
  { commit }: Edits,
  settings: SettingsPort,
): Pick<DocsPort, "propose" | "settle" | "withdraw" | "changeSets"> {
  const proposalOf = (record: DocRecord, setId: string): Proposal => {
    const proposal = record.proposals.find((p) => p.set.id === setId);
    if (!proposal) throw new GatewayError("not_found", WORDS.setMissing);
    return proposal;
  };

  return {
    propose(input) {
      const record = find(input.docId);
      const proposal = buildProposal(record.present, record.revision, input, settings.get().locale);
      const old = record.proposals.filter(({ set }) => input.instead?.includes(set.id));
      if (old.length) proposal.instead = old.map((one) => ({ setId: one.set.id, changeIds: waitingIn(one) }));
      const made = proposal.set.changes.length > 0;
      if (!made && !old.length) return proposal.set; // Nothing to decide, nothing to keep.
      for (const one of old) mark(record.proposals, one.set.id, waitingIn(one), "replaced");
      if (made) record.proposals = [...record.proposals, proposal].slice(-MAX_PROPOSALS);
      store(record);
      // The new one first: there is always something to accept on the screen.
      tellSets([...(made ? [proposal.set] : []), ...old.map(({ set }) => set)]);
      return proposal.set;
    },

    settle(docId, setId, choice, deviceId) {
      const record = find(docId);
      const proposal = proposalOf(record, setId);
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

    withdraw(docId, setId, deviceId) {
      const record = find(docId);
      const proposal = proposalOf(record, setId);
      const { rejected } = choose(proposal, record.present, { reject: "all" });
      if (!rejected.length) return null;
      const refused = refusedIn(proposal);
      mark(record.proposals, setId, rejected, "rejected");
      const back = bringBack(record, proposal.instead ?? [], refused);
      commit(record, record.present, { deviceId, author: "user" }, {
        label: refusedLabel(rejected.length),
        settled: { setId, changeIds: [], refused: rejected, ...(back.length ? { back } : {}) },
        touched: [setId, ...back.map((one) => one.setId)],
      });
      return back.length ? proposalOf(record, back.at(-1)!.setId).set : null;
    },

    changeSets: (docId) => find(docId).proposals.map((p) => p.set),
  };
}
