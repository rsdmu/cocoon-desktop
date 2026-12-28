import path from "node:path";
import { strToU8 } from "fflate";
import type { Block, TextRun } from "@cocoon/shared";
import type { DocxPackage } from "./docxParts.js";
import { answered, isAsking, lookOfAnswer, release, shellOf } from "./docxControl.js";
import { atomsOf, flagsOf, type Atom, type Wrap } from "./docxRead.js";
import {
  all, append, attr, child, clone, detach, escapeXml, insertAt, isElement, parseXml, writeXml, xml,
  type XmlElement, type XmlNode,
} from "./xml.js";

/** Writing words into the paragraphs of a Word file while their look stays. */
export type TextBlock = Exclude<Block, { type: "table" | "image" }>;
interface NewChar {
  char: string;
  /** Absent: keeps the look of its neighbour. */
  flags?: Omit<TextRun, "text">;
}

const AFTER_UNDERLINE = new Set(["w:effect", "w:bdr", "w:shd", "w:fitText", "w:vertAlign", "w:rtl", "w:cs", "w:em", "w:lang", "w:eastAsianLayout", "w:specVanish", "w:oMath"]);

/** The same look with bold, italic and underline as asked, in the order Word's schema wants. */
function withFlags(look: string, flags: Omit<TextRun, "text">): string {
  const now = flagsOf(look);
  if (!now.bold === !flags.bold && !now.italic === !flags.italic && !now.underline === !flags.underline) return look;
  const props = look ? xml(look) : xml("<w:rPr/>");
  for (const node of [...props.children]) {
    if (isElement(node) && ["w:b", "w:bCs", "w:i", "w:iCs", "w:u"].includes(node.name)) detach(node);
  }
  const names = props.children.map((n) => (isElement(n) ? n.name : ""));
  let start = names.findLastIndex((n) => n === "w:rStyle" || n === "w:rFonts") + 1;
  if (flags.bold) insertAt(props, start++, xml("<w:b/>"));
  if (flags.italic) insertAt(props, start++, xml("<w:i/>"));
  if (flags.underline) {
    const before = props.children.findIndex((n) => isElement(n) && AFTER_UNDERLINE.has(n.name));
    insertAt(props, before < 0 ? props.children.length : before, xml('<w:u w:val="single"/>'));
  }
  return props.children.length ? writeXml(props) : "";
}

const newChars = (runs: TextRun[]): NewChar[] =>
  runs.flatMap(({ text, ...flags }) => [...text.replace(/\r\n?/g, "\n")].map((char) => ({ char, flags })));

export const plainChars = (text: string): NewChar[] => [...text].map((char) => ({ char }));

export function setRuns(paragraph: XmlElement, runs: TextRun[], dropped: Set<XmlNode> = new Set(), look = ""): void {
  setChars(paragraph, newChars(runs), dropped, look);
}

const MAX_COMPARED = 1500;

/** For each new character, the old one it continues, or -1. Whole words are compared, not letters. */
function continued(old: string[], now: string[]): Int32Array {
  const from = new Int32Array(now.length).fill(-1);
  let head = 0;
  while (head < old.length && head < now.length && old[head] === now[head]) from[head] = head++;
  let tail = 0;
  while (tail < old.length - head && tail < now.length - head && old[old.length - 1 - tail] === now[now.length - 1 - tail]) {
    tail += 1;
    from[now.length - tail] = old.length - tail;
  }
  const wordsOf = (chars: string[], end: number) => {
    const words: Array<{ text: string; at: number }> = [];
    for (let i = head; i < end; i += 1) {
      const joins = i > head && /[\p{L}\p{N}]/u.test(chars[i]) && /[\p{L}\p{N}]/u.test(chars[i - 1]);
      if (joins) words.at(-1)!.text += chars[i];
      else words.push({ text: chars[i], at: i });
    }
    return words;
  };
  const a = wordsOf(old, old.length - tail);
  const b = wordsOf(now, now.length - tail);
  if (!a.length || !b.length || a.length > MAX_COMPARED || b.length > MAX_COMPARED) return from;
  const best = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      best[i][j] = a[i].text === b[j].text ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1]);
    }
  }
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i].text === b[j].text) {
      [...a[i].text].forEach((_, k) => (from[b[j].at + k] = a[i].at + k));
      i += 1;
      j += 1;
    } else if (best[i + 1][j] >= best[i][j + 1]) i += 1;
    else j += 1;
  }
  return from;
}

/** Only the words that changed are written again; the others keep their font, link and colour. */
export function setChars(paragraph: XmlElement, chars: NewChar[], dropped: Set<XmlNode>, look = ""): void {
  const atoms = atomsOf(paragraph).filter((a) => !a.node || !dropped.has(a.node));
  const old = atoms.filter((a) => a.char !== undefined);
  const from = continued(old.map((a) => a.char!), chars.map((c) => c.char));
  const asBefore = old.length === from.length && from.every((i, j) => i === j);
  const changed = asBefore ? new Set<Wrap | null>() : changedWraps(paragraph, old, from);
  // The characters of one run share their flags: the look is worked out once for all of them.
  let known: { base: string; flags: NewChar["flags"]; look: string } = { base: "", flags: undefined, look: "" };
  const styled = (base: string, { flags }: NewChar): string => {
    if (!flags) return base;
    if (known.flags !== flags || known.base !== base) known = { base, flags, look: withFlags(base, flags) };
    return known.look;
  };
  const result: Atom[] = [];
  let at = 0; // in atoms
  let passed = 0; // old characters already behind
  for (let j = 0; j < chars.length; j += 1) {
    if (from[j] >= 0) {
      for (; passed <= from[j]; at += 1) {
        const atom = atoms[at];
        if (atom.char === undefined) result.push(atom);
        else if (passed++ === from[j]) result.push({ ...atom, look: styled(atom.look, chars[j]) });
      }
      continue;
    }
    let end = j;
    while (end < chars.length && from[end] < 0) end += 1;
    const next = end < chars.length ? from[end] : old.length;
    const [before, after] = [old[passed - 1], old[next]];
    const replaced = next > passed ? old[passed] : undefined;
    // A picture or a mark that stood before the old words stays before the new ones.
    if (replaced) for (; atoms[at] !== replaced; at += 1) result.push(atoms[at]);
    const like = replaced ?? before ?? after ?? { look, wrap: null };
    const base = lookOfAnswer(paragraph, like);
    // Words typed at the edge of a link are not part of it.
    const wrap = replaced ? replaced.wrap : before && after && before.wrap === after.wrap ? before.wrap : null;
    // Written after a control: its last marks stay in it, or it would be cut in two.
    while (before?.wrap && wrap !== before.wrap && atoms[at]?.node && atoms[at].wrap === before.wrap) result.push(atoms[at++]);
    for (; j < end; j += 1) result.push({ char: chars[j].char, look: styled(base, chars[j]), wrap });
    j -= 1;
  }
  for (const atom of atoms.slice(at)) if (atom.char === undefined) result.push(atom);
  rebuild(paragraph, result, changed);
  if (!asBefore) answered(paragraph);
}

/**
 * The controls and links whose words are not the same any more. The words that ask (« Click here to enter text. ») are
 * whole or gone: nothing of them is kept in an answer.
 */
function changedWraps(paragraph: XmlElement, old: Atom[], from: Int32Array): Set<Wrap | null> {
  const kept = new Set(from);
  const changed = new Set<Wrap | null>();
  const mark = (wrap: Wrap | null): void => {
    for (let one = wrap; one; one = one.outer) changed.add(one);
  };
  old.forEach((atom, i) => !kept.has(i) && mark(atom.wrap));
  from.forEach((i, j) => {
    const between = i < 0 && j > 0 && from[j - 1] >= 0 ? old[from[j - 1]] : undefined;
    if (between && between.wrap === old[from[j - 1] + 1]?.wrap) mark(between.wrap);
  });
  from.forEach((i, j) => {
    if (i >= 0 && isAsking(paragraph, old[i]) && (!old[i].wrap || changed.has(old[i].wrap))) from[j] = -1;
  });
  return changed;
}

function rebuild(paragraph: XmlElement, atoms: Atom[], changed: ReadonlySet<Wrap | null>): void {
  const inRun = new Map(atoms.filter((a) => a.node).map((a) => [a.node!, a.node!.parent?.name === "w:r"]));
  const props = child(paragraph, "w:pPr");
  paragraph.children = props ? [props] : [];
  const changedShells: XmlElement[] = [];
  const holderOf = holders(paragraph, (wrap, shell) => changed.has(wrap) && changedShells.push(shell));
  let holder = paragraph;
  let run: XmlElement | null = null;
  let last: Atom | null = null;
  let words: { raw: string; parent: XmlElement | null } | null = null;
  for (const atom of atoms) {
    if (atom.wrap !== (last?.wrap ?? null)) {
      holder = holderOf(atom.wrap);
      run = null;
    }
    const alone = atom.node && !inRun.get(atom.node);
    if (alone) {
      append(holder, atom.node!);
      run = null;
    } else {
      if (!run || last?.look !== atom.look) {
        append(holder, (run = xml(`<w:r>${atom.look}</w:r>`)));
        words = null;
      }
      if (atom.node) append(run, atom.node);
      else if (atom.char === "\t" || atom.char === "\n") append(run, xml(atom.char === "\t" ? "<w:tab/>" : "<w:br/>"));
      if (atom.node || atom.char === "\t" || atom.char === "\n") words = null;
      else if (words) words.raw += escapeXml(atom.char!);
      else {
        const t = xml('<w:t xml:space="preserve"/>');
        words = { raw: escapeXml(atom.char!), parent: t };
        t.children.push(words);
        append(run, t);
      }
    }
    last = atom;
  }
  changedShells.forEach(release);
}

/** Makes the links and the controls again around the words that stood in them. */
function holders(paragraph: XmlElement, tell: (wrap: Wrap, shell: XmlElement) => void): (wrap: Wrap | null) => XmlElement {
  const made = new Map<Wrap, { shell: XmlElement; holder: XmlElement }>();
  const holderOf = (wrap: Wrap | null): XmlElement => {
    if (!wrap) return paragraph;
    const around = holderOf(wrap.outer);
    const old = made.get(wrap);
    // Only while nothing else came after it: the order of the words comes first.
    if (old && around.children.at(-1) === old.shell) return old.holder;
    const one = shellOf(wrap.element, old !== undefined);
    append(around, one.shell);
    tell(wrap, one.shell);
    made.set(wrap, one);
    return one.holder;
  };
  return holderOf;
}

/** Paragraph properties for a kind of block, from the file's own styles. */
function propsFor(pack: DocxPackage, block: TextBlock): string {
  if (block.type === "heading") return `<w:pStyle w:val="${escapeXml(pack.styleFor(`heading${block.level}`))}"/>`;
  if (block.type === "quote") return `<w:pStyle w:val="${escapeXml(pack.styleFor("quote"))}"/>`;
  if (block.type === "list_item") {
    const level = Math.max(0, Math.min(8, block.indent));
    return `<w:pStyle w:val="${escapeXml(pack.styleFor("list"))}"/><w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${pack.numberingFor(block.ordered)}"/></w:numPr>`;
  }
  return block.align && block.align !== "left" ? `<w:jc w:val="${block.align}"/>` : "";
}

/** Makes a paragraph be this kind of block. `model` is one of the same kind already in the file. */
export function setKind(pack: DocxPackage, paragraph: XmlElement, block: TextBlock, model: XmlElement | null): void {
  const old = child(paragraph, "w:pPr");
  const section = old && child(old, "w:sectPr");
  const source = model && child(model, "w:pPr");
  const props = source ? clone(source) : xml(`<w:pPr>${model ? "" : propsFor(pack, block)}</w:pPr>`);
  for (const name of ["w:sectPr", "w:pageBreakBefore", "w:pPrChange", "w:rPr"]) {
    const node = child(props, name);
    if (node) detach(node);
  }
  if (section) append(props, section);
  if (old) detach(old);
  if (props.children.length) insertAt(paragraph, 0, props);
  if (block.type === "paragraph") setAlign(paragraph, block.align);
}

const BEFORE_JC = new Set(["w:pStyle", "w:keepNext", "w:keepLines", "w:pageBreakBefore", "w:framePr", "w:widowControl", "w:numPr", "w:suppressLineNumbers", "w:pBdr", "w:shd", "w:tabs", "w:suppressAutoHyphens", "w:kinsoku", "w:wordWrap", "w:overflowPunct", "w:topLinePunct", "w:autoSpaceDE", "w:autoSpaceDN", "w:bidi", "w:adjustRightInd", "w:snapToGrid", "w:spacing", "w:ind", "w:contextualSpacing", "w:mirrorIndents", "w:suppressOverlap"]);

export function setAlign(paragraph: XmlElement, align: "left" | "center" | "right" | undefined): void {
  let props = child(paragraph, "w:pPr");
  const old = props && child(props, "w:jc");
  const now = old ? attr(old, "w:val") : null;
  if ((now === "center" || now === "right" ? now : "left") === (align ?? "left")) return;
  if (old) detach(old);
  if (!align || align === "left") return;
  if (!props) insertAt(paragraph, 0, (props = xml("<w:pPr/>")));
  const at = props.children.findLastIndex((n) => isElement(n) && BEFORE_JC.has(n.name)) + 1;
  insertAt(props, at, xml(`<w:jc w:val="${align}"/>`));
}

/** The look of the first words of a paragraph, without bold, italic or underline. */
export const baseLook = (paragraph: XmlElement | null): string => {
  const first = paragraph && atomsOf(paragraph).find((a) => a.char !== undefined && !a.wrap);
  return first ? withFlags(first.look, {}) : "";
};

function pictureSize(bytes: Buffer, mime: string): { width: number; height: number } {
  if (mime === "image/png" && bytes.length > 24) return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  if (mime === "image/gif" && bytes.length > 10) return { width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8) };
  if (mime === "image/webp" && bytes.length > 29) {
    const kind = bytes.toString("latin1", 12, 16);
    if (kind === "VP8X") return { width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) };
    if (kind === "VP8 ") return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
    const both = bytes.readUInt32LE(21);
    return { width: 1 + (both & 0x3fff), height: 1 + ((both >> 14) & 0x3fff) };
  }
  for (let at = 2; at + 9 < bytes.length && bytes[at] === 0xff; at += 2 + bytes.readUInt16BE(at + 2)) {
    const mark = bytes[at + 1];
    if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) {
      return { width: bytes.readUInt16BE(at + 7), height: bytes.readUInt16BE(at + 5) };
    }
  }
  return { width: 400, height: 300 };
}

const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const DRAW = "http://schemas.openxmlformats.org/drawingml/2006";

/** Adds a picture to the file and gives the run that shows it, at most 6 inches wide. */
export function pictureRun(pack: DocxPackage, asset: { mime: string; bytes: Buffer }, alt: string): XmlElement {
  const ext = asset.mime === "image/jpeg" ? "jpeg" : asset.mime.slice(6);
  const folder = path.posix.dirname(pack.documentPath);
  let n = 1;
  while (pack.has(new RegExp(`/media/cocoon${n}\\.`))) n += 1;
  pack.files[`${folder}/media/cocoon${n}.${ext}`] = asset.bytes;

  const relsPath = `${folder}/_rels/${path.posix.basename(pack.documentPath)}.rels`;
  const rels = pack.part(relsPath) ?? parseXml(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>`);
  append(rels.children.find(isElement)!, xml(`<Relationship Id="rIdCocoonPic${n}" Type="${REL}/image" Target="media/cocoon${n}.${ext}"/>`));
  pack.files[relsPath] = strToU8(writeXml(rels));
  const types = pack.part("[Content_Types].xml")!;
  if (!all(types, "Default").some((d) => attr(d, "Extension")?.toLowerCase() === ext)) {
    insertAt(types.children.find(isElement)!, 0, xml(`<Default Extension="${ext}" ContentType="${asset.mime}"/>`));
    pack.files["[Content_Types].xml"] = strToU8(writeXml(types));
  }

  const { width, height } = pictureSize(asset.bytes, asset.mime);
  const scale = Math.min(1, (6 * 96) / Math.max(1, width)) * 9525;
  const [cx, cy] = [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
  const id = 9000 + n;
  return xml(
    `<w:r><w:drawing><wp:inline xmlns:wp="${DRAW}/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Picture ${n}" descr="${escapeXml(alt)}"/>` +
      `<a:graphic xmlns:a="${DRAW}/main"><a:graphicData uri="${DRAW}/picture"><pic:pic xmlns:pic="${DRAW}/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="Picture ${n}"/><pic:cNvPicPr/></pic:nvPicPr>` +
      `<pic:blipFill><a:blip xmlns:r="${REL}" r:embed="rIdCocoonPic${n}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
      `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`,
  );
}
