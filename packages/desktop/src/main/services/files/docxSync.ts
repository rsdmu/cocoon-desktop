import type { Images } from "@cocoon/gateway";
import type { Bilingual, Block } from "@cocoon/shared";
import { atomsOf, viewDocx, type Unit } from "./docxRead.js";
import { carry, movable, type OldParagraph } from "./docxCarry.js";
import { heldBy, letGo } from "./docxGone.js";
import { inOrder } from "./docxMatch.js";
import { newTable, syncTable } from "./docxTable.js";
import { baseLook, newChars, pictureRun, setAlign, setKind, setRuns, type Carried, type TextBlock } from "./docxWrite.js";
import { warn } from "./words.js";
import { append, attr, child, detach, insertAfter, insertAt, isElement, topOf, xml, type XmlElement, type XmlNode } from "./xml.js";

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
/** The key order of a block that came back from a request is not ours. */
const plain = (block: Block): unknown =>
  Object.entries({ ...block, author: "" }).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1));
const isText = (block: Block): block is TextBlock => block.type !== "table" && block.type !== "image";
const kindOf = (b: Block): string =>
  b.type === "heading" ? `h${b.level}` : b.type === "list_item" ? `l${b.ordered}${b.indent}` : b.type;

/** The longest series that already stands in order: these do not move, the others go around them. */
const steady = (order: number[]): Set<number> => new Set([...inOrder(order.map((j, i) => ({ i, j, size: 1 })))].map(({ j }) => j));

/** The comments and bookmarks whose end comes before their start: Word does not take them. */
function turned(body: XmlElement): Map<XmlElement, XmlElement> {
  const ends = new Map<string, XmlElement>();
  const found = new Map<XmlElement, XmlElement>();
  const walk = (parent: XmlElement): void => parent.children.filter(isElement).forEach((node) => {
    const [, kind, side] = /^w:(bookmark|commentRange|perm)(Start|End)$/.exec(node.name) ?? [];
    const key = kind && `${kind} ${attr(node, "w:id")}`;
    if (key && side === "End") ends.set(key, node);
    else if (key && ends.has(key)) found.set(ends.get(key)!, node);
    walk(node);
  });
  walk(body);
  return found;
}

/** What the texts take from the paragraphs of others. Nobody touched the rest: nothing leaves it. */
function carriedBy(units: Unit[], blocks: Block[], unitOf: (b: Block) => Unit | null, kept: Set<Unit>): { texts: Map<Block, Carried>; unsure: boolean } {
  const written = blocks.filter(isText);
  const placeOf = new Map(written.map((block, i) => [unitOf(block), i] as const));
  const gone = new Set(units.flatMap((unit) => (unit.picture && !kept.has(unit) ? [unit.picture] : [])));
  const still = new Set<Block>();
  const olds = units.flatMap((unit): OldParagraph[] => {
    if (!isText(unit.block)) return [];
    const to = placeOf.get(unit) ?? -1;
    const atoms = to >= 0 && same(unit.block.runs, written[to].runs) ? null : movable(unit.element, gone);
    if (to >= 0 && !atoms) still.add(written[to]);
    return [{ to, atoms: atoms ?? [] }];
  });
  const { texts, unsure } = carry(olds, written.map((block) => (still.has(block) ? [] : newChars(block.runs).map(({ char }) => char))));
  return { texts: new Map([...texts].map(([i, carried]) => [written[i], carried])), unsure };
}

/**
 * Makes a Word file say what the workspace says. Blocks are found again by their id; what did not
 * change is not touched, so styles, headers, pictures and comments stay as they were.
 */
export function syncDocx(bytes: Buffer, key: string, blocks: Block[], images: Images, { fresh = false, marked = false } = {}): { bytes: Buffer; warnings: Bilingual[] } {
  const { pack, units } = viewDocx(bytes, key);
  // With its changes marked, the file shows what was taken out: its notes and pictures stay with it.
  const held = fresh || marked ? null : heldBy(pack);
  if (fresh) for (const node of [...pack.body.children]) if (isElement(node) && node.name === "w:p") detach(node);
  const turnedBefore = turned(pack.body);
  const byId = new Map(units.map((u) => [u.block.id, u]));
  const warnings = new Set<Bilingual>();
  // A table that became a paragraph, or the reverse, is a new piece in the old one's place; so is a picture put for another.
  const unitOf = (b: Block): Unit | null => {
    const unit = byId.get(b.id);
    if (!unit || (isText(b) ? !isText(unit.block) : unit.block.type !== b.type)) return null;
    return b.type === "image" && unit.block.type === "image" && unit.block.assetId !== b.assetId ? null : unit;
  };
  const kept = new Set(blocks.map(unitOf).filter((u): u is Unit => u !== null));
  const model = (b: Block): XmlElement | null => units.find((u) => !u.picture && kindOf(u.block) === kindOf(b))?.element ?? null;
  const models = new Map(blocks.map((b) => [b, model(b)] as const));
  const looks = new Map([...models].map(([b, m]) => [b, isText(b) ? baseLook(m) : ""]));

  const carried = carriedBy(fresh ? [] : units, blocks, unitOf, kept);
  if (carried.unsure) warnings.add(warn.unsurePlace);

  const elements = [...new Set(units.map((u) => u.element))];
  const order = [...new Set(blocks.map((b) => unitOf(b)?.element).filter((e): e is XmlElement => Boolean(e)))];
  const still = steady(order.map((e) => elements.indexOf(e)));
  const first = units[0]?.element ?? null;
  const start = first ? topOf(first, pack.body) : null;
  const opening = start ? pack.body.children[pack.body.children.indexOf(start) - 1] ?? null : null;

  const placed = new Set<XmlElement>();
  const added = new Set<XmlElement>();
  let last: XmlNode | null = opening;
  const place = (element: XmlElement) => {
    if (last) insertAfter(last === opening ? last : topOf(last, pack.body), element);
    else insertAt(pack.body, 0, element);
  };
  for (const block of blocks) {
    const unit = unitOf(block);
    let element: XmlElement;
    if (unit) {
      element = unit.element;
      if (placed.has(element)) {
        change(unit, block);
        continue;
      }
      if (!still.has(elements.indexOf(element))) {
        place(element);
        if (block.type === "table") added.add(element);
      }
      last = change(unit, block);
    } else {
      element = make(block);
      place(element);
      if (block.type === "table") added.add(element);
      last = element;
    }
    placed.add(element);
  }

  /** Gives back the last piece it stands on: the caption when one was added. */
  function change(unit: Unit, block: Block): XmlElement {
    if (same(plain(unit.block), plain(block))) return unit.element;
    if (block.type === "table") {
      if (syncTable(unit.element, block.headers, block.rows)) warnings.add(warn.unsurePlace);
    } else if (block.type === "image") describe(unit.picture!, block.alt);
    else if (isText(unit.block)) {
      if (kindOf(unit.block) !== kindOf(block)) setKind(pack, unit.element, block, models.get(block) ?? null);
      else if (block.type === "paragraph") setAlign(unit.element, block.align);
      if (!same(unit.block.runs, block.runs)) setRuns(unit.element, block.runs, new Set(), "", carried.texts.get(block));
    }
    if (block.type !== "image" || !block.caption) return unit.element;
    const words = caption(block.caption);
    insertAfter(unit.element, words);
    return words;
  }

  function make(block: Block): XmlElement {
    if (block.type === "table") return newTable(block.headers, block.rows);
    const paragraph = xml("<w:p/>");
    if (block.type === "image") {
      const file = images(block.assetId);
      if (file) append(paragraph, pictureRun(pack, file, block.alt));
      if (!file) warnings.add(warn.imageLost);
      else if (file.mime === "image/webp") warnings.add(warn.webp);
      if (!file || block.caption) {
        if (file) append(paragraph, xml("<w:r><w:br/></w:r>"));
        append(paragraph, ...captionRuns(block.caption || block.alt));
      }
      return paragraph;
    }
    setKind(pack, paragraph, block, models.get(block) ?? null);
    setRuns(paragraph, block.runs, new Set(), looks.get(block), carried.texts.get(block));
    return paragraph;
  }

  clean(units, kept);
  finish(pack.body, added);
  // Whole paragraphs that changed places can turn a comment around: its two ends change places too.
  for (const [end, start] of turned(pack.body)) if (!turnedBefore.has(end)) swap(end, start);
  if (held) letGo(pack, held, (title) => titleNow(title, units, blocks));
  return { bytes: pack.save(), warnings: [...warnings] };
}

const wordsOf = (block: Block): string => (isText(block) ? block.runs.map((run) => run.text).join("").trim() : "");

/** The title of a file is often its first line. When that line was changed or taken out, so is the title. */
function titleNow(title: string, units: Unit[], blocks: Block[]): string | null {
  const line = title && units.find(({ block }) => wordsOf(block) === title);
  if (!line || blocks.some((block) => wordsOf(block) === title)) return null;
  const now = blocks.find(({ id }) => id === line.block.id);
  return now ? wordsOf(now) : "";
}

function swap(first: XmlElement, second: XmlElement): void {
  const { parent } = second;
  const at = parent!.children.indexOf(second);
  insertAfter(first, second);
  insertAt(parent!, at, first);
}

function captionRuns(text: string): [XmlElement] {
  const holder = xml("<w:p/>");
  setRuns(holder, [{ text, italic: true }]);
  return [holder.children.find(isElement) ?? xml("<w:r/>")];
}

function caption(text: string): XmlElement {
  const paragraph = xml("<w:p/>");
  append(paragraph, ...captionRuns(text));
  return paragraph;
}

function describe(picture: XmlNode, alt: string): void {
  if (!isElement(picture)) return;
  for (const node of picture.children) {
    if (!isElement(node)) continue;
    if (node.name === "wp:docPr") node.attrs = node.attrs.replace(/\sdescr\s*=\s*("[^"]*"|'[^']*')/, "") + ` descr="${xmlAttr(alt)}"`;
    else describe(node, alt);
  }
}

const xmlAttr = (text: string) => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** Takes away what the person deleted. A paragraph that ends a section stays, empty. */
function clean(units: Unit[], kept: Set<Unit>): void {
  for (const element of new Set(units.map((u) => u.element))) {
    const own = units.filter((u) => u.element === element);
    const gone = own.filter((u) => !kept.has(u));
    if (gone.length === 0) continue;
    const props = child(element, "w:pPr");
    if (gone.length === own.length && !(props && child(props, "w:sectPr"))) {
      detach(element);
      continue;
    }
    const pictures = new Set(gone.flatMap((u) => (u.picture ? [u.picture] : [])));
    const words = own.find((u) => !u.picture);
    if (words && !kept.has(words)) setRuns(element, [], pictures);
    else for (const picture of pictures) detach(picture);
    // Its words are in another paragraph, and its pictures went with them.
    if (words && !kept.has(words) && !atomsOf(element).length && !(props && child(props, "w:sectPr"))) detach(element);
  }
}

/** Word wants a paragraph after a table at the end of the text or before another table. */
function finish(body: XmlElement, added: Set<XmlElement>): void {
  for (const node of [...body.children]) {
    if (!isElement(node) || !added.has(node)) continue;
    const next = body.children.slice(body.children.indexOf(node) + 1).find(isElement);
    if (!next || next.name === "w:tbl" || next.name === "w:sectPr") insertAfter(node, xml("<w:p/>"));
  }
  if (!body.children.some((n) => isElement(n) && n.name !== "w:sectPr")) insertAt(body, 0, xml("<w:p/>"));
}
