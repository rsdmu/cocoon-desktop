import path from "node:path";
import { strToU8 } from "fflate";
import type { DocxPackage } from "./docxParts.js";
import { all, attr, childrenOf, detach, escapeXml, innerText, isElement, writeXml, type XmlElement } from "./xml.js";

/**
 * What was taken out of the text leaves the file. A Word file keeps footnotes, comments and pictures in parts of their own:
 * without this, whoever gets the file can still read a note whose paragraph is gone. The file's properties hold the
 * headings and a small picture of the first page; Word makes both again when it saves.
 */

const NOTES = [["footnotes", "w:footnote"], ["endnotes", "w:endnote"], ["comments", "w:comment"]] as const;

interface Link { node: XmlElement; id: string; type: string; target: string | null }

export interface Held { text: string; files: Set<string> }

/** A part that cannot be read is left as it is: the text is saved all the same. */
function readable(pack: DocxPackage, part: string): XmlElement | null {
  try {
    return pack.part(part);
  } catch {
    return null;
  }
}

const relsOf = (part: string): string => path.posix.join(path.posix.dirname(part), "_rels", `${path.posix.basename(part)}.rels`);

function linksOf(pack: DocxPackage, part: string): { root: XmlElement; links: Link[] } | null {
  const root = readable(pack, part ? relsOf(part) : "_rels/.rels");
  if (!root) return null;
  const links = all(root, "Relationship").map((node) => {
    const target = attr(node, "Target") ?? "";
    const full = target.startsWith("/") ? target.slice(1) : path.posix.normalize(path.posix.join(path.posix.dirname(part || "."), target));
    return { node, id: attr(node, "Id") ?? "", type: attr(node, "Type")?.split("/").at(-1) ?? "", target: attr(node, "TargetMode") === "External" ? null : full };
  });
  return { root, links };
}

/** Every part that something in the file leads to. */
function reached(pack: DocxPackage): Set<string> {
  const found = new Set<string>();
  const follow = (part: string): void => {
    for (const { target } of linksOf(pack, part)?.links ?? []) {
      if (!target || found.has(target) || !pack.files[target]) continue;
      found.add(target);
      follow(target);
    }
  };
  follow("");
  return found;
}

export const heldBy = (pack: DocxPackage): Held => ({ text: writeXml(pack.document), files: reached(pack) });

const idsIn = (text: string, pattern: RegExp): Set<string> => new Set([...text.matchAll(pattern)].map(([, id]) => id));
const LINKED = /\s(?:r|o):\w+="([^"]+)"/g;

/** Takes away the links of a part that its text used and does not use any more. */
function unlink(pack: DocxPackage, part: string, before: string, after: string): void {
  const own = linksOf(pack, part);
  const gone = [...idsIn(before, LINKED)].filter((id) => !after.includes(`"${id}"`));
  if (!own || !gone.length) return;
  for (const { node, id } of own.links) if (gone.includes(id)) detach(node);
  pack.files[relsOf(part)] = strToU8(writeXml(own.root));
}

/** The answers and dates of a comment are in parts that name its last paragraph, or a number of its own. */
function forgetThreads(pack: DocxPackage, links: Link[], paragraphs: Set<string>): void {
  const partOf = (type: string) => links.find((link) => link.type === type)?.target ?? null;
  const drop = (part: string | null, entry: string, names: string, gone: Set<string>, also?: string): Set<string> => {
    const root = part ? readable(pack, part) : null;
    const others = new Set<string>();
    if (!part || !root) return others;
    for (const node of all(root, entry)) {
      if (!gone.has(attr(node, names) ?? "")) continue;
      if (also) others.add(attr(node, also) ?? "");
      detach(node);
    }
    pack.files[part] = strToU8(writeXml(root));
    return others;
  };
  drop(partOf("commentsExtended"), "w15:commentEx", "w15:paraId", paragraphs);
  const numbers = drop(partOf("commentsIds"), "w16cid:commentId", "w16cid:paraId", paragraphs, "w16cid:durableId");
  drop(partOf("commentsExtensible"), "w16cex:commentExtensible", "w16cex:durableId", numbers);
}

function forgetNotes(pack: DocxPackage, before: string, after: string): void {
  const links = linksOf(pack, pack.documentPath)?.links ?? [];
  for (const [type, name] of NOTES) {
    const marks = new RegExp(`<${name}Reference\\b[^>]*?\\sw:id="([^"]+)"`, "g");
    const still = idsIn(after, marks);
    const gone = new Set([...idsIn(before, marks)].filter((id) => !still.has(id)));
    const part = links.find((link) => link.type === type)?.target;
    const root = gone.size && part ? readable(pack, part) : null;
    if (!part || !root) continue;
    const had = writeXml(root);
    const paragraphs = new Set<string>();
    for (const note of all(root, name)) {
      if (!gone.has(attr(note, "w:id") ?? "")) continue;
      for (const paragraph of all(note, "w:p")) paragraphs.add(attr(paragraph, "w14:paraId") ?? "");
      detach(note);
    }
    const has = writeXml(root);
    pack.files[part] = strToU8(has);
    unlink(pack, part, had, has);
    paragraphs.delete("");
    if (type === "comments" && paragraphs.size) forgetThreads(pack, links, paragraphs);
  }
}

function forgetProperties(pack: DocxPackage, titleNow: (title: string) => string | null): void {
  const own = linksOf(pack, "");
  if (!own) return;
  for (const { node, type, target } of own.links) {
    if (type === "thumbnail") detach(node);
    const root = target && ["extended-properties", "core-properties"].includes(type) ? readable(pack, target) : null;
    if (!target || !root) continue;
    for (const list of [...all(root, "HeadingPairs"), ...all(root, "TitlesOfParts")]) detach(list);
    for (const title of all(root, "dc:title")) {
      const now = titleNow(innerText(title).trim());
      if (now !== null) title.children = now ? [{ raw: escapeXml(now), parent: title }] : [];
    }
    pack.files[target] = strToU8(writeXml(root));
  }
  pack.files["_rels/.rels"] = strToU8(writeXml(own.root));
}

/** `titleNow`: what the title of the file is to be when it was the words of a paragraph; null when it was not, or still is. */
export function letGo(pack: DocxPackage, held: Held, titleNow: (title: string) => string | null): void {
  const text = writeXml(pack.document);
  if (text === held.text) return;
  forgetNotes(pack, held.text, text);
  unlink(pack, pack.documentPath, held.text, text);
  forgetProperties(pack, titleNow);
  const still = reached(pack);
  const gone = [...held.files].filter((file) => !still.has(file));
  if (!gone.length) return;
  for (const file of gone) {
    delete pack.files[file];
    delete pack.files[relsOf(file)];
  }
  const types = readable(pack, "[Content_Types].xml");
  if (!types) return;
  for (const root of types.children.filter(isElement)) for (const node of childrenOf(root, "Override")) if (gone.includes((attr(node, "PartName") ?? "").slice(1))) detach(node);
  pack.files["[Content_Types].xml"] = strToU8(writeXml(types));
}
