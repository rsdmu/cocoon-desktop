import { describeOp, newId, sameCells, type Block, type CellsOp, type Change, type ChangeSet, type Citation, type DocOp, type LocaleCode } from "@cocoon/shared";
import { GatewayError } from "../ports.js";
import type { Footing, Proposal } from "./record.js";
import { isOp } from "./validate.js";
import { applyOps, blocksOf, stamp, stateOf, type View } from "./view.js";
import { WORDS } from "./words.js";

/** Replacing a thing by itself is not a suggestion. */
const changesNothing = (before: View, after: View, op: DocOp): boolean =>
  (op.op.startsWith("replace_") || op.op.startsWith("set_")) && stateOf(before, op) === stateOf(after, op);

/** Tries the ops one after the other on a copy; keeps those that work. The document is not touched. */
export function buildProposal(
  view: View,
  baseRevision: number,
  input: { docId: string; sessionId: string; messageId: string; summary: string; ops: Array<{ op: DocOp; reason?: string; sources?: Citation[] }> },
  locale: LocaleCode,
): Proposal {
  const changes: Change[] = [];
  const footing: Record<string, Footing> = {};
  const tables: Record<string, Block> = {};
  /** The change of this set that wrote a whole table. */
  const wrote = new Map<string, { id: string; block: Block }>();
  /** The document before each kept change, to find what a later one stands on. */
  const views: View[] = [];
  let working = view;
  for (const { op: raw, reason, sources } of input.ops) {
    if (!isOp(raw)) continue;
    const op = stamp(raw, "cocoon");
    const state = stateOf(working, op);
    if (state === null) continue;
    let next: View;
    let words: { before: string; after: string };
    try {
      next = applyOps(working, [op]);
      words = op.op === "set_title" ? { before: working.title, after: op.title } : describeOp(working.content, op, locale);
    } catch {
      continue;
    }
    if (changesNothing(working, next, op)) continue;
    const id = newId("c");
    const base = stateOf(view, op);
    footing[id] = { base, working: state };
    if (op.op === "replace_block" || op.op === "insert_block") wrote.set(op.block.id, { id, block: op.block });
    if (op.op === "set_table_cells") {
      const { blockId } = op;
      const whole = wrote.get(blockId);
      const table = whole?.block ?? blocksOf(view.content).find((block) => block.id === blockId);
      if (table) tables[blockId] = table;
      if (whole) footing[id].needs = whole.id;
    }
    // An insertion is never tied to words, only to a place: `base` differs when the place is new,
    // or when the rows were moved by an earlier change of the set.
    if (base !== state && (base === null || movedLayout(view, working, op))) {
      let at = views.length - 1;
      while (at >= 0 && stateOf(views[at]!, op) === state) at -= 1;
      const needed = changes[at];
      if (needed) footing[id].needs = needed.id;
    }
    views.push(working);
    changes.push({ id, op, ...words, ...(reason ? { reason } : {}), ...(sources?.length ? { sources } : {}), status: "pending" });
    working = next;
  }
  const set: ChangeSet = {
    id: newId("cs"),
    docId: input.docId,
    sessionId: input.sessionId,
    messageId: input.messageId,
    baseRevision,
    summary: input.summary,
    changes,
    createdAt: new Date().toISOString(),
  };
  return { set, footing, ...(Object.keys(tables).length ? { tables } : {}) };
}

function movedLayout(before: View, now: View, op: DocOp): boolean {
  return "sheetId" in op && before.layout[op.sheetId] !== now.layout[op.sheetId];
}

/** `ready`: can be accepted now. `waiting`: once the one it needs is accepted. `stale`: no more. */
type Fit = "ready" | "waiting" | "stale";

/** The answers of the set that stand in the table, `more` being those taken just now. */
const takenIn = ({ set }: Proposal, blockId: string, more: readonly string[]): CellsOp[] =>
  set.changes.flatMap(({ id, op, status }) => (op.op === "set_table_cells" && op.blockId === blockId && (status === "accepted" || more.includes(id)) ? [op] : []));

function fitOf(proposal: Proposal, change: Change, view: View, taken: readonly string[] = []): Fit {
  const footing = proposal.footing[change.id];
  if (!footing) return "stale";
  const now = stateOf(view, change.op);
  if (change.op.op === "set_table_cells") {
    const { blockId } = change.op;
    const same = sameCells(proposal.tables?.[blockId], blocksOf(view.content).find((block) => block.id === blockId), change.op, takenIn(proposal, blockId, taken));
    if (same && (now === footing.working || now === footing.base)) return "ready";
    return footing.needs && proposal.set.changes.some((one) => one.id === footing.needs && one.status === "pending" && !taken.includes(one.id)) ? "waiting" : "stale";
  }
  if (now === footing.working) return "ready";
  if (now !== footing.base) return "stale";
  if (!footing.needs) return now === null ? "stale" : "ready";
  return proposal.set.changes.find((c) => c.id === footing.needs)?.status === "pending" ? "waiting" : "stale";
}

function withStatus(set: ChangeSet, statuses: Map<string, Change["status"]>): ChangeSet {
  if (statuses.size === 0) return set;
  return { ...set, changes: set.changes.map((c) => (statuses.has(c.id) ? { ...c, status: statuses.get(c.id)! } : c)) };
}

/** Looks again at every open suggestion. Returns the sets that changed. */
export function refresh(proposals: Proposal[], view: View): ChangeSet[] {
  const touched: ChangeSet[] = [];
  for (const proposal of proposals) {
    const before = proposal.set;
    // One by one and in order: a change that needs a stale one is stale too.
    for (const change of before.changes) {
      if (change.status !== "pending" && change.status !== "stale") continue;
      const status = fitOf(proposal, change, view) === "stale" ? "stale" : "pending";
      if (status !== change.status) proposal.set = withStatus(proposal.set, new Map([[change.id, status]]));
    }
    if (proposal.set !== before) touched.push(proposal.set);
  }
  return touched;
}

export function mark(proposals: Proposal[], setId: string, ids: string[], status: Change["status"]): void {
  const proposal = proposals.find((p) => p.set.id === setId);
  if (proposal) proposal.set = withStatus(proposal.set, new Map(ids.map((id) => [id, status])));
}

type Picked = string[] | "all" | undefined;

function checkPicked(value: unknown, set: ChangeSet): asserts value is Picked {
  if (value === undefined || value === "all") return;
  if (!Array.isArray(value)) throw new GatewayError("bad_request", WORDS.badRequest);
  if (!value.every((id) => set.changes.some((c) => c.id === id))) throw new GatewayError("not_found", WORDS.setMissing);
}

/**
 * Works out a choice without writing anything. What is named must be acceptable, else the whole
 * choice is refused; « all » takes what can be taken and leaves the rest as it is.
 */
export function choose(
  proposal: Proposal,
  view: View,
  choice: { accept?: string[] | "all"; reject?: string[] | "all" },
): { view: View; accepted: string[]; rejected: string[] } {
  const { set } = proposal;
  const { accept, reject } = choice;
  checkPicked(accept, set);
  checkPicked(reject, set);
  const named = (picked: Picked, id: string) => Array.isArray(picked) && picked.includes(id);
  if ((accept === "all" && reject === "all") || set.changes.some((c) => named(accept, c.id) && named(reject, c.id))) {
    throw new GatewayError("bad_request", WORDS.badRequest);
  }
  const accepted: string[] = [];
  let next = view;
  for (const change of set.changes) {
    const wanted = named(accept, change.id);
    if (!wanted && (accept !== "all" || named(reject, change.id))) continue;
    if (change.status !== "pending" && change.status !== "stale") continue;
    const fit = change.status === "stale" ? "stale" : fitOf(proposal, change, next, accepted);
    if (fit === "ready") {
      next = applyOps(next, [change.op]);
      accepted.push(change.id);
    } else if (wanted) {
      throw new GatewayError("stale", fit === "waiting" ? WORDS.waitingChange : WORDS.staleChange);
    }
  }
  const rejected = set.changes
    .filter((c) => c.status === "pending" || c.status === "stale")
    .filter((c) => named(reject, c.id) || (reject === "all" && !named(accept, c.id)))
    .map((c) => c.id);
  return { view: next, accepted, rejected };
}
