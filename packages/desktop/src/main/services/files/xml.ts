/**
 * A small XML tree that gives back exactly what it read. Attributes and text stay as they were
 * written, so a Word part that was opened and saved differs only where a person changed it.
 */
export interface XmlElement {
  name: string;
  /** Raw, with their leading space: ` w:val="Heading1"`. */
  attrs: string;
  children: XmlNode[];
  parent: XmlElement | null;
}
export interface XmlText {
  /** Raw source: text with its entities, a comment, CDATA or a processing instruction. */
  raw: string;
  parent: XmlElement | null;
}
export type XmlNode = XmlElement | XmlText;

export const isElement = (node: XmlNode): node is XmlElement => "name" in node;

const TOKEN = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<\/([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=>/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|[^<]+/gy;

export function parseXml(source: string): XmlElement {
  const root: XmlElement = { name: "", attrs: "", children: [], parent: null };
  const text = source.replace(/^\uFEFF/, "");
  let at = root;
  let end = 0;
  TOKEN.lastIndex = 0;
  for (let m = TOKEN.exec(text); m; m = TOKEN.exec(text)) {
    end = TOKEN.lastIndex;
    if (m[2]) {
      const node: XmlElement = { name: m[2], attrs: m[3], children: [], parent: at };
      at.children.push(node);
      if (!m[4]) at = node;
    } else if (m[1]) {
      if (at.name !== m[1] || !at.parent) throw new Error(`Unexpected </${m[1]}>.`);
      at = at.parent;
    } else {
      at.children.push({ raw: m[0], parent: at });
    }
  }
  // A DOCTYPE stops here too: an office file has none.
  if (end !== text.length || at !== root) throw new Error("This XML part is damaged.");
  return root;
}

export function writeXml(node: XmlNode): string {
  if (!isElement(node)) return node.raw;
  const inside = node.children.map(writeXml).join("");
  if (!node.name) return inside;
  return inside ? `<${node.name}${node.attrs}>${inside}</${node.name}>` : `<${node.name}${node.attrs}/>`;
}

/** One element from its source, without a parent. */
export function xml(source: string): XmlElement {
  const node = parseXml(source).children.find(isElement);
  if (!node) throw new Error("Empty XML.");
  node.parent = null;
  return node;
}

/** Asked for each letter of a long text: most have nothing to escape. */
const SPECIAL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF&<>"]/;
export const escapeXml = (text: string): string =>
  !SPECIAL.test(text) ? text : text
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

export const unescapeXml = (raw: string): string =>
  raw.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex?: string, dec?: string, name?: string) => {
    if (name) return NAMED[name] ?? all;
    const code = hex ? Number.parseInt(hex, 16) : Number(dec);
    return code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });

export function attr(node: XmlElement, name: string): string | null {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(node.attrs);
  return m ? unescapeXml(m[1] ?? m[2]) : null;
}

export const child = (node: XmlElement, name: string): XmlElement | null =>
  (node.children.find((c) => isElement(c) && c.name === name) as XmlElement | undefined) ?? null;

export const childrenOf = (node: XmlElement, name: string): XmlElement[] =>
  node.children.filter((c): c is XmlElement => isElement(c) && c.name === name);

export function all(node: XmlElement, name: string, found: XmlElement[] = []): XmlElement[] {
  for (const c of node.children) {
    if (!isElement(c)) continue;
    if (c.name === name) found.push(c);
    all(c, name, found);
  }
  return found;
}

export const innerText = (node: XmlElement): string =>
  node.children.map((c) => (isElement(c) ? innerText(c) : unescapeXml(c.raw))).join("");

export function detach(node: XmlNode): void {
  if (!node.parent) return;
  const list = node.parent.children;
  const at = list.indexOf(node);
  // A paragraph being rebuilt has already let go of its children.
  if (at >= 0) list.splice(at, 1);
  node.parent = null;
}

export function insertAt(parent: XmlElement, index: number, node: XmlNode): void {
  detach(node);
  parent.children.splice(index, 0, node);
  node.parent = parent;
}

export const append = (parent: XmlElement, node: XmlNode): void => insertAt(parent, parent.children.length, node);

export function insertAfter(anchor: XmlNode, node: XmlNode): void {
  if (node === anchor || !anchor.parent) return;
  detach(node);
  insertAt(anchor.parent, anchor.parent.children.indexOf(anchor) + 1, node);
}

/** The ancestor that stands directly in `parent`: a new piece never slips into a content control. */
export function topOf(node: XmlNode, parent: XmlElement): XmlNode {
  let at = node;
  while (at.parent && at.parent !== parent) at = at.parent;
  return at;
}

export const clone = (node: XmlElement): XmlElement => xml(writeXml(node));

