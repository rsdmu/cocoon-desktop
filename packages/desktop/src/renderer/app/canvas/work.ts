import { runsText, type Block, type CanvasDoc, type Change, type ChangeSet, type Citation, type DocContent, type DocKind, type DocOp, type ExportFormat, type FormField } from "@cocoon/shared";
import type { IconName } from "@cocoon/kit";

export type Place = { blockId?: string; cell?: string; field?: string; range?: { sheetId: string; a1: string }; slideId?: string; page?: number; excerpt?: string };

export const KIND_ICON: Record<DocKind, IconName> = {
  text: "text-doc", sheet: "sheet", slides: "slides", email: "email", source: "scan",
};

const NATIVE_FORMAT: Record<DocKind, ExportFormat | null> = {
  text: "docx", sheet: "xlsx", slides: "pptx", email: "eml", source: null,
};

/** A field one can write in: neither a signature nor one the file keeps closed. */
export const isOpen = (field: FormField): boolean => !field.locked && field.type !== "signature";

/** A PDF with fields to fill is written in; every other source is only read. */
export const isForm = (content: DocContent): boolean => content.kind === "source" && (content.fields ?? []).some(isOpen);

/** The format a piece of work is saved in. */
export const formatOf = (content: DocContent): ExportFormat | null => (isForm(content) ? "pdf" : NATIVE_FORMAT[content.kind]);

export interface ExportChoice { id: string; format: ExportFormat; marked?: boolean }

const EXPORTS: Record<DocKind, ExportChoice[]> = {
  text: [
    { id: "docx", format: "docx" },
    { id: "pdf", format: "pdf" },
    { id: "txt", format: "txt" },
    { id: "md", format: "md" },
  ],
  sheet: [{ id: "xlsx", format: "xlsx" }, { id: "csv", format: "csv" }, { id: "pdf", format: "pdf" }],
  slides: [{ id: "pptx", format: "pptx" }, { id: "pdf", format: "pdf" }],
  email: [{ id: "eml", format: "eml" }, { id: "pdf", format: "pdf" }, { id: "txt", format: "txt" }],
  source: [],
};

export const exportsOf = (kind: DocKind): ExportChoice[] => EXPORTS[kind];

/** The format of the original, when what is here can be written back in it. */
export function originalFormat(doc: CanvasDoc): ExportFormat | null {
  if (isForm(doc.content)) return doc.sourcePath ? "pdf" : null;
  const end = /\.([a-z]+)$/i.exec(doc.sourcePath ?? "")?.[1].toLowerCase();
  return EXPORTS[doc.content.kind].find((way) => way.format === end && way.format !== "pdf")?.format ?? null;
}

export function fileNameOf(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

/** The letters of a column: 0 is A, 26 is AA. */
export function columnName(col: number): string {
  let out = "";
  for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
  return out;
}

/** The name of a cell of a table in a text: its editor counts the rows from under the headings. */
export const cellKey = ({ row, col }: { row: number; col: number }): string => `${row - 1}:${col}`;

/** What the form asks there. */
function askedBy(op: DocOp, content?: DocContent): string | undefined {
  if (op.op !== "set_table_cells" && op.op !== "set_fields") return undefined;
  if (op.beside || op.op === "set_table_cells" || content?.kind !== "source") return op.beside?.trim();
  return content.fields?.find((field) => field.id === op.fields[0]?.id)?.label.trim();
}

/** The words of a change. An answer of a form is told as « Phone », then what was there and what comes. */
export function wordsOfChange({ op, before, after }: Change, content?: DocContent): { label?: string; before: string; after: string } {
  const label = askedBy(op, content);
  if (!label) return { before, after };
  const bare = (words: string) => (words.startsWith(label) ? words.slice(label.length).replace(/^\s*\|\s*/, "") : words);
  return { label, before: bare(before), after: bare(after) };
}

/** Where a proposal stands in the work, for `tell("reveal")`. */
export function placeOf(op: DocOp): Place {
  switch (op.op) {
    case "replace_block":
    case "delete_block":
    case "move_block":
      return { blockId: op.blockId };
    case "insert_block":
      return { blockId: op.block.id };
    case "set_table_cells":
      return { blockId: op.blockId, ...(op.cells[0] ? { cell: cellKey(op.cells[0]) } : {}) };
    case "set_fields":
      return { field: op.fields[0]?.id };
    case "set_cells": {
      if (op.cells.length === 0) return {};
      const rows = op.cells.map((c) => c.row);
      const cols = op.cells.map((c) => c.col);
      const from = `${columnName(Math.min(...cols))}${Math.min(...rows) + 1}`;
      const to = `${columnName(Math.max(...cols))}${Math.max(...rows) + 1}`;
      return { range: { sheetId: op.sheetId, a1: from === to ? from : `${from}:${to}` } };
    }
    case "insert_rows":
    case "delete_rows":
      return { range: { sheetId: op.sheetId, a1: `A${op.at + 1}` } };
    case "insert_cols":
    case "delete_cols":
      return { range: { sheetId: op.sheetId, a1: `${columnName(op.at)}1` } };
    case "rename_sheet":
    case "delete_sheet":
    case "set_charts":
      return { range: { sheetId: op.sheetId, a1: "A1" } };
    case "replace_slide":
    case "delete_slide":
    case "move_slide":
      return { slideId: op.slideId };
    case "insert_slide":
      return { slideId: op.slide.id };
    default:
      return {};
  }
}

/** « page 3, line 12 », « paragraph 5 », « Sheet1!B4 », « slide 2 »: where a source is quoted. */
export function placeOfCitation(citation: Citation, doc: CanvasDoc): Place {
  const { content } = doc;
  const at = citation.location;
  const number = (word: RegExp): number | null => {
    const found = word.exec(at);
    return found ? Number(found[1]) : null;
  };
  if (content.kind === "source") return { page: number(/page\s*(\d+)/i) ?? 1, excerpt: citation.excerpt };
  if (content.kind === "slides") {
    const slide = content.slides[(number(/(?:slide|diapositive|page)\s*(\d+)/i) ?? 1) - 1];
    return slide ? { slideId: slide.id } : {};
  }
  if (content.kind === "sheet") {
    const [, name, a1] = /^'?([^'!]+)'?!\$?([A-Z]+\$?\d+(?::\$?[A-Z]+\$?\d+)?)/.exec(at) ?? [];
    const sheet = content.sheets.find((one) => one.name === name) ?? content.sheets[0];
    return sheet ? { range: { sheetId: sheet.id, a1: (a1 ?? "A1").replaceAll("$", "") } } : {};
  }
  const blocks = content.kind === "email" ? content.email.blocks : content.blocks;
  const nth = number(/paragraphe?s?\s*(\d+)/i);
  // « paragraphs 2–4 »: the first of them.
  const words = (citation.excerpt ?? "").trim().split("\n")[0]!;
  const holds = (one: Block | undefined) => !!one && "runs" in one && words !== "" && runsText(one.runs).includes(words);
  const there = nth === null ? undefined : blocks[nth - 1];
  // The text may have been written in since: the words say it better than the number, and the nearest are the right ones.
  const far = (one: Block) => Math.abs(blocks.indexOf(one) + 1 - (nth ?? 1));
  const block = holds(there) ? there : (blocks.filter(holds).sort((a, b) => far(a) - far(b))[0] ?? there);
  return block ? { blockId: block.id } : {};
}

export interface Waiting { set: ChangeSet; change: Change }

/** The proposals that wait, in the order they were made. */
export function waitingIn(sets: readonly ChangeSet[]): Waiting[] {
  return sets.flatMap((set) => set.changes.filter((c) => c.status === "pending").map((change) => ({ set, change })));
}
