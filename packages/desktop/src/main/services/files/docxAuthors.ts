import crypto from "node:crypto";
import { strFromU8, strToU8 } from "fflate";
import { blockText, type Block } from "@cocoon/shared";
import { viewDocx } from "./docxRead.js";
import { all, escapeXml, innerText, isElement, type XmlElement } from "./xml.js";

/** A name that no change already in the file can have, put by the comparison on each new change. */
export const newMark = (): string => `mark${crypto.randomUUID().replace(/-/g, "")}`;

const wordsOf = (block: Block): string => (block.type === "image" ? "\u0000image" : blockText(block));

function sign(node: XmlElement, mark: string, name: string): void {
  node.attrs = node.attrs.replace(`"${mark}"`, () => `"${name}"`);
  for (const child of node.children) if (isElement(child)) sign(child, mark, name);
}

/**
 * Gives each tracked change its author: « Cocoon » for the blocks it wrote, the person for all the
 * rest, deletions included, since nothing goes without their yes.
 */
export function signChanges(marked: Buffer, mark: string, original: Block[], blocks: Block[], person: string): Buffer {
  const { pack, units } = viewDocx(marked, mark.slice(4, 20));
  const signed = new Set<XmlElement>();
  let next = 0;
  for (const { block, element } of units) {
    const at = blocks.findIndex((b, i) => i >= next && wordsOf(b) === wordsOf(block));
    if (at < 0) continue;
    next = at + 1;
    if (blocks[at].author === "cocoon") sign(element, mark, "Cocoon");
    signed.add(element);
  }
  // A rewritten paragraph can stand as one struck out and one new: the first follows the second.
  const kept = new Map(blocks.map((b) => [b.id, b.author]));
  for (const paragraph of all(pack.body, "w:p")) {
    if (signed.has(paragraph)) continue;
    const struck = all(paragraph, "w:delText").map(innerText).join("");
    const source = struck && original.find((b) => wordsOf(b) === struck);
    if (source && kept.get(source.id) === "cocoon") sign(paragraph, mark, "Cocoon");
  }
  const safe = escapeXml(person);
  sign(pack.document, mark, safe);
  for (const [name, bytes] of Object.entries(pack.files)) {
    if (!/^word\/.*\.xml$/.test(name) || name === pack.documentPath) continue;
    const text = strFromU8(bytes);
    if (text.includes(mark)) pack.files[name] = strToU8(text.replaceAll(mark, () => safe));
  }
  return pack.save();
}
