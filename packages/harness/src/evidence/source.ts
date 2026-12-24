import type { Lang, Passage, Place, SourceDoc, SourceInput, Table, TableCell } from "../types.js";
import { cell } from "./cells.js";
import { detect, fold } from "./text.js";

/** Documents become passages that stand alone, each with an id and a place that a person can find. */

const PIECE = 700;
interface Line { text: string; place: (n: number) => Place; n: number }

function cutLong(text: string): string[] {
  if (text.length <= PIECE * 1.5) return [text];
  const out: string[] = [];
  let held = "";
  for (const sentence of text.split(/(?<=[.!?…])\s+/)) {
    for (let at = 0; at < sentence.length; at += PIECE) {
      const part = sentence.slice(at, at + PIECE);
      if (held && held.length + part.length > PIECE) { out.push(held); held = ""; }
      held += (held ? " " : "") + part;
    }
  }
  if (held) out.push(held);
  return out;
}

/* ───────── Tables ───────── */

const TOTAL = /^(?:grand |sub-?|sous-)?tota(?:l|ux)\b/;

/** The rows of a line of text, when it is one of a table. */
function split(line: string): string[] | null {
  const by = line.includes("|") ? "|" : line.includes("\t") ? "\t" : null;
  if (!by) return null;
  const cells = line.replace(/^\s*\||\|\s*$/g, "").split(by).map((c) => c.trim());
  return cells.length > 1 ? cells : null;
}

/** The first row with two names or more is the header; what stands above it is the title. */
function tableOf(rows: string[][], id: string, doc: string, lang: Lang, place: (row: number, column: number) => Place, name?: string): Table | null {
  const filled = (row: string[]): string[] => row.filter((c) => c.trim());
  const head = rows.findIndex((row) => filled(row).length > 1);
  if (head < 0 || filled(rows[head]!).some((c) => cell(c, lang)) || rows.length < head + 2) return null;
  const above = rows.slice(0, head).flatMap(filled).join(" ");
  const headers = rows[head]!.map((c) => c.trim());
  const body: TableCell[][] = [];
  const totals: number[] = [];
  rows.forEach((row, r) => {
    if (r <= head || !filled(row).length || filled(row).every((c) => /^:?-{2,}:?$/.test(c.trim()))) return;
    if (TOTAL.test(fold(filled(row)[0]!.replace(/\*/g, "").trim()))) totals.push(body.length);
    body.push(headers.map((_, c) => {
      const raw = (row[c] ?? "").trim();
      const value = cell(raw, lang);
      return { raw, ...(value ? { value } : {}), place: place(r, c) };
    }));
  });
  const title = [name, above].filter(Boolean).join(" · ");
  return body.length ? { id, doc, ...(title ? { title } : {}), headers, rows: body, totals } : null;
}

const rowText = (table: Table, row: TableCell[]): string =>
  row.flatMap((c, i) => (c.raw ? [`${table.headers[i] || `(${i + 1})`}: ${c.raw}`] : [])).join("; ");

/* ───────── Text ───────── */

const ITEM = /^\s*(?:[-*•–]|\d+[.)])\s/;
const isHeading = (text: string, next: string | undefined): boolean =>
  /^#{1,6}\s/.test(text) || (text.length < 70 && !!next && next.length > text.length && /^\p{Lu}/u.test(text) && !/[.:;,!?…]$|\d|@/u.test(text) && !ITEM.test(text) && text.split(/\s+/).length < 10 && text.split(/\s+/).length > 0);

interface Draft { passages: Passage[]; tables: Table[] }

function readLines(lines: Line[], doc: string, lang: Lang, out: Draft, tag: string): void {
  let heading: string | undefined;
  let headingLine: Line | undefined;
  const push = (text: string, line: Line): void => {
    for (const part of cutLong(text)) out.passages.push({ id: `${doc}:${tag}${out.passages.length + 1}`, doc, text: part, place: line.place(line.n), ...(heading ? { heading } : {}) });
    headingLine = undefined;
  };
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    let end = i;
    while (end < lines.length && split(lines[end]!.text)) end += 1;
    const id = `${doc}:t${out.tables.length + 1}`;
    const table = end - i > 1 ? tableOf(lines.slice(i, end).map((l) => split(l.text)!), id, doc, lang, (r) => ({ kind: "row", table: id, row: r }), heading) : null;
    if (table) {
      out.tables.push(table);
      for (const row of table.rows) out.passages.push({ id: `${doc}:${tag}${out.passages.length + 1}`, doc, text: rowText(table, row), place: line.place(line.n), ...(table.title ? { heading: table.title } : {}) });
      headingLine = undefined;
      i = end - 1;
      continue;
    }
    if (isHeading(line.text, lines[i + 1]?.text)) {
      // Two headings in a row: the first one says something too.
      if (headingLine) { const held = headingLine; heading = undefined; push(held.text.replace(/^#+\s/, ""), held); }
      heading = line.text.replace(/^#+\s*/, "").trim();
      headingLine = line;
      continue;
    }
    let text = line.text;
    const list = /:\s*$/.test(text) || ITEM.test(text);
    while (list && i + 1 < lines.length && ITEM.test(lines[i + 1]!.text) && text.length + lines[i + 1]!.text.length < PIECE) text += `\n${lines[(i += 1)]!.text}`;
    push(text, line);
  }
  if (headingLine) push(headingLine.text.replace(/^#+\s/, ""), headingLine);
}

/** A page of a PDF breaks its lines anywhere: a line that goes on is joined to the next. */
function unwrap(page: string): string[] {
  const out: string[] = [];
  for (const block of page.replace(/\r\n?/g, "\n").split(/\n\s*\n/)) {
    let held = "";
    for (const line of block.split("\n").filter((l) => l.trim())) {
      const goesOn = held.length > 45 && !/[.:!?]\s*$/.test(held) && !ITEM.test(line) && !split(line);
      if (held && !goesOn) { out.push(held); held = ""; }
      held = held ? (/\p{L}-$/u.test(held) ? held.slice(0, -1) + line.trim() : `${held} ${line.trim()}`) : line.trim();
    }
    if (held) out.push(held);
  }
  return out;
}

const linesOf = (text: string): string[] => text.replace(/\r\n?/g, "\n").split("\n").map((l) => l.trimEnd()).filter((l) => l.trim());

/** What a mail repeats under itself: the turns below are already given, the signature says nothing. */
function mailBody(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const end = lines.findIndex((l, i) => i > 0 && (/^\s*(?:On .{5,120} wrote|Le .{5,120} a écrit)\s*:\s*$/.test(l) || /^-- ?$/.test(l) || /^-{3,}\s*(?:Original Message|Message d’origine|Message d'origine)/i.test(l)));
  return lines.slice(0, end < 0 ? undefined : end).filter((l) => !/^\s*>/.test(l)).join("\n");
}

const letters = (column: number): string => (column >= 26 ? letters(Math.floor(column / 26) - 1) : "") + String.fromCharCode(65 + (column % 26));

const allText = (input: SourceInput): string => {
  switch (input.kind) {
    case "text": return input.paragraphs.join("\n");
    case "pages": return input.pages.join("\n");
    case "sheet": return input.sheets.flatMap((s) => s.rows.slice(0, 40).flat()).join(" ");
    case "slides": return input.slides.map((s) => `${s.title ?? ""} ${s.body}`).join("\n");
    case "mail": return input.turns.map((t) => t.text).join("\n");
  }
};

export function readSource(input: SourceInput): SourceDoc {
  const doc = input.id;
  const lang = detect(allText(input).slice(0, 8000));
  const out: Draft = { passages: [], tables: [] };
  if (input.kind === "text") {
    const lines = input.paragraphs.flatMap((text, i) => linesOf(text).map((line): Line => {
      const blockId = input.blockIds?.[i];
      return { text: line, n: i + 1, place: (n) => ({ kind: "paragraph", n, ...(blockId ? { blockId } : {}) }) };
    }));
    readLines(lines, doc, lang, out, "p");
  } else if (input.kind === "pages") {
    input.pages.forEach((page, i) => readLines(unwrap(page).map((text, n) => ({ text, n: n + 1, place: (at) => ({ kind: "page", page: i + 1, n: at }) })), doc, lang, out, `p${i + 1}.`));
  } else if (input.kind === "slides") {
    input.slides.forEach((slide, i) => {
      for (const part of ["title", "body", "notes"] as const) {
        const text = slide[part]?.trim();
        if (!text) continue;
        for (const piece of cutLong(text)) out.passages.push({ id: `${doc}:s${i + 1}.${out.passages.length + 1}`, doc, text: piece, place: { kind: "slide", slide: i + 1, part }, ...(slide.title && part !== "title" ? { heading: slide.title } : {}) });
      }
    });
  } else if (input.kind === "mail") {
    input.turns.forEach((turn, i) => {
      const place: Place = { kind: "mail", turn: i + 1, ...(turn.from ? { from: turn.from } : {}), ...(turn.date ? { date: turn.date } : {}) };
      const heading = [turn.from, turn.date, turn.subject].filter(Boolean).join(" · ");
      const before = out.passages.length;
      readLines(linesOf(mailBody(turn.text)).map((text, n) => ({ text, n, place: () => place })), doc, lang, out, `m${i + 1}.`);
      if (heading) for (const passage of out.passages.slice(before)) passage.heading = heading;
    });
  } else {
    input.sheets.forEach((sheet, s) => {
      const id = `${doc}:t${s + 1}`;
      const table = tableOf(sheet.rows, id, doc, lang, (r, c) => ({ kind: "cell", sheet: sheet.name, ref: `${letters(c)}${r + 1}` }), sheet.name);
      if (table) out.tables.push(table);
      const rows = table ? table.rows.map((row) => ({ text: rowText(table, row), place: row[0]!.place })) : sheet.rows.map((row, r): { text: string; place: Place } => ({ text: row.filter((c) => c.trim()).join("; "), place: { kind: "cell", sheet: sheet.name, ref: `A${r + 1}` } }));
      for (const row of rows) if (row.text) out.passages.push({ id: `${doc}:s${s + 1}.${out.passages.length + 1}`, doc, text: row.text, place: row.place, heading: table?.title ?? sheet.name });
    });
  }
  return { id: doc, name: input.name, lang, passages: out.passages, tables: out.tables };
}
