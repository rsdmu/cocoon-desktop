import { runsText, type Block, type Change, type ChangeSet, type TextRun } from "@cocoon/shared";
import { cellKey } from "../work.js";
import { isText, MARKS, type Mark } from "./model.js";

export interface Proposal { setId: string; change: Change }
export type Item =
  /** A block that stands, with the proposal that would change or remove it. */
  | { kind: "block"; block: Block; proposal?: Proposal; stale?: Proposal; /** Of a table: the answers that wait, each in its cell. */ cells?: Proposal[] }
  /** A block that would be added here. */
  | { kind: "new"; block: Block; proposal: Proposal };

/** The proposals laid on the text, in the order they would be applied. Of two on one block, the chosen one is drawn. */
export function layOut(blocks: Block[], sets: ChangeSet[], chosen: string | null = null): Item[] {
  const items: Item[] = blocks.map((block) => ({ kind: "block", block }));
  const find = (id: string) => items.findIndex((item) => item.block.id === id);
  for (const set of sets) {
    for (const change of set.changes) {
      const { op, status } = change;
      if (status !== "pending" && status !== "stale") continue;
      const proposal = { setId: set.id, change };
      if (op.op === "insert_block") {
        if (find(op.block.id) >= 0 || status === "stale") continue;
        const at = op.afterId === null ? 0 : find(op.afterId) + 1;
        items.splice(op.afterId !== null && at === 0 ? items.length : at, 0, { kind: "new", block: op.block, proposal });
      } else if (op.op === "replace_block" || op.op === "delete_block" || op.op === "move_block") {
        const item = items[find(op.blockId)];
        if (item?.kind !== "block") continue;
        if (status === "stale") item.stale ??= proposal;
        else if (!item.proposal || change.id === chosen) item.proposal = proposal;
      } else if (op.op === "set_table_cells" && status === "pending") {
        const item = items[find(op.blockId)];
        if (item?.kind === "block" && item.block.type === "table") (item.cells ??= []).push(proposal);
      }
    }
  }
  // The whole table or its cells: one of the two is drawn, the one the words at the foot decide on.
  for (const item of items) {
    if (item.kind !== "block" || !item.cells || !item.proposal || item.proposal.change.op.op === "move_block") continue;
    if (item.cells.some((one) => one.change.id === chosen)) delete item.proposal;
    else delete item.cells;
  }
  return items;
}

export interface CellProposal { id: string; text: string }

/** What would come in each cell. Of two for one cell, the chosen one is drawn. */
export function cellsOf(proposals: Proposal[] | undefined, chosen: string | null): Map<string, CellProposal> {
  const out = new Map<string, CellProposal>();
  for (const { change } of proposals ?? []) {
    if (change.op.op !== "set_table_cells") continue;
    for (const cell of change.op.cells) if (!out.has(cellKey(cell)) || change.id === chosen) out.set(cellKey(cell), { id: change.id, text: cell.text });
  }
  return out;
}

export interface Piece extends TextRun { kind: "same" | "del" | "ins" }
interface Token { text: string; marks: string; run: TextRun }

/** An amount or an hour is one word: from « 1 240,50 » to « 1 300,50 », nobody reads « 240 » and « 300 ». */
const AMOUNT = String.raw`(?<![\p{L}\p{N}]|\d[.,])(?:\d{1,3}(?:[ \u00a0\u202f.,]\d{3})+(?:[.,]\d+)?|\d+[.,]\d+|\d{1,2}(?:[ \u00a0\u202f]?h(?:[ \u00a0\u202f]?\d{2})?|:\d{2}))(?![\p{L}\p{N}]|[.,]\d)`;
const TOKEN = new RegExp(String.raw`${AMOUNT}|[\p{L}\p{N}]+(?:['’](?=\p{L}))?|\s+|[^\p{L}\p{N}\s]`, "gu");

/** Words, amounts, spaces and signs. The apostrophe goes with the letters before it: « l’ », « d’ », « qu’ ». */
function tokens(runs: TextRun[]): Token[] {
  const out: Token[] = [];
  for (const run of runs) {
    for (const text of run.text.match(TOKEN) ?? []) {
      out.push({ text, marks: MARKS.map((m) => (run[m] ? 1 : 0)).join(""), run });
    }
  }
  return out;
}

const MOST_CELLS = 4_000_000;

/** Word by word: what goes, what comes, what stays. A mark that changes counts as a change of the word. */
export function diffRuns(before: TextRun[], after: TextRun[]): Piece[] {
  const a = tokens(before);
  const b = tokens(after);
  const eq = (x: Token, y: Token) => x.text === y.text && x.marks === y.marks;
  let head = 0;
  while (head < a.length && head < b.length && eq(a[head], b[head])) head += 1;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && eq(a[a.length - 1 - tail], b[b.length - 1 - tail])) tail += 1;
  const midA = a.slice(head, a.length - tail);
  const midB = b.slice(head, b.length - tail);
  const marked: Array<{ kind: Piece["kind"]; token: Token }> = [
    ...a.slice(0, head).map((token) => ({ kind: "same" as const, token })),
    ...middle(midA, midB, eq),
    ...a.slice(a.length - tail).map((token) => ({ kind: "same" as const, token })),
  ];
  return join(settleSpaces(marked));
}

function middle(a: Token[], b: Token[], eq: (x: Token, y: Token) => boolean): Array<{ kind: Piece["kind"]; token: Token }> {
  const del = a.map((token) => ({ kind: "del" as const, token }));
  const ins = b.map((token) => ({ kind: "ins" as const, token }));
  if (!a.length || !b.length || a.length * b.length > MOST_CELLS) return [...del, ...ins];
  const width = b.length + 1;
  const table = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i * width + j] = eq(a[i], b[j]) ? table[(i + 1) * width + j + 1] + 1 : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    }
  }
  const out: Array<{ kind: Piece["kind"]; token: Token }> = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && eq(a[i], b[j])) { out.push({ kind: "same", token: a[i] }); i += 1; j += 1; }
    else if (j >= b.length || (i < a.length && table[(i + 1) * width + j] >= table[i * width + j + 1])) out.push(del[i++]);
    else out.push(ins[j++]);
  }
  return out;
}

/** A lone space or comma kept between two changed words only breaks the reading: it joins them. */
function settleSpaces(list: Array<{ kind: Piece["kind"]; token: Token }>): Array<{ kind: Piece["kind"]; token: Token }> {
  const out: Array<{ kind: Piece["kind"]; token: Token }> = [];
  let del: typeof list = [];
  let ins: typeof list = [];
  // Only where words go and others come: the space must then be in both.
  const between = (text: string, next?: Piece["kind"]) =>
    /^\s+$/.test(text) && (del.length > 0 || ins.length > 0) && ((del.length > 0 && next === "ins") || (ins.length > 0 && next === "del") || (del.length > 0 && ins.length > 0 && !!next && next !== "same"));
  const flush = () => { out.push(...del, ...ins); del = []; ins = []; };
  for (let i = 0; i < list.length; i += 1) {
    const item = list[i];
    if (item.kind === "del") del.push(item);
    else if (item.kind === "ins") ins.push(item);
    else if (between(item.token.text, list[i + 1]?.kind)) {
      del.push({ kind: "del", token: item.token });
      ins.push({ kind: "ins", token: item.token });
    } else { flush(); out.push(item); }
  }
  flush();
  return out;
}

function join(list: Array<{ kind: Piece["kind"]; token: Token }>): Piece[] {
  const out: Piece[] = [];
  let key = "";
  for (const { kind, token } of list) {
    const next = kind + token.marks;
    if (next === key) out[out.length - 1].text += token.text;
    else {
      const piece: Piece = { kind, text: token.text };
      for (const m of MARKS as Mark[]) if (token.run[m]) piece[m] = true;
      out.push(piece);
      key = next;
    }
  }
  return out;
}

const SHORT = 60;
const MOST_CUTS = 5;

/** Are the two texts mixed word by word harder to read than the new one alone? */
export function rewritten(pieces: Piece[]): boolean {
  const long = { same: 0, del: 0, ins: 0 };
  let cuts = 0;
  pieces.forEach((piece, i) => {
    long[piece.kind] += piece.text.length;
    if (piece.kind !== "same" && (i === 0 || pieces[i - 1].kind === "same")) cuts += 1;
  });
  // Only words that go, or only words that come, are always read at once.
  if (!long.del || !long.ins) return false;
  const all = long.same + Math.max(long.del, long.ins);
  return all > SHORT && (long.same < all / 2 || cuts > MOST_CUTS);
}

/** The words stay and only their look would change. */
export function onlyStyle(before: Block, after: Block): boolean {
  return isText(before) && isText(after) && runsText(before.runs) === runsText(after.runs);
}
