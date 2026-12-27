import path from "node:path";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { MAX_UNPACKED, MAX_XML, TooLarge } from "./formats.js";
import {
  all, append, attr, child, childrenOf, escapeXml, insertAt, isElement, parseXml, writeXml, xml,
  type XmlElement,
} from "./xml.js";

/** The parts of a Word file that Cocoon reads or adds to. The others pass through untouched. */
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const WORD_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml";

export type StyleKind = "heading1" | "heading2" | "heading3" | "quote" | "list";

export interface ParagraphLook {
  heading: 1 | 2 | 3 | null;
  quote: boolean;
  list: { ordered: boolean; indent: number } | null;
}

interface Style {
  id: string;
  name: string;
  basedOn: string | null;
  outline: number | null;
  numId: string | null;
  level: number;
}

/** Refuses an archive that holds far more than any office file. Nothing is unpacked past the size it says it has. */
export function checkArchive(bytes: Uint8Array): void {
  let files = 0;
  let total = 0;
  let words = 0;
  unzipSync(bytes, {
    filter: ({ name, originalSize }) => {
      files += 1;
      total += originalSize;
      if (/\.(xml|rels|vml)$/i.test(name)) words += originalSize;
      if (total > MAX_UNPACKED || words > MAX_XML || files > 20_000) throw new TooLarge();
      return false;
    },
  });
}

export class DocxPackage {
  readonly files: Record<string, Uint8Array>;
  readonly documentPath: string;
  readonly document: XmlElement;
  readonly body: XmlElement;
  private readonly styles = new Map<string, Style>();
  private readonly numberFormats = new Map<string, string[]>();
  private readonly relations = new Map<string, string>();
  private readonly made = new Map<string, string>();

  constructor(bytes: Uint8Array) {
    checkArchive(bytes);
    this.files = unzipSync(bytes);
    const rootRels = this.part("_rels/.rels");
    const main = rootRels && all(rootRels, "Relationship").find((r) => attr(r, "Type")?.endsWith("/officeDocument"));
    this.documentPath = (main && attr(main, "Target")?.replace(/^\//, "")) || "word/document.xml";
    const document = this.part(this.documentPath);
    const body = document && all(document, "w:body")[0];
    if (!document || !body) throw new Error("No Word document in this file.");
    this.document = document;
    this.body = body;
    this.readRelations();
    this.readStyles();
    this.readNumbering();
  }

  part(name: string): XmlElement | null {
    const bytes = this.files[name];
    return bytes ? parseXml(strFromU8(bytes)) : null;
  }

  has(pattern: RegExp): boolean {
    return Object.keys(this.files).some((name) => pattern.test(name));
  }

  save(): Buffer {
    this.files[this.documentPath] = strToU8(writeXml(this.document));
    // The content types come first: some readers look at the first entry only.
    const { "[Content_Types].xml": types, ...rest } = this.files;
    return Buffer.from(zipSync({ "[Content_Types].xml": types, ...rest }, { level: 6 }));
  }

  /** The file behind a relation of the document (`rId4` → `word/media/image1.png`). */
  target(relationId: string | null): string | null {
    return (relationId && this.relations.get(relationId)) || null;
  }

  look(paragraph: XmlElement): ParagraphLook {
    const props = child(paragraph, "w:pPr");
    const styleId = props && child(props, "w:pStyle") ? attr(child(props, "w:pStyle")!, "w:val") : null;
    const chain = this.chain(styleId);
    const heading = chain.map((s) => this.headingOf(s)).find((h) => h !== null) ?? null;
    const own = props && child(props, "w:numPr");
    const ownId = own && child(own, "w:numId") ? attr(child(own, "w:numId")!, "w:val") : null;
    const ownLevel = own && child(own, "w:ilvl") ? Number(attr(child(own, "w:ilvl")!, "w:val")) || 0 : null;
    const styled = chain.find((s) => s.numId !== null);
    const numId = ownId ?? styled?.numId ?? null;
    const list = heading === null && numId !== null && numId !== "0"
      ? { ordered: this.isOrdered(numId, ownLevel ?? styled?.level ?? 0), indent: this.indentOf(chain, ownLevel ?? styled?.level ?? 0) }
      : null;
    return { heading, quote: chain.some((s) => /^(intense )?quote$/.test(s.name)), list };
  }

  private chain(styleId: string | null): Style[] {
    const found: Style[] = [];
    for (let id = styleId; id && found.length < 12; id = this.styles.get(id)?.basedOn ?? null) {
      const style = this.styles.get(id);
      if (!style) break;
      found.push(style);
    }
    return found;
  }

  private headingOf(style: Style): 1 | 2 | 3 | null {
    if (style.name === "title") return 1;
    const named = /^heading (\d)$/.exec(style.name);
    const level = named ? Number(named[1]) : style.outline !== null && style.outline < 9 ? style.outline + 1 : 0;
    return level ? (Math.min(3, level) as 1 | 2 | 3) : null;
  }

  private isOrdered(numId: string, level: number): boolean {
    const formats = this.numberFormats.get(numId);
    const format = formats?.[level] ?? formats?.[0];
    return format !== undefined && format !== "bullet" && format !== "none";
  }

  /** Word's « List Bullet 2 » has its own numbering at level 0. */
  private indentOf(chain: Style[], level: number): number {
    const named = /^list (?:bullet|number) (\d)$/.exec(chain[0]?.name ?? "");
    return level || (named ? Number(named[1]) - 1 : 0);
  }

  private readRelations(): void {
    const rels = this.part(this.relationsPath());
    const base = path.posix.dirname(this.documentPath);
    for (const rel of rels ? all(rels, "Relationship") : []) {
      const target = attr(rel, "Target") ?? "";
      if (attr(rel, "TargetMode") === "External") continue;
      const full = target.startsWith("/") ? target.slice(1) : path.posix.normalize(path.posix.join(base, target));
      this.relations.set(attr(rel, "Id") ?? "", full);
    }
  }

  private relationsPath(): string {
    return path.posix.join(path.posix.dirname(this.documentPath), "_rels", `${path.posix.basename(this.documentPath)}.rels`);
  }

  private siblingPart(type: string, fallback: string): string {
    const rels = this.part(this.relationsPath());
    const rel = rels && all(rels, "Relationship").find((r) => attr(r, "Type")?.endsWith(`/${type}`));
    return (rel && this.target(attr(rel, "Id"))) || path.posix.join(path.posix.dirname(this.documentPath), fallback);
  }

  private readStyles(): void {
    const part = this.part(this.siblingPart("styles", "styles.xml"));
    for (const node of part ? all(part, "w:style") : []) {
      if (attr(node, "w:type") !== "paragraph") continue;
      const value = (parent: XmlElement | null, name: string) => {
        const found = parent && child(parent, name);
        return found ? attr(found, "w:val") : null;
      };
      const props = child(node, "w:pPr");
      const numbering = props && child(props, "w:numPr");
      const outline = value(props, "w:outlineLvl");
      this.styles.set(attr(node, "w:styleId") ?? "", {
        id: attr(node, "w:styleId") ?? "",
        name: (value(node, "w:name") ?? "").toLowerCase(),
        basedOn: value(node, "w:basedOn"),
        outline: outline === null ? null : Number(outline),
        numId: value(numbering, "w:numId"),
        level: Number(value(numbering, "w:ilvl") ?? 0),
      });
    }
  }

  private readNumbering(): void {
    const part = this.part(this.siblingPart("numbering", "numbering.xml"));
    if (!part) return;
    const abstract = new Map<string, string[]>();
    for (const node of all(part, "w:abstractNum")) {
      const formats: string[] = [];
      for (const level of childrenOf(node, "w:lvl")) {
        const format = child(level, "w:numFmt");
        formats[Number(attr(level, "w:ilvl") ?? 0)] = (format && attr(format, "w:val")) || "decimal";
      }
      abstract.set(attr(node, "w:abstractNumId") ?? "", formats);
    }
    for (const node of all(part, "w:num")) {
      const ref = child(node, "w:abstractNumId");
      this.numberFormats.set(attr(node, "w:numId") ?? "", abstract.get((ref && attr(ref, "w:val")) ?? "") ?? []);
    }
  }

  /** The id of the file's own style for this kind; one is added when the file has none. */
  styleFor(kind: StyleKind): string {
    const wanted = { heading1: "heading 1", heading2: "heading 2", heading3: "heading 3", quote: "quote", list: "list paragraph" }[kind];
    const existing = [...this.styles.values()].find((s) => s.name === wanted);
    if (existing) return existing.id;
    const id = { heading1: "Heading1", heading2: "Heading2", heading3: "Heading3", quote: "Quote", list: "ListParagraph" }[kind];
    const level = kind.startsWith("heading") ? Number(kind.at(-1)) : 0;
    const look = level
      ? `<w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="${level - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${36 - level * 4}"/></w:rPr>`
      : kind === "quote"
        ? `<w:pPr><w:ind w:left="720" w:right="720"/></w:pPr><w:rPr><w:i/></w:rPr>`
        : `<w:pPr><w:ind w:left="720"/><w:contextualSpacing/></w:pPr>`;
    const partPath = this.siblingPart("styles", "styles.xml");
    const root = this.rootOf(partPath, "w:styles", "styles", `${WORD_TYPE}.styles+xml`);
    append(root.top, xml(`<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${wanted}"/><w:basedOn w:val="Normal"/>${look}</w:style>`));
    this.files[partPath] = strToU8(writeXml(root.tree));
    this.styles.set(id, { id, name: wanted, basedOn: "Normal", outline: level ? level - 1 : null, numId: null, level: 0 });
    return id;
  }

  /** The number of a list Cocoon adds, one bulleted and one numbered for the whole file. */
  numberingFor(ordered: boolean): string {
    const key = ordered ? "ordered" : "bullets";
    const known = this.made.get(key);
    if (known) return known;
    const partPath = this.siblingPart("numbering", "numbering.xml");
    const { tree, top } = this.rootOf(partPath, "w:numbering", "numbering", `${WORD_TYPE}.numbering+xml`);
    const highest = (name: string, id: string) => Math.max(0, ...childrenOf(top, name).map((n) => Number(attr(n, id)) || 0));
    const abstractId = highest("w:abstractNum", "w:abstractNumId") + 1;
    const numId = String(highest("w:num", "w:numId") + 1);
    const levels = Array.from({ length: 9 }, (_, i) => {
      const format = ordered ? ["decimal", "lowerLetter", "lowerRoman"][i % 3] : "bullet";
      const text = ordered ? `%${i + 1}.` : ["•", "◦", "▪"][i % 3];
      return `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (i + 1)}" w:hanging="360"/></w:pPr></w:lvl>`;
    }).join("");
    // The schema wants every abstractNum before the first num.
    const firstNum = top.children.findIndex((n) => isElement(n) && n.name === "w:num");
    insertAt(top, firstNum < 0 ? top.children.length : firstNum, xml(`<w:abstractNum w:abstractNumId="${abstractId}"><w:multiLevelType w:val="multilevel"/>${levels}</w:abstractNum>`));
    const lastNum = top.children.findLastIndex((n) => isElement(n) && (n.name === "w:num" || n.name === "w:abstractNum"));
    insertAt(top, lastNum + 1, xml(`<w:num w:numId="${numId}"><w:abstractNumId w:val="${abstractId}"/></w:num>`));
    this.files[partPath] = strToU8(writeXml(tree));
    this.numberFormats.set(numId, Array(9).fill(ordered ? "decimal" : "bullet"));
    this.made.set(key, numId);
    return numId;
  }

  private rootOf(partPath: string, rootName: string, relation: string, contentType: string): { tree: XmlElement; top: XmlElement } {
    const existing = this.part(partPath);
    if (existing) return { tree: existing, top: existing.children.find(isElement)! };
    const tree = parseXml(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><${rootName} xmlns:w="${W}"/>`);
    const relsPath = this.relationsPath();
    const rels = this.part(relsPath) ?? parseXml(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>`);
    append(rels.children.find(isElement)!, xml(`<Relationship Id="rIdCocoon${relation}" Type="${REL}/${relation}" Target="/${escapeXml(partPath)}"/>`));
    this.files[relsPath] = strToU8(writeXml(rels));
    const types = this.part("[Content_Types].xml")!;
    append(types.children.find(isElement)!, xml(`<Override PartName="/${escapeXml(partPath)}" ContentType="${contentType}"/>`));
    this.files["[Content_Types].xml"] = strToU8(writeXml(types));
    return { tree, top: tree.children.find(isElement)! };
  }
}
