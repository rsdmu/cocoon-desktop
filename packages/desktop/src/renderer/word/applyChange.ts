import { applyDocOps, describeOp, runsText, sameCells, type Block, type Change } from "@cocoon/shared";
import type { WordContext, WordParagraph, WordTable } from "./office.js";
import { editMarks, editText } from "./editText.js";
import { plain, readDocument, type Abilities, type Place } from "./readDoc.js";

/** `changed`: the words are no longer those the proposal read. `unsupported`: to be done by hand in Word. */
export type Outcome = "done" | "changed" | "unsupported";

/** The id a block has in Cocoon → the one Word gives it, when they are not the same. */
export type Aliases = Map<string, string>;

/** The tables of the last reading, which is what Cocoon knows of them. */
export type Tables = Map<string, Block>;

type TextBlock = Exclude<Block, { type: "table" } | { type: "image" }>;

const isText = (block: Block): block is TextBlock => block.type !== "table" && block.type !== "image";

export function byId(places: Place[], id: string, aliases: Aliases): Place | undefined {
  const real = aliases.get(id) ?? id;
  return places.find((place) => place.block.id === real || place.keys.includes(real));
}

type CellsOp = Extract<Change["op"], { op: "set_table_cells" }>;

/** The cells still stand beside their label, with the words that were read. */
function cellsRead(place: Place, op: CellsOp, before: string): boolean {
  if (!place.table) return false;
  try {
    return plain(describeOp({ kind: "text", blocks: [{ ...place.block, id: op.blockId }] }, op).before) === plain(before);
  } catch {
    return false;
  }
}

/**
 * The paragraph a proposal is about: by its id, else by its words when only one place has them.
 * The words must still be those that were read.
 */
export function findTarget(places: Place[], { op, before }: Change, aliases: Aliases): Place | undefined {
  if (!("blockId" in op)) return undefined;
  const wanted = plain(before);
  // A move also tells the paragraph above, which may have changed since.
  const reads = (place: Place) => (op.op === "set_table_cells" ? cellsRead(place, op, before) : op.op === "move_block" ? wanted.endsWith(plain(place.text)) : plain(place.text) === wanted);
  const named = byId(places, op.blockId, aliases);
  if (named) return reads(named) ? named : undefined;
  const alike = places.filter(reads);
  return alike.length === 1 ? alike[0] : undefined;
}

/** Where to insert. An anchor that was itself a refused insertion gives way to its own anchor. */
function findAnchor(places: Place[], afterId: string | null, all: readonly Change[], aliases: Aliases): Place | "start" | undefined {
  const seen = new Set<string>();
  let id = afterId;
  while (id !== null) {
    const place = byId(places, id, aliases);
    if (place) return place;
    if (seen.has(id)) return undefined;
    seen.add(id);
    const maker = all.find((change) => change.op.op === "insert_block" && change.op.block.id === id);
    if (maker?.op.op !== "insert_block") return undefined;
    id = maker.op.afterId;
  }
  return "start";
}

function styleFor(block: Block): string {
  switch (block.type) {
    case "heading":
      return `Heading${block.level}`;
    case "list_item": {
      const level = Math.min(5, block.indent + 1);
      return `List${block.ordered ? "Number" : "Bullet"}${level > 1 ? level : ""}`;
    }
    case "quote":
      return "Quote";
    default:
      return "Normal";
  }
}

const sameShape = (a: Block, b: Block) =>
  a.type === b.type
  && (a.type !== "heading" || a.level === (b as typeof a).level)
  && (a.type !== "list_item" || (a.ordered === (b as typeof a).ordered && a.indent === (b as typeof a).indent));

const WORD_ALIGN = { left: "Left", center: "Centered", right: "Right" } as const;

function dress(paragraph: WordParagraph, block: Block, neighbour: Block | null): void {
  // Beside its like, a new paragraph keeps the look Word gave it: the person's own styles are respected.
  if (!neighbour || !sameShape(neighbour, block)) paragraph.styleBuiltIn = styleFor(block);
  if (block.type === "paragraph" && block.align) paragraph.alignment = WORD_ALIGN[block.align];
}

const grid = (block: Extract<Block, { type: "table" }>): string[][] => {
  const rows = [block.headers, ...block.rows];
  const width = Math.max(1, ...rows.map((row) => row.length));
  return rows.map((row) => Array.from({ length: width }, (_, i) => row[i] ?? ""));
};

type Anchor = { paragraph: WordParagraph; table: WordTable | null; block: Block | null };

/** Inserts after the anchor and gives back the new last thing, to insert the next after it. */
async function insertAfter(context: WordContext, anchor: Anchor | null, block: Block, can: Abilities): Promise<Anchor | null> {
  if (block.type === "image") return null;
  const { body } = context.document;
  if (block.type === "table") {
    const values = grid(block);
    const size = [values.length, values[0].length] as const;
    const table = anchor?.table
      ? anchor.table.insertParagraphAfter("").insertTable(...size, "After", values)
      : anchor
        ? anchor.paragraph.insertTable(...size, "After", values)
        : body.insertTable(...size, "Start", values);
    table.styleBuiltIn = "GridTable1Light";
    table.headerRowCount = 1;
    await context.sync();
    return { paragraph: anchor?.paragraph as WordParagraph, table, block };
  }
  const text = runsText(block.runs);
  const paragraph = anchor?.table
    ? anchor.table.insertParagraphAfter(text)
    : anchor
      ? anchor.paragraph.insertParagraph(text, "After")
      : body.insertParagraph(text, "Start");
  dress(paragraph, block, anchor?.table ? null : (anchor?.block ?? null));
  await context.sync();
  await editMarks(context, paragraph, [{ text }], block.runs, can);
  return { paragraph, table: null, block };
}

/** The id of what was just inserted. Without ids it is found again by its words. */
async function remember(context: WordContext, made: Anchor, id: string, can: Abilities, aliases: Aliases): Promise<void> {
  if (made.table) return;
  if (!can.ids) return;
  made.paragraph.load("uniqueLocalId");
  await context.sync();
  aliases.set(id, made.paragraph.uniqueLocalId);
}

async function editTable(context: WordContext, place: Place & { table: WordTable }, block: Extract<Block, { type: "table" }>): Promise<void> {
  const { table } = place;
  const old = table.values;
  const next = grid(block);
  if (next[0].length !== (old[0]?.length ?? 0)) {
    table.insertParagraphAfter("").insertTable(next.length, next[0].length, "After", next);
    table.delete();
    await context.sync();
    return;
  }
  const shared = Math.min(old.length, next.length);
  for (let row = 0; row < shared; row += 1) {
    for (let col = 0; col < next[row].length; col += 1) {
      if ((old[row][col] ?? "") !== next[row][col]) table.getCell(row, col).value = next[row][col];
    }
  }
  if (next.length > old.length) table.addRows("End", next.length - old.length, next.slice(old.length));
  if (next.length < old.length) table.deleteRows(next.length, old.length - next.length);
  await context.sync();
}

async function replace(context: WordContext, place: Place, block: Block, can: Abilities): Promise<Outcome> {
  if (place.table) {
    if (block.type !== "table") return "unsupported";
    await editTable(context, place, block);
    return "done";
  }
  if (!isText(block) || !isText(place.block)) return "unsupported";
  await editText(context, place.paragraph, place.text, runsText(block.runs), can);
  if (!sameShape(place.block, block)) place.paragraph.styleBuiltIn = styleFor(block);
  if (block.type === "paragraph" && place.block.type === "paragraph" && block.align && block.align !== place.block.align) {
    place.paragraph.alignment = WORD_ALIGN[block.align];
  }
  await context.sync();
  await editMarks(context, place.paragraph, place.block.runs, block.runs, can);
  return "done";
}

/** Does one proposal in Word. Nothing outside it is written. */
export async function applyChange(context: WordContext, change: Change, all: readonly Change[], can: Abilities, aliases: Aliases, tables: Tables): Promise<Outcome> {
  const { op } = change;
  if (op.op === "set_title") {
    context.document.properties.title = op.title;
    await context.sync();
    return "done";
  }
  if (op.op !== "replace_block" && op.op !== "insert_block" && op.op !== "delete_block" && op.op !== "move_block" && op.op !== "set_table_cells") return "unsupported";
  const { places } = await readDocument(context, can);

  if (op.op === "insert_block") {
    if (op.block.type === "image") return "unsupported";
    const anchor = findAnchor(places, op.afterId, all, aliases);
    if (!anchor) return "changed";
    const made = await insertAfter(context, anchor === "start" ? null : anchor, op.block, can);
    if (made) await remember(context, made, op.block.id, can, aliases);
    return "done";
  }

  const target = findTarget(places, change, aliases);
  if (!target) return "changed";
  if (op.op === "replace_block") return replace(context, target, op.block, can);
  if (op.op === "set_table_cells") {
    // Lines may have changed places since Cocoon read them: another « Phone » is not this one.
    const { block } = target;
    const known = tables.get(block.id);
    if (known && !sameCells(known, block, op)) return "changed";
    for (const { row, col, text } of op.cells) target.table!.getCell(row, col).value = text;
    await context.sync();
    const written = applyDocOps({ kind: "text", blocks: [block] }, [{ ...op, blockId: block.id }]);
    if (written.kind === "text") tables.set(block.id, written.blocks[0]);
    return "done";
  }
  if (op.op === "delete_block") {
    (target.table ?? target.paragraph).delete();
    await context.sync();
    return "done";
  }
  // Word has no « move » that keeps mixed looks, notes and tables: those are left to the person.
  const { font } = target.paragraph;
  if (target.table || font.bold === null || font.italic === null) return "unsupported";
  const anchor = findAnchor(places, op.afterId, all, aliases);
  if (!anchor) return "changed";
  if (anchor === target) return "done";
  const made = await insertAfter(context, anchor === "start" ? null : anchor, target.block, can);
  if (made && !made.table) {
    if (!/^Other$/.test(target.paragraph.styleBuiltIn)) made.paragraph.styleBuiltIn = target.paragraph.styleBuiltIn;
    else made.paragraph.style = target.paragraph.style;
    await remember(context, made, op.blockId, can, aliases);
  }
  target.paragraph.delete();
  await context.sync();
  return "done";
}

/** New text after the paragraph of the cursor; a table counts as one place. */
export async function insertBlocks(context: WordContext, blocks: readonly Block[], can: Abilities): Promise<number> {
  const paragraphs = context.document.getSelection().paragraphs;
  paragraphs.load("text,styleBuiltIn,tableNestingLevel");
  await context.sync();
  const last = paragraphs.items.at(-1);
  let anchor: Anchor | null = null;
  if (last && last.tableNestingLevel > 0) {
    const table = last.parentTableOrNullObject;
    table.load("nestingLevel");
    await context.sync();
    anchor = { paragraph: last, table: table.isNullObject ? null : table, block: null };
  } else if (last) {
    anchor = { paragraph: last, table: null, block: null };
  }
  let count = 0;
  for (const block of blocks) {
    const made = await insertAfter(context, anchor, block, can);
    if (!made) continue;
    anchor = made;
    count += 1;
  }
  return count;
}
