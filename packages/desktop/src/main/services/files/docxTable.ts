import { cellText, readTable, rowCells } from "./docxRead.js";
import { plainChars, setChars } from "./docxWrite.js";
import { child, childrenOf, clone, detach, escapeXml, insertAfter, insertAt, xml, type XmlElement } from "./xml.js";

/** Changes the cells of a Word table in place, so that its borders, colours and widths stay. */
function setCell(cell: XmlElement, text: string): void {
  if (cellText(cell) === text) return;
  const lines = text.split("\n");
  const paragraphs = childrenOf(cell, "w:p");
  if (paragraphs.length === 0) {
    cell.children.push(xml("<w:p/>"));
    cell.children.at(-1)!.parent = cell;
    paragraphs.push(...childrenOf(cell, "w:p"));
  }
  while (paragraphs.length < lines.length) {
    const copy = clone(paragraphs.at(-1)!);
    insertAfter(paragraphs.at(-1)!, copy);
    paragraphs.push(copy);
  }
  while (paragraphs.length > lines.length) detach(paragraphs.pop()!);
  paragraphs.forEach((p, i) => setChars(p, plainChars(lines[i]), new Set()));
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
      const copy = clone(owner);
      setCell(copy, "");
      insertAfter(last, copy);
      last = copy;
    }
  });
}

function setRow(row: XmlElement, wanted: string[]): void {
  unmerge(row, wanted);
  const cells = childrenOf(row, "w:tc");
  const width = rowCells(row).length;
  for (let i = width; i < wanted.length; i += 1) {
    const copy = clone(cells.at(-1)!);
    const props = child(copy, "w:tcPr");
    const span = props && child(props, "w:gridSpan");
    if (span) detach(span);
    insertAfter(cells.at(-1)!, copy);
    cells.push(copy);
  }
  while (rowCells(row).length > wanted.length && childrenOf(row, "w:tc").length > 1) detach(childrenOf(row, "w:tc").at(-1)!);
  rowCells(row).forEach((cell, col) => cell && setCell(cell, wanted[col] ?? ""));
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

export function syncTable(table: XmlElement, headers: string[], rows: string[][]): void {
  const width = Math.max(1, headers.length, ...rows.map((r) => r.length));
  const wanted = [headers, ...rows].map((r) => [...r, ...Array<string>(width - r.length).fill("")]);
  const old = readTable(table);
  const elements = childrenOf(table, "w:tr");
  if (!elements.length) return;
  const from = matchRows(old, wanted);
  let last: XmlElement | null = null;
  const used = new Set<XmlElement>();
  const templates = elements.map(clone);
  wanted.forEach((cells, j) => {
    const source = from[j];
    // A new row looks like the one above it, but never like the header.
    const near = from.slice(0, j).findLast((x) => x) ?? Math.min(1, elements.length - 1);
    const row = source !== null ? elements[source] : clone(templates[near]);
    if (last) insertAfter(last, row);
    else if (source === null) insertAt(table, table.children.indexOf(elements[0]), row);
    setRow(row, cells);
    used.add(row);
    last = row;
  });
  for (const row of elements) if (!used.has(row)) detach(row);

  const grid = child(table, "w:tblGrid");
  if (!grid) return;
  const columns = childrenOf(grid, "w:gridCol");
  while (columns.length > width) detach(columns.pop()!);
  while (columns.length && columns.length < width) {
    const copy = clone(columns.at(-1)!);
    insertAfter(columns.at(-1)!, copy);
    columns.push(copy);
  }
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

