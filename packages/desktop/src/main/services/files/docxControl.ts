import type { Atom } from "./docxRead.js";
import { append, child, clone, detach, writeXml, xml, type XmlElement } from "./xml.js";

/**
 * Content controls: the boxes of a Word form. An empty one shows words that ask (« Click or tap here to enter text. »),
 * in grey, with a mark that says so. Once it is answered, the mark and the grey have to go: Word would still take the
 * answer for the question.
 */
const asks = (control: XmlElement): boolean => {
  const props = control.name === "w:sdt" ? child(control, "w:sdtPr") : null;
  return props !== null && child(props, "w:showingPlcHdr") !== null;
};

function around(paragraph: XmlElement): XmlElement[] {
  const found: XmlElement[] = [];
  for (let at = paragraph.parent; at; at = at.parent) if (at.name === "w:sdt") found.push(at);
  return found;
}

const asking = (paragraph: XmlElement, { wrap }: Pick<Atom, "wrap">): XmlElement | undefined => {
  for (let one = wrap; one; one = one.outer) if (asks(one.element)) return one.element;
  return around(paragraph).find(asks);
};

/** Is it one of the words that ask, and not an answer? */
export const isAsking = (paragraph: XmlElement, atom: Pick<Atom, "wrap">): boolean => asking(paragraph, atom) !== undefined;

/** The look for new words that take the place of these: the one that the control keeps for its answer, never the grey. */
export function lookOfAnswer(paragraph: XmlElement, atom: Pick<Atom, "wrap" | "look">): string {
  const control = asking(paragraph, atom);
  if (!control) return atom.look;
  const own = child(child(control, "w:sdtPr")!, "w:rPr");
  if (own) return own.children.length ? writeXml(own) : "";
  const look = atom.look.replace(/<w:rStyle\b[^>]*\/>/, "");
  return /^<w:rPr[^>]*>\s*<\/w:rPr>$/.test(look) ? "" : look;
}

/** A control filled from other data (`dataBinding`) would show those again in the place of the answer. */
function release(control: XmlElement): void {
  const props = child(control, "w:sdtPr");
  for (const name of ["w:showingPlcHdr", "w:dataBinding", "w15:dataBinding"]) {
    const node = props && child(props, name);
    if (node) detach(node);
  }
}

/** The words of this paragraph changed: the controls that stand around it hold an answer now. */
export const answered = (paragraph: XmlElement): void => around(paragraph).forEach(release);

/** The same link, field or control, empty; `holder` is where its words go. */
export function shellOf(element: XmlElement, changed: boolean): { shell: XmlElement; holder: XmlElement } {
  if (element.name !== "w:sdt") {
    const shell = xml(`<${element.name}${element.attrs}/>`);
    return { shell, holder: shell };
  }
  const shell = xml(`<w:sdt${element.attrs}/>`);
  for (const name of ["w:sdtPr", "w:sdtEndPr"]) {
    const part = child(element, name);
    if (part) append(shell, clone(part));
  }
  if (changed) release(shell);
  const holder = xml("<w:sdtContent/>");
  append(shell, holder);
  return { shell, holder };
}
