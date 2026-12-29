import { copyOf, lookOfAnswer } from "./docxControl.js";
import { carry, movable } from "./docxCarry.js";
import { atomsOf, cellText, inside, readTable, rowCells } from "./docxRead.js";
import { plainChars, setChars } from "./docxWrite.js";
import { all, append, child, childrenOf, clone, detach, escapeXml, insertAfter, insertAt, isElement, topOf, xml, type XmlElement } from "./xml.js";

/** Takes a row or a cell away, with the content control that held nothing else. */
function remove(piece: XmlElement, from: XmlElement): void {
  let last = piece;
  while (last.parent && last.parent !== from && inside(last.parent, [piece.name]).length === 1) last = last.parent;
  detach(last);
}

const wordsIn = (paragraph: XmlElement): string => atomsOf(paragraph).map((atom) => atom.char ?? "").join("");

/** Marks that go with their words. A paragraph that holds anything else (a picture, a note) stays without them. */
const SLIGHT = new Set(["w:proofErr", "w:lastRenderedPageBreak", "w:bookmarkStart", "w:bookmarkEnd", "w:permStart", "w:permEnd", "w:fldChar", "w:instrText"]);
const holdsMore = (paragraph: XmlElement): boolean => atomsOf(paragraph).some(({ node }) => node && isElement(node) && !SLIGHT.has(node.name));

/** Takes the words of a paragraph away, and the paragraph too, unless it holds more or Word wants one there: at the end of a cell. */
function dropLine(paragraph: XmlElement): void {
  const beside = paragraph.parent!.children.filter(isElement);
  const at = beside.indexOf(paragraph);
  const needed = !beside.some((node) => node !== paragraph && node.name === "w:p") || (at === beside.length - 1 && beside[at - 1].name !== "w:p");
  if (!holdsMore(paragraph) && !needed) detach(paragraph);
  else if (wordsIn(paragraph)) setChars(paragraph, [], new Set());
}

/** A line of a cell: its words, and the paragraph it is written in, or null for a new one. */
interface Line { paragraph: number | null; text: string }

/** Which paragraph each new line goes to. The empty ones around the words are not in the text of a cell. */
function linesFor(old: string[], text: string): Line[] {
  const were = old.flatMap((words, paragraph) => words.split("\n").map((line) => ({ line, paragraph })));
  const full = were.map(({ line }) => Boolean(line.trim()));
  const read = full.includes(true) ? were.slice(full.indexOf(true), full.lastIndexOf(true) + 1) : were.slice(0, 1);
  const wanted = text.split("\n");
  const from = matchRows(read.map(({ line }) => [line]), wanted.map((line) => [line])).map((i) => (i === null ? null : read[i].paragraph));
  const lines: Line[] = [];
  wanted.forEach((line, i) => {
    const last = lines.at(-1);
    // A line typed between two lines of one paragraph belongs to it.
    const paragraph = from[i] ?? (last && last.paragraph === from.slice(i).find((p) => p !== null) ? last.paragraph : null);
    if (last && paragraph !== null && last.paragraph === paragraph) last.text += `\n${line}`;
    else lines.push({ paragraph, text: line });
  });
  return lines;
}

/** An empty paragraph that looks like this one, and the look of its words. */
function lineLike(paragraph: XmlElement): { paragraph: XmlElement; look: string } {
  const line = xml("<w:p/>");
  const props = child(paragraph, "w:pPr");
  if (props) append(line, clone(props));
  const first = atomsOf(paragraph).find((atom) => atom.char !== undefined);
  return { paragraph: line, look: first ? lookOfAnswer(paragraph, first) : "" };
}

/** Changes the cells of a Word table in place, so that its borders, colours and widths stay. Says if something may have lost its place. */
function setCell(cell: XmlElement, text: string): boolean {
  if (cellText(cell) === text) return false;
  if (!all(cell, "w:p").length) append(cell, xml("<w:p/>"));
  const paragraphs = all(cell, "w:p");
  const old = paragraphs.map(wordsIn);
  const lines = linesFor(old, text);
  const lineOf = new Map(lines.map(({ paragraph }, i) => [paragraph, i] as const));
  const atoms = paragraphs.map((p, i) => (lines[lineOf.get(i) ?? -1]?.text === old[i] ? null : movable(p)));
  const { texts, unsure } = carry(
    paragraphs.map((_, i) => ({ to: lineOf.get(i) ?? -1, atoms: atoms[i] ?? [] })),
    lines.map((line) => (line.paragraph !== null && !atoms[line.paragraph] ? [] : [...line.text])),
  );
  let last: XmlElement | null = null;
  lines.forEach((line, i) => {
    let paragraph = line.paragraph === null ? null : paragraphs[line.paragraph];
    let look = "";
    if (!paragraph) {
      const next = lines.slice(i).find((one) => one.paragraph !== null)?.paragraph;
      const like: XmlElement = last ?? paragraphs[next ?? 0];
      ({ paragraph, look } = lineLike(like));
      if (last) insertAfter(last, paragraph);
      else insertAt(like.parent!, like.parent!.children.indexOf(like), paragraph);
    }
    if (line.paragraph === null || line.text !== old[line.paragraph]) setChars(paragraph, plainChars(line.text), new Set(), look, texts.get(i));
    last = paragraph;
  });
  paragraphs.forEach((p, i) => !lineOf.has(i) && old[i].trim() && dropLine(p));
  return unsure;
}

/** A copy of a row or a cell for new words: pictures, notes and links stay with the first one. */
function blankOf(piece: XmlElement): XmlElement {
  const copy = copyOf(piece);
  for (const cell of copy.name === "w:tc" ? [copy] : inside(copy, ["w:tc"])) inside(cell, ["w:tbl"]).forEach(detach);
  for (const paragraph of all(copy, "w:p")) {
    for (const link of all(paragraph, "w:hyperlink")) {
      all(link, "w:rStyle").forEach(detach);
      for (const node of [...link.children]) insertAt(link.parent!, link.parent!.children.indexOf(link), node);
      detach(link);
    }
    const marks = atomsOf(paragraph).filter(({ node }) => node);
    marks.forEach(({ node }) => detach(node!));
    if (marks.length && !wordsIn(paragraph)) dropLine(paragraph);
  }
  return copy;
}

/** A word typed into the hidden half of a merged cell must show: the cell is split again. */
function unmerge(row: XmlElement, wanted: string[]): void {
  rowCells(row).forEach((cell, col, cells) => {
    if (cell) {
      const props = child(cell, "w:tcPr");
      const merge = props && child(props, "w:vMerge");
      if (merge && !cellText(cell) && wanted[col]) detach(merge);
      return;
    }
    if (!wanted[col]) return;
    const owner = cells.slice(0, col).findLast((c) => c !== null)!;
    const props = child(owner, "w:tcPr")!;
    const span = child(props, "w:gridSpan");
    if (!span) return;
    detach(span);
    let last = owner;
    for (let i = cells.indexOf(owner) + 1; i < cells.length && cells[i] === null; i += 1) {
      const copy = blankOf(owner);
      setCell(copy, "");
      insertAfter(topOf(last, row), copy);
      last = copy;
    }
  });
}

function setRow(row: XmlElement, wanted: string[]): boolean {
  unmerge(row, wanted);
  const cells = inside(row, ["w:tc"]);
  const width = rowCells(row).length;
  for (let i = width; i < wanted.length; i += 1) {
    const copy = blankOf(cells.at(-1)!);
    const props = child(copy, "w:tcPr");
    const span = props && child(props, "w:gridSpan");
    if (span) detach(span);
    insertAfter(topOf(cells.at(-1)!, row), copy);
    cells.push(copy);
  }
  while (rowCells(row).length > wanted.length && inside(row, ["w:tc"]).length > 1) remove(inside(row, ["w:tc"]).at(-1)!, row);
  return rowCells(row).map((cell, col) => cell !== null && setCell(cell, wanted[col] ?? "")).includes(true);
}

/** Which old row each new row comes from: equal rows first, then the changed ones in order. */
function matchRows(old: string[][], wanted: string[][]): Array<number | null> {
  const same = (a: string[], b: string[]) => a.join("\u0001") === b.join("\u0001");
  const table = Array.from({ length: old.length + 1 }, () => new Uint32Array(wanted.length + 1));
  for (let i = old.length - 1; i >= 0; i -= 1) {
    for (let j = wanted.length - 1; j >= 0; j -= 1) {
      table[i][j] = same(old[i], wanted[j]) ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const from: Array<number | null> = Array(wanted.length).fill(null);
  let gapOld: number[] = [];
  let gapNew: number[] = [];
  const closeGap = () => {
    gapNew.forEach((j, k) => (from[j] = gapOld[k] ?? null));
    gapOld = [];
    gapNew = [];
  };
  let i = 0;
  let j = 0;
  while (i < old.length || j < wanted.length) {
    if (i < old.length && j < wanted.length && same(old[i], wanted[j])) {
      closeGap();
      from[j++] = i++;
    } else if (j >= wanted.length || (i < old.length && table[i + 1][j] >= table[i][j + 1])) gapOld.push(i++);
    else gapNew.push(j++);
  }
  closeGap();
  return from;
}

/** Makes a table say this. True when something in a cell may have lost its place. */
export function syncTable(table: XmlElement, headers: string[], rows: string[][]): boolean {
  const width = Math.max(1, headers.length, ...rows.map((r) => r.length));
  const wanted = [headers, ...rows].map((r) => [...r, ...Array<string>(width - r.length).fill("")]);
  const old = readTable(table);
  const elements = inside(table, ["w:tr"]);
  if (!elements.length) return false;
  const from = matchRows(old, wanted);
  let unsure = false;
  let last: XmlElement | null = null;
  /** A row goes with its control. A new one goes into a control only between two rows of it. */
  const follow = (before: XmlElement, row: XmlElement, rest: Array<number | null>): void => {
    const top = topOf(before, table);
    const next = rest.find((x) => x !== null);
    const within = !row.parent && next !== undefined && topOf(elements[next!], table) === top;
    insertAfter(within ? before : top, within ? row : topOf(row, table));
  };
  const used = new Set<XmlElement>();
  const templates = elements.map(clone);
  wanted.forEach((cells, j) => {
    const source = from[j];
    // A new row looks like the one above it, but never like the header.
    const near = from.slice(0, j).findLast((x) => x) ?? Math.min(1, elements.length - 1);
    const row = source !== null ? elements[source] : blankOf(templates[near]);
    if (last) follow(last, row, from.slice(j + 1));
    else if (source === null) insertAt(table, table.children.indexOf(topOf(elements[0], table)), row);
    if (setRow(row, cells)) unsure = true;
    used.add(row);
    last = row;
  });
  for (const row of elements) if (!used.has(row)) remove(row, table);

  const grid = child(table, "w:tblGrid");
  if (!grid) return unsure;
  const columns = childrenOf(grid, "w:gridCol");
  while (columns.length > width) detach(columns.pop()!);
  while (columns.length && columns.length < width) {
    const copy = clone(columns.at(-1)!);
    insertAfter(columns.at(-1)!, copy);
    columns.push(copy);
  }
  return unsure;
}

export function newTable(headers: string[], rows: string[][]): XmlElement {
  const width = Math.max(1, headers.length, ...rows.map((r) => r.length));
  const size = Math.floor(9360 / width);
  const border = ["top", "left", "bottom", "right", "insideH", "insideV"]
    .map((side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>`)
    .join("");
  const row = (cells: string[], head: boolean) =>
    `<w:tr>${head ? "<w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>" : ""}${Array.from({ length: width }, (_, c) => {
      const lines = (cells[c] ?? "").split("\n").map((t) => `<w:p><w:r>${head ? "<w:rPr><w:b/></w:rPr>" : ""}<w:t xml:space="preserve">${escapeXml(t)}</w:t></w:r></w:p>`);
      return `<w:tc><w:tcPr><w:tcW w:w="${size}" w:type="dxa"/></w:tcPr>${lines.join("")}</w:tc>`;
    }).join("")}</w:tr>`;
  return xml(
    `<w:tbl><w:tblPr><w:tblW w:w="${size * width}" w:type="dxa"/><w:tblBorders>${border}</w:tblBorders><w:tblCellMar><w:top w:w="60" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr>` +
      `<w:tblGrid>${`<w:gridCol w:w="${size}"/>`.repeat(width)}</w:tblGrid>${row(headers, true)}${rows.map((r) => row(r, false)).join("")}</w:tbl>`,
  );
}

