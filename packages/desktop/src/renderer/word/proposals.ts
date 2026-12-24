import type { Block, ChangeSet } from "@cocoon/shared";
import { ClientError, type CocoonClient } from "../client/types.js";
import { problemWords } from "../i18n/word.js";
import type { Bridge } from "./bridge.js";
import type { LinkCell } from "./linkState.js";
import type { Turns } from "./turns.js";

export type Settle = CocoonClient["settle"];
export type Choice = Parameters<Settle>[2];
export type Settled = Awaited<ReturnType<Settle>>;

export interface ProposalsDeps {
  bridge: Pick<Bridge, "apply" | "insert">;
  state: LinkCell;
  turns: Turns;
  /** What the store holds of these proposals. */
  changeSet: (docId: string, setId: string) => ChangeSet | undefined;
  /** Word was written: Cocoon must read it again. */
  onWritten: () => void;
  /** Something accepted elsewhere could not be written in Word. */
  onMissed: () => void;
}

/** From a yes to the words in Word. */
export function createProposals(deps: ProposalsDeps) {
  const { bridge, state, turns } = deps;
  /** Written in Word, but Cocoon did not hear it yet: never written twice. */
  const written = new Set<string>();

  /** Resolves to the proposals that now stand in the document, in order. The others say why in `problems`. */
  async function write(changeSet: ChangeSet, ids: readonly string[]): Promise<string[]> {
    const done: string[] = [];
    for (const change of changeSet.changes) {
      if (!ids.includes(change.id)) continue;
      const { [change.id]: _, ...problems } = state.get().problems;
      state.patch({ writing: change.id, problems });
      const outcome = written.has(change.id) ? "done" : await bridge.apply(change, changeSet.changes).catch(() => "failed" as const);
      if (outcome === "done") {
        written.add(change.id);
        done.push(change.id);
      } else {
        state.patch({ problems: { ...state.get().problems, [change.id]: outcome } });
      }
    }
    return done;
  }

  function endWriting(): void {
    state.patch({ writing: null });
    deps.onWritten();
  }

  /**
   * Every yes and no given in the pane passes here, whichever button was pressed. Word is written
   * first: a proposal counts as accepted only once it stands in the document.
   */
  function settle(docId: string, setId: string, choice: Choice, base: Settle): Promise<Settled> {
    const { accept } = choice;
    if (!accept || docId !== state.get().docId) return base(docId, setId, choice);
    return turns(async () => {
      const changeSet = deps.changeSet(docId, setId);
      if (!changeSet) return base(docId, setId, choice);
      const ids = changeSet.changes.filter((change) => change.status === "pending" && (accept === "all" || accept.includes(change.id))).map((change) => change.id);
      try {
        const done = await write(changeSet, ids);
        if (ids.length > 0 && done.length === 0) {
          const why = state.get().problems[ids[0]] ?? "failed";
          throw new ClientError(why === "changed" ? "stale" : why === "unsupported" ? "unsupported" : "internal", problemWords[why]);
        }
        return await base(docId, setId, { ...choice, accept: done });
      } finally {
        endWriting();
      }
    });
  }

  /** A yes given in the window of Cocoon: the document in Word follows. */
  async function follow(next: ChangeSet): Promise<void> {
    if (next.docId !== state.get().docId) return;
    // Read now: the store is about to learn the answer.
    const waited = new Set(deps.changeSet(next.docId, next.id)?.changes.flatMap((one) => (one.status === "pending" ? one.id : [])));
    const ids = next.changes.filter(({ id, status }) => status === "accepted" && waited.has(id) && !written.has(id)).map(({ id }) => id);
    if (ids.length === 0) return;
    const done = await turns(() => write(next, ids).finally(endWriting));
    if (done.length < ids.length) deps.onMissed();
  }

  function insert(blocks: readonly Block[]): Promise<number> {
    return turns(() => {
      state.patch({ writing: "insert" });
      return bridge.insert(blocks).finally(endWriting);
    });
  }

  return { settle, follow, insert };
}
