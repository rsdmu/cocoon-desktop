import path from "node:path";
import type { Bilingual, Block, TextRun } from "@cocoon/shared";
import type { OpenedFile } from "@cocoon/gateway";
import { DocxPackage } from "./docxParts.js";
import { warn } from "./words.js";
import { all, attr, child, isElement, unescapeXml, writeXml, type XmlElement, type XmlNode } from "./xml.js";

/**
 * One place in a paragraph: a character with its look, or something that has no words (a picture,
 * a bookmark, the mark of a footnote). Editing keeps the second kind where it stands.
 */
export interface Atom {
  char?: string;
  node?: XmlNode;
  /** The run properties, as XML; "" when there are none. */
  look: string;
  wrap: Wrap | null;
}

/** A link, a field or a content control around some words of a paragraph, and what is around that one. */
export interface Wrap {
  element: XmlElement;
  outer: Wrap | null;
}

/** A block of the workspace and the place it has in the Word file. */
export interface Unit {
  block: Block;
  element: XmlElement;
  /** For a picture: its own atom's node, inside `element`. */
  picture?: XmlNode;
}

const PICTURES: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp" };
const WRAPS = new Set(["w:hyperlink", "w:fldSimple", "w:sdt"]);
const SEE_THROUGH = new Set(["w:ins", "w:moveTo", "w:smartTag", "w:sdt", "w:sdtContent", "w:customXml", "w:dir", "w:bdo"]);
const GONE = new Set(["w:del", "w:moveFrom", "w:sdtPr", "w:sdtEndPr", "w:smartTagPr", "w:customXmlPr"]);

/** The pieces of these names in reading order, those inside content controls too. */
export function inside(parent: XmlElement, names: readonly string[], found: XmlElement[] = []): XmlElement[] {
  for (const node of parent.children) {
    if (!isElement(node)) continue;
    if (names.includes(node.name)) found.push(node);
    else if (SEE_THROUGH.has(node.name)) inside(node, names, found);
  }
  return found;
}

export function atomsOf(paragraph: XmlElement): Atom[] {
  const atoms: Atom[] = [];
  const walk = (parent: XmlElement, wrap: Wrap | null): void => {
    for (const node of parent.children) {
      if (!isElement(node)) continue;
      if (node.name === "w:r") readRun(node, wrap, atoms);
      else if (WRAPS.has(node.name)) walk(node, { element: node, outer: wrap });
      else if (SEE_THROUGH.has(node.name)) walk(node, wrap);
      else if (node.name !== "w:pPr" && !GONE.has(node.name)) atoms.push({ node, look: "", wrap });
    }
  };
  walk(paragraph, null);
  return atoms;
}

function readRun(run: XmlElement, wrap: Wrap | null, atoms: Atom[]): void {
  const props = child(run, "w:rPr");
  const look = props ? writeXml(props) : "";
  for (const node of run.children) {
    if (!isElement(node) || node.name === "w:rPr") continue;
    if (node.name === "w:t") {
      const text = node.children.map((c) => (isElement(c) ? "" : unescapeXml(c.raw))).join("");
      for (const char of text) atoms.push({ char, look, wrap });
    } else if (node.name === "w:tab") atoms.push({ char: "\t", look, wrap });
    else if (node.name === "w:br" && !attr(node, "w:type")) atoms.push({ char: "\n", look, wrap });
    else if (node.name === "w:cr") atoms.push({ char: "\n", look, wrap });
    else if (node.name === "w:noBreakHyphen") atoms.push({ char: "\u2011", look, wrap });
    else if (node.name !== "w:delText") atoms.push({ node, look, wrap });
  }
}

const isOn = (look: string, tag: string): boolean => {
  const m = new RegExp(`<w:${tag}(?:\\s[^>]*?w:val="([^"]*)")?[^>]*>`).exec(look);
  return m !== null && !["0", "false", "off", "none"].includes(m[1] ?? "");
};

export const flagsOf = (look: string): Omit<TextRun, "text"> => ({
  ...(isOn(look, "b") ? { bold: true } : {}),
  ...(isOn(look, "i") ? { italic: true } : {}),
  ...(isOn(look, "u") ? { underline: true } : {}),
});

/** Joins neighbours that look the same, so that one sentence is one run. */
export function joinRuns(runs: TextRun[]): TextRun[] {
  const out: TextRun[] = [];
  for (const run of runs) {
    const last = out.at(-1);
    if (!run.text) continue;
    if (last && !last.bold === !run.bold && !last.italic === !run.italic && !last.underline === !run.underline) last.text += run.text;
    else out.push({ ...run });
  }
  return out;
}

function runsOf(atoms: Atom[]): TextRun[] {
  const runs: TextRun[] = [];
  let look: string | null = null;
  for (const atom of atoms) {
    if (atom.char === undefined) continue;
    if (atom.look === look) runs.at(-1)!.text += atom.char;
    else runs.push({ text: atom.char, ...flagsOf((look = atom.look)) });
  }
  return joinRuns(runs);
}

export const cellText = (cell: XmlElement): string =>
  all(cell, "w:p").map((p) => atomsOf(p).map((a) => a.char ?? "").join("")).join("\n").trim();

const spanOf = (cell: XmlElement): number => {
  const props = child(cell, "w:tcPr");
  const span = props && child(props, "w:gridSpan");
  return Math.max(1, Math.min(60, Number(span && attr(span, "w:val")) || 1));
};

/** The cells of a row by column. A cell over two columns is there once, then as null. */
export const rowCells = (row: XmlElement): Array<XmlElement | null> =>
  inside(row, ["w:tc"]).flatMap((cell) => [cell, ...Array<null>(spanOf(cell) - 1).fill(null)]);

export function readTable(table: XmlElement): string[][] {
  const rows = inside(table, ["w:tr"]).map((row) => rowCells(row).map((cell) => (cell ? cellText(cell) : "")));
  const width = Math.max(1, ...rows.map((r) => r.length));
  return rows.map((r) => [...r, ...Array<string>(width - r.length).fill("")]);
}

/** The cells that a merged one covers, and those that a short row does not have: they read as empty. */
function halvesOf(table: XmlElement): string[] {
  const rows = inside(table, ["w:tr"]).map(rowCells);
  const width = Math.max(1, ...rows.map((row) => row.length));
  return rows.flatMap((row, r) => Array.from({ length: width }, (_, c) => {
    const cell = row[c];
    const props = cell && child(cell, "w:tcPr");
    const merge = props && child(props, "w:vMerge");
    return !cell || (merge && attr(merge, "w:val") !== "restart") ? `${r}:${c}` : "";
  }).filter(Boolean));
}

export interface DocxView {
  pack: DocxPackage;
  units: Unit[];
  assets: Array<{ id: string; mime: string; bytes: Buffer }>;
  warnings: Bilingual[];
  halves: Record<string, string[]>;
}

/** `key` names the file (the start of its SHA-256): the same file always gives the same ids. */
export function viewDocx(bytes: Uint8Array, key: string): DocxView {
  const pack = new DocxPackage(bytes);
  const units: Unit[] = [];
  const assets = new Map<string, { id: string; mime: string; bytes: Buffer }>();
  const seen = new Set<Bilingual>();
  const halves: Record<string, string[]> = {};

  inside(pack.body, ["w:p", "w:tbl"]).forEach((element, index) => {
    const id = `s${key}_${index}`;
    if (element.name === "w:tbl") {
      const [headers = [], ...rows] = readTable(element);
      if (all(element, "w:gridSpan").length || all(element, "w:vMerge").length) seen.add(warn.mergedCells);
      const covered = halvesOf(element);
      if (covered.length) halves[id] = covered;
      units.push({ element, block: { id, type: "table", headers, rows, author: "source" } });
      return;
    }
    const atoms = atomsOf(element);
    atoms.forEach((atom, at) => {
      if (!atom.node || !isElement(atom.node)) return;
      const blip = all(atom.node, "a:blip")[0];
      const file = blip ? pack.target(attr(blip, "r:embed")) : null;
      const mime = file ? PICTURES[path.posix.extname(file).toLowerCase()] : undefined;
      if ((file && !mime) || (atom.node.name === "w:pict" && all(atom.node, "v:imagedata").length)) seen.add(warn.oddPictures);
      if (blip && !file && attr(blip, "r:link")) seen.add(warn.linkedPictures);
      if (!file || !mime || !pack.files[file]) return;
      const assetId = `a${key}_${path.posix.basename(file).replace(/[^\w.-]/g, "")}`;
      assets.set(assetId, { id: assetId, mime, bytes: Buffer.from(pack.files[file]) });
      const about = all(atom.node, "wp:docPr")[0];
      const alt = (about && (attr(about, "descr") || attr(about, "title"))) || "";
      units.push({ element, picture: atom.node, block: { id: `${id}_i${at}`, type: "image", assetId, alt, author: "source" } });
    });
    const runs = runsOf(atoms);
    if (!runs.some((r) => r.text.trim())) return;
    units.push({ element, block: { ...textBlock(pack, element, runs), id, author: "source" } });
  });

  for (const w of warningsOf(pack)) seen.add(w);
  return { pack, units, assets: [...assets.values()], warnings: [...seen], halves };
}

type WithoutId<T> = T extends unknown ? Omit<T, "id" | "author"> : never;

function textBlock(pack: DocxPackage, element: XmlElement, runs: TextRun[]): WithoutId<Exclude<Block, { type: "table" | "image" }>> {
  const look = pack.look(element);
  if (look.heading) return { type: "heading", level: look.heading, runs };
  if (look.list) return { type: "list_item", ordered: look.list.ordered, indent: look.list.indent, runs };
  if (look.quote) return { type: "quote", runs };
  const props = child(element, "w:pPr");
  const jc = props && child(props, "w:jc");
  const align = jc ? { center: "center", right: "right", end: "right" }[attr(jc, "w:val") ?? ""] : undefined;
  return { type: "paragraph", runs, ...(align ? { align: align as "center" | "right" } : {}) };
}

function warningsOf(pack: DocxPackage): Bilingual[] {
  const text = writeXml(pack.body);
  const words = (pattern: RegExp) =>
    Object.keys(pack.files).filter((n) => pattern.test(n)).some((n) => /<w:t[ >][^<]*[^\s<]/.test(Buffer.from(pack.files[n]).toString("utf8")));
  const found: Array<[boolean, Bilingual]> = [
    [/<w:(ins|del|moveFrom|moveTo)\s/.test(text), warn.tracked],
    [/<w:commentReference\b/.test(text), warn.comments],
    [/<w:(footnote|endnote)Reference\b/.test(text), warn.notes],
    [words(/^word\/(header|footer)\d*\.xml$/), warn.headers],
    [/<w:txbxContent\b/.test(text) || pack.has(/^word\/(charts|diagrams)\//), warn.boxes],
    [/<m:oMath\b/.test(text), warn.equations],
    [pack.has(/^word\/(activeX)\//i) || /<w:object\b/.test(text), warn.objects],
    [pack.has(/vbaProject\.bin$/i), warn.macros],
  ];
  return found.filter(([yes]) => yes).map(([, w]) => w);
}

export function openDocx(bytes: Buffer, key: string): Pick<OpenedFile, "content" | "warnings" | "assets" | "halves"> {
  const { units, assets, warnings, halves } = viewDocx(bytes, key);
  return { content: { kind: "text", blocks: units.map((u) => u.block) }, warnings, assets, ...(Object.keys(halves).length ? { halves } : {}) };
}
