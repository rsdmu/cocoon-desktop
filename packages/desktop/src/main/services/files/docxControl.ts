import type { Atom } from "./docxRead.js";
import { all, append, attr, child, clone, detach, innerText, insertAt, writeXml, xml, type XmlElement } from "./xml.js";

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

const TICKED = "☒☑✓✔";
const signOf = (box: XmlElement, state: string, usual: string): string => {
  const code = Number.parseInt((child(box, state) && attr(child(box, state)!, "w14:val")) ?? "", 16);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : usual;
};

/** A box to tick keeps its state apart from its sign: the two have to say the same. With other words in it, it is a box to tick no more. */
function tick(box: XmlElement, words: string): void {
  const on = words === signOf(box, "w14:checkedState", "☒") || (words.length === 1 && TICKED.includes(words));
  if (!on && words !== signOf(box, "w14:uncheckedState", "☐") && words !== "☐") return detach(box);
  const state = child(box, "w14:checked");
  if (state) detach(state);
  insertAt(box, 0, xml(`<w14:checked w14:val="${on ? 1 : 0}"/>`));
}

/** The words of a control changed: what its properties said of the old ones goes, or a program that reads them would be told wrong. */
export function release(control: XmlElement): void {
  const props = child(control, "w:sdtPr");
  if (!props) return;
  // A control filled from other data (`dataBinding`) would show those again in the place of the answer.
  for (const name of ["w:showingPlcHdr", "w:dataBinding", "w15:dataBinding"]) {
    const node = child(props, name);
    if (node) detach(node);
  }
  const date = child(props, "w:date");
  if (date) date.attrs = date.attrs.replace(/\sw:fullDate\s*=\s*(?:"[^"]*"|'[^']*')/, "");
  const box = child(props, "w14:checkbox");
  if (box) tick(box, all(control, "w:t").map(innerText).join("").trim());
}

/** The number of a control is its own: a copy goes without one, and Word gives it another. */
export function copyOf(element: XmlElement): XmlElement {
  const copy = clone(element);
  for (const props of all(copy, "w:sdtPr")) {
    const id = child(props, "w:id");
    if (id) detach(id);
  }
  return copy;
}

/** The words of this paragraph changed: the controls that stand around it hold an answer now. */
export const answered = (paragraph: XmlElement): void => around(paragraph).forEach(release);

/** The same link, field or control, empty; `holder` is where its words go. `again`: its words stand in two parts now. */
export function shellOf(element: XmlElement, again: boolean): { shell: XmlElement; holder: XmlElement } {
  if (element.name !== "w:sdt") {
    const shell = xml(`<${element.name}${element.attrs}/>`);
    return { shell, holder: shell };
  }
  const shell = xml(`<w:sdt${element.attrs}/>`);
  for (const name of ["w:sdtPr", "w:sdtEndPr"]) {
    const part = child(element, name);
    if (part) append(shell, clone(part));
  }
  const id = again && child(shell.children[0] as XmlElement, "w:id");
  if (id) detach(id);
  const holder = xml("<w:sdtContent/>");
  append(shell, holder);
  return { shell, holder };
}
