import { runsText, type Block, type DocOp } from "@cocoon/shared";
import { cellsWritten, keepsPlace, putCells } from "../../../client/edits/cells.js";
import { indexOf, isText, type Pos, type Sel } from "./model.js";

const same = (a: Block | undefined, b: Block | undefined): boolean => a === b || (!!a && !!b && JSON.stringify(a) === JSON.stringify(b));

/** What changed between two texts, as the least operations on blocks. */
export function diffBlocks(base: Block[], next: Block[]): DocOp[] {
  const ops: DocOp[] = [];
  const old = new Map(base.map((b) => [b.id, b]));
  const kept = new Set(next.map((b) => b.id));
  for (const block of base) if (!kept.has(block.id)) ops.push({ op: "delete_block", blockId: block.id });
  const order = base.filter((b) => kept.has(b.id)).map((b) => b.id);
  let afterId: string | null = null;
  next.forEach((block, i) => {
    const was = old.get(block.id);
    if (!was) {
      ops.push({ op: "insert_block", afterId, block });
      order.splice(i, 0, block.id);
    } else {
      if (order[i] !== block.id) {
        ops.push({ op: "move_block", blockId: block.id, afterId });
        order.splice(order.indexOf(block.id), 1);
        order.splice(i, 0, block.id);
      }
      if (!same(was, block)) {
        const written = was.type === "table" && block.type === "table" ? cellsWritten(was, block) : null;
        if (!written) ops.push({ op: "replace_block", blockId: block.id, block });
        else if (written.cells.length) ops.push(written);
      }
    }
    afterId = block.id;
  });
  return ops;
}

/**
 * A new revision comes while letters typed here are not sent yet. They are put on top of it,
 * and what is written here wins over the same block: a typed letter is never lost. In a table it wins
 * over the same cell only: an answer accepted beside it stays, unless lines changed places meanwhile.
 */
export function rebase(base: Block[], local: Block[], remote: Block[]): Block[] {
  let out = [...remote];
  for (const op of diffBlocks(base, local)) {
    if (op.op === "delete_block") out = out.filter((b) => b.id !== op.blockId);
    else if (op.op === "replace_block") {
      if (indexOf(out, op.blockId) >= 0) out = out.map((b) => (b.id === op.blockId ? op.block : b));
      else out = putAfter(out, before(local, op.blockId), op.block);
    } else if (op.op === "set_table_cells") {
      const at = (blocks: Block[]) => blocks[indexOf(blocks, op.blockId)];
      const [now, mine] = [at(out), at(local)];
      const next = now?.type === "table" && keepsPlace(at(base), now, op) ? putCells(now, op) : mine;
      out = now ? out.map((b) => (b === now ? next : b)) : putAfter(out, before(local, op.blockId), mine);
    } else if (op.op === "insert_block") out = putAfter(out.filter((b) => b.id !== op.block.id), op.afterId, op.block);
    else if (op.op === "move_block") {
      const block = out.find((b) => b.id === op.blockId);
      if (block) out = putAfter(out.filter((b) => b !== block), op.afterId, block);
    }
  }
  return out;
}

const before = (blocks: Block[], id: string): string | null => blocks[indexOf(blocks, id) - 1]?.id ?? null;

function putAfter(blocks: Block[], afterId: string | null, block: Block): Block[] {
  const at = afterId === null ? 0 : indexOf(blocks, afterId) + 1;
  const i = afterId !== null && at === 0 ? blocks.length : at;
  return [...blocks.slice(0, i), block, ...blocks.slice(i)];
}

/** The same values keep the same objects, so that only the blocks that changed are drawn again. */
export function keepObjects(prev: Block[], next: Block[]): Block[] {
  const old = new Map(prev.map((b) => [b.id, b]));
  let changed = prev.length !== next.length;
  const out = next.map((block, i) => {
    const was = old.get(block.id);
    const kept = same(was, block) ? was! : block;
    if (kept !== prev[i]) changed = true;
    return kept;
  });
  return changed ? out : prev;
}

/** Where an offset stands once the words around it changed. */
export function mapOffset(before: string, after: string, offset: number): number {
  if (before === after) return offset;
  const least = Math.min(before.length, after.length);
  let head = 0;
  while (head < least && before[head] === after[head]) head += 1;
  if (offset <= head) return offset;
  let tail = 0;
  while (tail < least - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail += 1;
  if (offset >= before.length - tail) return after.length - (before.length - offset);
  return after.length - tail;
}

export function mapSel(prev: Block[], next: Block[], sel: Sel | null): Sel | null {
  if (!sel) return null;
  const move = (pos: Pos): Pos | null => {
    const was = prev[indexOf(prev, pos.blockId)];
    const now = next[indexOf(next, pos.blockId)];
    if (now) return isText(was) && isText(now) ? { ...pos, offset: mapOffset(runsText(was.runs), runsText(now.runs), pos.offset) } : pos;
    // Its block is gone: the end of the nearest one above that is still there.
    for (let i = indexOf(prev, pos.blockId) - 1; i >= 0; i -= 1) {
      const above = next[indexOf(next, prev[i].id)];
      if (isText(above)) return { blockId: above.id, offset: runsText(above.runs).length };
    }
    const first = next.find((b) => isText(b));
    return first ? { blockId: first.id, offset: 0 } : null;
  };
  const anchor = move(sel.anchor);
  const focus = move(sel.focus);
  return anchor && focus ? { anchor, focus } : null;
}
