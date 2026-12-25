import { A_NS, R_NS, W_NS, WP_NS, XML_DECL, getParagraphText, parseXml, serializeXml, type DocxArchive } from "@usejunior/docx-core";
import type { PendingImageEmbed } from "./docxBlocks.js";

const PIC_NS = "http://schemas.openxmlformats.org/drawingml/2006/picture";
const RELS_NS = "http://schemas.openxmlformats.org/package/2006/relationships";
const CT_NS = "http://schemas.openxmlformats.org/package/2006/content-types";
const IMAGE_REL_TYPE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image";
const NUMBERING_REL_TYPE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering";
const NUMBERING_CT = "application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml";

export function serializeOoxmlPart(doc: Document): string {
  const raw = serializeXml(doc);
  return raw.startsWith("<?xml") ? raw : `${XML_DECL}\n${raw}`;
}

function escapeXmlAttr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function buildDrawingRunXml(rId: string, docPrId: number, name: string, altText: string, cx: number, cy: number): string {
  const n = escapeXmlAttr(name), d = escapeXmlAttr(altText);
  return `<w:r xmlns:w="${W_NS}" xmlns:r="${R_NS}" xmlns:wp="${WP_NS}" xmlns:a="${A_NS}" xmlns:pic="${PIC_NS}"><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="${docPrId}" name="${n}" descr="${d}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="${PIC_NS}"><pic:pic><pic:nvPicPr><pic:cNvPr id="${docPrId}" name="${n}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
}

function allocateNextRelId(relsDoc: Document): string {
  let maxId = 0;
  for (const rel of Array.from(relsDoc.getElementsByTagName("Relationship"))) {
    const m = /^rId(\d+)$/.exec(rel.getAttribute("Id") ?? "");
    if (m) maxId = Math.max(maxId, Number.parseInt(m[1], 10));
  }
  return `rId${maxId + 1}`;
}

function ensureContentType(ctDoc: Document, tag: "Default" | "Override", keyAttr: string, keyVal: string, contentType: string): void {
  const exists = Array.from(ctDoc.getElementsByTagName(tag)).some((el) => (el.getAttribute(keyAttr) ?? "").toLowerCase() === keyVal.toLowerCase());
  if (!exists) {
    const el = ctDoc.createElementNS(CT_NS, tag);
    el.setAttribute(keyAttr, keyVal);
    el.setAttribute("ContentType", contentType);
    ctDoc.documentElement.appendChild(el);
  }
}

export async function embedImagesIntoArchive(archive: DocxArchive, pendingImages: PendingImageEmbed[]): Promise<string[]> {
  if (pendingImages.length === 0) return [];
  const docDom = parseXml(await archive.getDocumentXml(), { partName: "word/document.xml" });
  for (const [attr, ns] of [["xmlns:r", R_NS], ["xmlns:wp", WP_NS], ["xmlns:a", A_NS], ["xmlns:pic", PIC_NS]]) {
    if (!docDom.documentElement.getAttribute(attr)) docDom.documentElement.setAttribute(attr, ns);
  }
  const ctXml = await archive.getFile("[Content_Types].xml");
  if (!ctXml) throw new Error("DOCX archive is missing [Content_Types].xml.");
  const ctDom = parseXml(ctXml, { partName: "[Content_Types].xml" });
  const relsDom = parseXml((await archive.getFile("word/_rels/document.xml.rels")) ?? `${XML_DECL}\n<Relationships xmlns="${RELS_NS}"/>`, { partName: "word/_rels/document.xml.rels" });

  const existing = new Set(archive.listFiles().map((f) => f.toLowerCase()));
  let mediaCounter = 1, docPrCounter = 100;
  const written: string[] = [];

  for (const img of pendingImages) {
    while (existing.has(`word/media/image${mediaCounter}.${img.ext}`)) mediaCounter += 1;
    const relTarget = `media/image${mediaCounter}.${img.ext}`;
    const mediaPath = `word/${relTarget}`;
    existing.add(mediaPath.toLowerCase());
    archive.setFile(mediaPath, img.bytes);
    written.push(mediaPath);

    ensureContentType(ctDom, "Default", "Extension", img.ext, img.mimeType);
    const rId = allocateNextRelId(relsDom);
    const relEl = relsDom.createElementNS(RELS_NS, "Relationship");
    relEl.setAttribute("Id", rId);
    relEl.setAttribute("Type", IMAGE_REL_TYPE);
    relEl.setAttribute("Target", relTarget);
    relsDom.documentElement.appendChild(relEl);

    const runEl = docDom.importNode(parseXml(buildDrawingRunXml(rId, docPrCounter++, `Picture ${mediaCounter}`, img.altText, img.cxEmu, img.cyEmu)).documentElement, true);
    const targetP = Array.from(docDom.getElementsByTagNameNS(W_NS, "p")).find((p) => getParagraphText(p).trim() === img.placeholderToken);
    if (targetP) {
      for (const child of Array.from(targetP.childNodes)) {
        if (!(child.nodeType === 1 && (child as Element).localName === "pPr")) targetP.removeChild(child);
      }
      targetP.appendChild(runEl);
    } else {
      const body = docDom.getElementsByTagNameNS(W_NS, "body").item(0)!;
      const newP = docDom.createElementNS(W_NS, "w:p");
      newP.appendChild(runEl);
      body.insertBefore(newP, Array.from(body.childNodes).find((n) => n.nodeType === 1 && (n as Element).localName === "sectPr") ?? null);
    }
    mediaCounter += 1;
  }

  archive.setDocumentXml(serializeOoxmlPart(docDom));
  archive.setFile("word/_rels/document.xml.rels", serializeOoxmlPart(relsDom));
  archive.setFile("[Content_Types].xml", serializeOoxmlPart(ctDom));
  return written;
}

export async function mergeFragmentNumbering(archive: DocxArchive, fragmentArchive: DocxArchive, fragmentDom: Document): Promise<void> {
  const fragNumXml = await fragmentArchive.getFile("word/numbering.xml");
  if (!fragNumXml) return;
  const existingXml = await archive.getFile("word/numbering.xml");
  if (!existingXml) {
    archive.setFile("word/numbering.xml", fragNumXml);
    const relsDom = parseXml((await archive.getFile("word/_rels/document.xml.rels")) ?? `${XML_DECL}\n<Relationships xmlns="${RELS_NS}"/>`, { partName: "word/_rels/document.xml.rels" });
    const relEl = relsDom.createElementNS(RELS_NS, "Relationship");
    relEl.setAttribute("Id", allocateNextRelId(relsDom));
    relEl.setAttribute("Type", NUMBERING_REL_TYPE);
    relEl.setAttribute("Target", "numbering.xml");
    relsDom.documentElement.appendChild(relEl);
    archive.setFile("word/_rels/document.xml.rels", serializeOoxmlPart(relsDom));
    const ctStr = await archive.getFile("[Content_Types].xml");
    if (ctStr) {
      const ctDom = parseXml(ctStr, { partName: "[Content_Types].xml" });
      ensureContentType(ctDom, "Override", "PartName", "/word/numbering.xml", NUMBERING_CT);
      archive.setFile("[Content_Types].xml", serializeOoxmlPart(ctDom));
    }
    return;
  }

  const targetNumDom = parseXml(existingXml, { partName: "word/numbering.xml" });
  const fragNumDom = parseXml(fragNumXml, { partName: "word/numbering.xml" });
  const getWAttr = (el: Element, attr: string) => el.getAttributeNS(W_NS, attr) || el.getAttribute(`w:${attr}`) || "";
  const maxAttr = (dom: Document, tag: string, attr: string) =>
    Array.from(dom.getElementsByTagNameNS(W_NS, tag)).reduce((acc, el) => Math.max(acc, Number.parseInt(getWAttr(el, attr) || "0", 10) || 0), 0);

  let nextAbs = maxAttr(targetNumDom, "abstractNum", "abstractNumId") + 1;
  let nextNum = maxAttr(targetNumDom, "num", "numId") + 1;
  const absMap = new Map<string, string>(), numMap = new Map<string, string>();

  for (const absEl of Array.from(fragNumDom.getElementsByTagNameNS(W_NS, "abstractNum"))) {
    const newId = String(nextAbs++);
    absMap.set(getWAttr(absEl, "abstractNumId") || "0", newId);
    const imported = targetNumDom.importNode(absEl, true) as Element;
    imported.setAttribute("w:abstractNumId", newId);
    targetNumDom.documentElement.insertBefore(imported, targetNumDom.getElementsByTagNameNS(W_NS, "num").item(0) ?? null);
  }
  for (const numEl of Array.from(fragNumDom.getElementsByTagNameNS(W_NS, "num"))) {
    const newId = String(nextNum++);
    numMap.set(getWAttr(numEl, "numId") || "1", newId);
    const imported = targetNumDom.importNode(numEl, true) as Element;
    imported.setAttribute("w:numId", newId);
    for (const ref of Array.from(imported.getElementsByTagNameNS(W_NS, "abstractNumId"))) {
      const mapped = absMap.get(getWAttr(ref, "val") || "0");
      if (mapped) ref.setAttribute("w:val", mapped);
    }
    targetNumDom.documentElement.appendChild(imported);
  }
  for (const numIdEl of Array.from(fragmentDom.getElementsByTagNameNS(W_NS, "numId"))) {
    const mapped = numMap.get(getWAttr(numIdEl, "val"));
    if (mapped) numIdEl.setAttribute("w:val", mapped);
  }
  archive.setFile("word/numbering.xml", serializeOoxmlPart(targetNumDom));
}
