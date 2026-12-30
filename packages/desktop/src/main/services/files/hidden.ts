import path from "node:path";
import type { DocContent } from "@cocoon/shared";
import { strFromU8, unzipSync } from "fflate";
import type { Original } from "./stash.js";
import { all, attr, parseXml, type XmlElement } from "./xml.js";

/** What a deck or a workbook hides from those who get it: slides and sheets. A PDF made from it leaves them out, as Office does. */

type Seen = Extract<DocContent, { kind: "slides" | "sheet" }>;
const MAIN = { slides: "ppt/presentation.xml", sheet: "xl/workbook.xml" };

/** Their places in the original, counted as Cocoon counts them. */
function hiddenIn(bytes: Buffer, kind: Seen["kind"]): Set<number> {
  const files = unzipSync(bytes, { filter: ({ name }) => /^(?:ppt\/(?:presentation\.xml|slides\/[^/]+\.xml)|xl\/workbook\.xml|(?:ppt|xl)\/_rels\/[^/]+\.rels)$/.test(name) });
  const part = (name: string): XmlElement | null => (files[name] ? parseXml(strFromU8(files[name])) : null);
  const main = part(MAIN[kind]);
  const rels = part(`${path.posix.dirname(MAIN[kind])}/_rels/${path.posix.basename(MAIN[kind])}.rels`);
  if (!main || !rels) return new Set();
  const linked = new Map(all(rels, "Relationship").map((rel) => [attr(rel, "Id"), rel]));
  if (kind === "sheet") {
    // A sheet that is one chart has no place of its own here.
    const sheets = all(main, "sheet").filter((sheet) => attr(linked.get(attr(sheet, "r:id"))!, "Type")?.endsWith("/worksheet"));
    return new Set(sheets.flatMap((sheet, i) => (/hidden/i.test(attr(sheet, "state") ?? "") ? [i] : [])));
  }
  const pathOf = (rel: XmlElement | undefined): string => {
    const target = (rel && attr(rel, "Target")) ?? "";
    return target.startsWith("/") ? target.slice(1) : path.posix.join("ppt", target);
  };
  const slides = all(main, "p:sldId").map((entry) => files[pathOf(linked.get(attr(entry, "r:id")))]);
  return new Set(slides.flatMap((slide, i) => (slide && /<p:sld\b[^>]*\sshow\s*=\s*["'](?:0|false)["']/.test(strFromU8(slide)) ? [i] : [])));
}

/** The same work without what its file hides. One where everything is hidden is given whole: nobody wants an empty page. */
export function withoutHidden(content: Seen, original: Original | null): { content: Seen; left: boolean } {
  let hidden = new Set<number>();
  try {
    if (original) hidden = hiddenIn(original.bytes, content.kind);
  } catch {
    // A part that cannot be read says nothing of what is hidden.
  }
  const isShown = ({ id }: { id: string }): boolean => {
    // `s<key>_3`, and `s<key>_3_c_…` for a copy of it.
    const place = original && id.startsWith(`s${original.key}_`) ? /^(\d+)(?:_c_[a-z0-9]+)?$/.exec(id.slice(original.key.length + 2)) : null;
    return !place || !hidden.has(Number(place[1]));
  };
  const seen = content.kind === "slides" ? { ...content, slides: content.slides.filter(isShown) } : { ...content, sheets: content.sheets.filter(isShown) };
  const [now, was] = [seen, content].map((one) => (one.kind === "slides" ? one.slides : one.sheets).length);
  return now && now < was! ? { content: seen, left: true } : { content, left: false };
}
