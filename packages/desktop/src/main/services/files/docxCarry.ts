import { atomsOf, type Atom, type Wrap } from "./docxRead.js";
import { isAsking } from "./docxControl.js";
import { continued, passagesOf, type Passage } from "./docxMatch.js";
import { marksUntil, type Carried } from "./docxWrite.js";
import { attr, isElement, type XmlElement, type XmlNode } from "./xml.js";

/**
 * Words that go from one paragraph to another (« Enter », « Backspace », a sentence that moved) take
 * with them what stands among them: links, notes, bookmarks, comments, pictures.
 */
export interface OldParagraph {
  /** Empty when nothing can leave it: nobody touched it. */
  atoms: Atom[];
  /** The new text that keeps this paragraph, or -1. */
  to: number;
}

/** A part of an old paragraph that goes to one new text, or nowhere (-1). `at`: its place there, unless it `stays` in order in its own. */
interface Piece { to: number; at: number; stays: boolean; atoms: Atom[]; passage?: Passage }

/** What can leave a paragraph, but not the pictures taken away. Nothing leaves one whose words only ask (« Click here to enter text. »). */
export function movable(paragraph: XmlElement, gone: ReadonlySet<XmlNode> = new Set()): Atom[] | null {
  const atoms = atomsOf(paragraph);
  return atoms.some((atom) => isAsking(paragraph, atom)) ? null : atoms.filter((atom) => !atom.node || !gone.has(atom.node));
}

const nameOf = ({ node }: Atom): string => (node && isElement(node) ? node.name : "");
const fieldMark = (atom: Atom): string | null => (nameOf(atom) === "w:fldChar" ? attr(atom.node as XmlElement, "w:fldCharType") : null);

/** What begins before a word goes with it; all the rest stands after the word it belongs to. */
const OPENS = new Set(["w:bookmarkStart", "w:commentRangeStart", "w:permStart", "w:instrText"]);
const closes = (atom: Atom): boolean => !OPENS.has(nameOf(atom)) && !["begin", "separate"].includes(fieldMark(atom) ?? "");

const charsOf = (atoms: Atom[]): string[] => atoms.flatMap((atom) => atom.char ?? []);

/** The place among the atoms where the character number `char` begins, with what opens before it. The first and the last keep all that is around. */
function placeOf(atoms: Atom[], char: number): number {
  if (char === 0) return 0;
  let passed = 0;
  const last = atoms.findIndex((atom) => atom.char !== undefined && ++passed === char);
  const next = atoms.findIndex((atom, i) => i > last && atom.char !== undefined);
  return last < 0 || next < 0 ? atoms.length : marksUntil(atoms, last + 1, closes);
}

/** Cuts an old paragraph where its words part. Those that are found nowhere go where new ones took their place. */
function cut({ atoms, to: own }: OldParagraph, passages: Passage[], news: string[][], covered: Uint8Array[]): Piece[] {
  const chars = charsOf(atoms);
  const letters = (from: number, to: number) => chars.slice(from, to).filter((c) => c.trim()).length;
  const found = passages.map((p) => ({ ...p, stays: p.to === own && !p.crossed })).sort((x, y) => x.start - y.start);
  const mostly = 2 * found.reduce((sum, p) => sum + letters(p.start, p.end), 0) >= letters(0, chars.length);
  /** Is the first word from here on, or before, one that the old texts do not have? */
  const isNew = (text: number, at: number, step: 1 | -1): boolean => {
    let i = at;
    while (news[text][i] !== undefined && !news[text][i].trim()) i += step;
    return news[text][i] !== undefined && !covered[text][i];
  };
  type Place = Pick<Piece, "to" | "at" | "stays">;
  const home: Place = { to: own, at: 0, stays: true };
  type Found = Passage & Place;
  const side = (before: Found | undefined, after: Found | undefined): Place => {
    if (before && after && before.to === after.to && !before.crossed && !after.crossed) return before;
    if (own < 0 && !mostly) return home;
    if (own < 0 && !(before && after)) return (before ?? after)!;
    const homeIsNew = own >= 0 && news[own].some((c, i) => c.trim() && !covered[own][i]);
    const newBefore = before ? isNew(before.to, before.at + before.end - before.start, 1) : homeIsNew;
    const newAfter = after ? isNew(after.to, after.at - 1, -1) : homeIsNew;
    return newAfter && !newBefore ? after ?? home : before ?? home;
  };
  const pieces: Piece[] = [];
  const put = (where: Place, start: number, end: number, passage?: Passage): void => {
    if (end > start) pieces.push({ to: where.to, at: where.at, stays: where.stays, passage, atoms: atoms.slice(placeOf(atoms, start), placeOf(atoms, end)) });
  };
  let at = 0;
  found.forEach((passage, i) => {
    put(side(found[i - 1], passage), at, passage.start);
    put(passage, passage.start, passage.end, passage);
    at = passage.end;
  });
  put(side(found.at(-1), undefined), at, chars.length);
  return pieces;
}

/** What goes by two or more: the marks of a field, the two ends of a bookmark or of a comment. */
function groupsOf(pieces: Array<{ atoms: Atom[] }>): Array<{ field: boolean; members: Array<{ atom: Atom; piece: number }> }> {
  const groups = new Map<string, { field: boolean; members: Array<{ atom: Atom; piece: number }> }>();
  const open: string[] = [];
  let fields = 0;
  const join = (key: string, field: boolean, atom: Atom, piece: number): void => {
    if (!groups.has(key)) groups.set(key, { field, members: [] });
    groups.get(key)!.members.push({ atom, piece });
  };
  pieces.forEach(({ atoms }, piece) => atoms.forEach((atom) => {
    const kind = /^w:(bookmark|comment|perm)/.exec(nameOf(atom))?.[1];
    if (kind) return join(`${kind} ${attr(atom.node as XmlElement, "w:id")}`, false, atom, piece);
    const mark = fieldMark(atom);
    if (mark === "begin") open.push(`field ${(fields += 1)}`);
    if ((mark || nameOf(atom) === "w:instrText") && open.length) join(open.at(-1)!, true, atom, piece);
    if (mark === "end") open.pop();
  }));
  return [...groups.values()];
}

/** A field stays whole where it begins, or Word could not read it; no bookmark or comment keeps only one of its ends. */
function keepTogether(pieces: Piece[]): void {
  for (const { field, members } of groupsOf(pieces)) {
    const first = members.find(({ piece }) => pieces[piece].to >= 0);
    if (!first) continue;
    const home = pieces[first.piece];
    const inOrder = (piece: Piece): boolean => piece.to === home.to && piece.stays === home.stays && (piece.stays || piece.at >= home.at);
    const fits = (piece: Piece): boolean => (field ? inOrder(piece) : piece.to >= 0);
    const move = ({ atom, piece }: (typeof members)[number], late: boolean): void => {
      if (fits(pieces[piece])) return;
      const before = pieces.slice(0, piece).findLast(fits);
      if (Boolean(before) !== late) return;
      const target = before ?? pieces.find(fits)!;
      pieces[piece].atoms = pieces[piece].atoms.filter((one) => one !== atom);
      if (late) target.atoms.push(atom);
      else target.atoms.unshift(atom);
    };
    members.forEach((member) => move(member, true));
    [...members].reverse().forEach((member) => move(member, false));
  }
}

/** A link can stand in two paragraphs. A control or a field cannot: it stays around one part, the other has only its words. */
function unwrapCut(pieces: Piece[]): Set<Wrap> {
  const home = new Map<Wrap, number>();
  const cutOnes = new Set<Wrap>();
  const inOrder = [...pieces.filter((p) => p.stays), ...pieces.filter((p) => !p.stays)].filter((p) => p.to >= 0);
  const single = (atom: Atom, tell: (wrap: Wrap) => void): void => {
    for (let one = atom.wrap; one; one = one.outer) if (one.element.name !== "w:hyperlink") tell(one);
  };
  for (const { to, atoms } of inOrder) for (const atom of atoms) single(atom, (wrap) => home.has(wrap) || home.set(wrap, to));
  for (const { to, atoms } of pieces) for (const atom of atoms) single(atom, (wrap) => home.get(wrap) !== to && cutOnes.add(wrap));
  const without = new Map<Wrap, Wrap | null>();
  const rest = (wrap: Wrap | null, to: number): Wrap | null => {
    if (!wrap) return null;
    if (cutOnes.has(wrap) && home.get(wrap) !== to) return rest(wrap.outer, to);
    const outer = rest(wrap.outer, to);
    if (outer === wrap.outer) return wrap;
    if (!without.has(wrap)) without.set(wrap, { element: wrap.element, outer });
    return without.get(wrap)!;
  };
  if (cutOnes.size) for (const { to, atoms } of inOrder) for (const atom of atoms) atom.wrap = rest(atom.wrap, to);
  return cutOnes;
}

/** Puts together what one new text is made of: what its own paragraph keeps, and the pieces of others among it. */
function assemble(own: Atom[], pieces: Piece[], now: string[], cutOnes: ReadonlySet<Wrap>): Carried {
  const covered = new Uint8Array(now.length);
  for (const { passage } of pieces) if (passage) covered.fill(1, passage.at, passage.at + passage.end - passage.start);
  const free = [...now.keys()].filter((i) => !covered[i]);
  const ownFrom = continued(charsOf(own), free.map((i) => now[i]));
  const from = new Int32Array(now.length).fill(-1);
  const atoms: Atom[] = [];
  let [taken, chars, ownChars] = [0, 0, 0]; // atoms of its own already there, characters there, those of its own
  const placeOfOwn: number[] = [];
  const takeOwn = (end: number): void => {
    for (; taken < end; taken += 1) {
      atoms.push(own[taken]);
      if (own[taken].char !== undefined) placeOfOwn[ownChars++] = chars++;
    }
  };
  for (const { at, passage, atoms: some } of [...pieces].sort((x, y) => x.at - y.at)) {
    const next = free.findIndex((i, k) => i > at && ownFrom[k] >= 0);
    takeOwn(next < 0 ? own.length : placeOf(own, ownFrom[next]));
    if (passage) for (let k = 0; k < passage.end - passage.start; k += 1) from[passage.at + k] = chars + k;
    atoms.push(...some);
    chars += charsOf(some).length;
  }
  takeOwn(own.length);
  free.forEach((i, k) => ownFrom[k] >= 0 && (from[i] = placeOfOwn[ownFrom[k]]));
  fillGaps(from, charsOf(atoms), now);
  return { atoms, from, cut: cutOnes };
}

/** Between the words that are known, the others are compared as in one paragraph. */
function fillGaps(from: Int32Array, old: string[], now: string[]): void {
  let passed = 0;
  for (let i = 0; i < now.length; i += 1) {
    if (from[i] >= 0) {
      passed = from[i] + 1;
      continue;
    }
    let end = i;
    while (end < now.length && from[end] < 0) end += 1;
    continued(old.slice(passed, end < now.length ? from[end] : old.length), now.slice(i, end)).forEach((k, n) => k >= 0 && (from[i + n] = passed + k));
    i = end - 1;
  }
}

/** The words of a comment or a bookmark can come back the other way round: its two ends are put around them again. */
function orderEnds(olds: OldParagraph[], texts: Carried[]): void {
  const old = olds.flatMap(({ atoms }) => atoms);
  const places = new Map(texts.flatMap(({ atoms }) => atoms).map((atom, i) => [atom, i] as const));
  const move = (mark: Atom, beside: Atom, after: 0 | 1): void => {
    for (const { atoms } of texts) if (atoms.includes(mark)) atoms.splice(atoms.indexOf(mark), 1);
    const { atoms } = texts.find((text) => text.atoms.includes(beside))!;
    atoms.splice(atoms.indexOf(beside) + after, 0, mark);
    mark.wrap = beside.wrap;
  };
  for (const { field, members } of groupsOf([{ atoms: old }])) {
    const [start, ...ends] = members.map(({ atom }) => atom);
    if (field || !ends.length || !nameOf(start).endsWith("Start") || !(places.get(ends[0])! < places.get(start)!)) continue;
    const words = new Set(old.slice(old.indexOf(start), old.indexOf(ends[0])));
    const left = texts.flatMap(({ atoms, from }) => {
      const stay = new Set(from);
      return atoms.filter(({ char }) => char !== undefined).filter((atom, i) => stay.has(i) && words.has(atom));
    });
    if (left.length) move(start, left[0], 0);
    ends.reduce((before, end) => (move(end, before, 1), end), left.at(-1) ?? start);
  }
}

/** In a paragraph written again, one word taken away here may be there by chance: it does not take a part of a link with it. */
function mayBeChance({ atoms }: OldParagraph, { start, end }: Passage): boolean {
  const old = atoms.filter(({ char }) => char !== undefined);
  const words = old.slice(start, end);
  const around = [old[start - 1]?.wrap, old[end]?.wrap];
  return !/\S\s+\S/.test(charsOf(words).join("")) && words.some(({ wrap }) => wrap && around.includes(wrap));
}

const SILENT = new Set(["w:proofErr", "w:lastRenderedPageBreak"]);

/**
 * For each new text that takes words from another paragraph, or that gives some away, what it is made
 * of. The others are not in the answer. `unsure`: something may have lost its place, and that has to be said.
 */
export function carry(olds: OldParagraph[], news: string[][]): { texts: Map<number, Carried>; unsure: boolean } {
  const { sure, unsure } = passagesOf(olds.map(({ atoms, to }) => ({ chars: charsOf(atoms), to })), news);
  const holds = ({ from, start, end }: Passage): boolean => {
    const { atoms } = olds[from];
    return atoms.slice(placeOf(atoms, start), placeOf(atoms, end)).some((atom) => atom.wrap || (atom.node && !SILENT.has(nameOf(atom))));
  };
  const lost = unsure.some(holds);
  const covered = news.map((chars) => new Uint8Array(chars.length));
  for (const { to, at, start, end } of sure) covered[to].fill(1, at, at + end - start);
  const again = news.map((chars, to) => chars.some((char, i) => !covered[to][i] && /[\p{L}\p{N}]/u.test(char)));
  for (const passage of sure) if (passage.crossed && again[passage.to] && mayBeChance(olds[passage.from], passage)) passage.crossed = false;
  const moving = new Set(sure.filter(({ from, to, crossed }) => crossed || olds[from].to !== to).map(({ from }) => from));
  const cutOnes = new Set<Wrap>();
  const pieces = [...moving].sort((x, y) => x - y).flatMap((from) => {
    const some = cut(olds[from], sure.filter((p) => p.from === from), news, covered);
    keepTogether(some);
    unwrapCut(some).forEach((wrap) => cutOnes.add(wrap));
    return some;
  });
  const texts = new Map<number, Carried>();
  news.forEach((now, to) => {
    const owner = olds.findIndex((old) => old.to === to);
    const others = pieces.filter((piece) => piece.to === to && !piece.stays);
    if (!others.length && !moving.has(owner)) return;
    const own = moving.has(owner) ? pieces.filter((piece) => piece.to === to && piece.stays).flatMap(({ atoms }) => atoms) : olds[owner]?.atoms ?? [];
    texts.set(to, assemble(own, others, now, cutOnes));
  });
  if (texts.size) orderEnds(olds, [...texts.values()]);
  return { texts, unsure: lost };
}
