import path from "node:path";
import type { DocContent, DocOp, ExportFormat, SaveInput } from "@cocoon/shared";
import { GatewayError } from "../ports.js";
import { WORDS } from "./words.js";

/** Shapes of what a request may write. The first wrong thing refuses the whole request. */
type Check = (value: unknown) => boolean;

const MAX_OPS = 2000;
const MAX_ROW = 1_048_576;
const MAX_COL = 16_384;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str: Check = (v) => typeof v === "string";
const id: Check = (v) => typeof v === "string" && v.length > 0 && v.length <= 200;
/** The name that the file gives to a field. */
const fieldId: Check = (v) => typeof v === "string" && v.length > 0 && v.length <= 500;
const bool: Check = (v) => typeof v === "boolean";
const num: Check = (v) => typeof v === "number" && Number.isFinite(v);
const int = (min: number, max: number): Check => (v) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const opt = (check: Check): Check => (v) => v === undefined || check(v);
const nullable = (check: Check): Check => (v) => v === null || check(v);
const list = (check: Check): Check => (v) => Array.isArray(v) && v.every(check);
const oneOf = (...values: unknown[]): Check => (v) => values.includes(v);
const shape = (fields: Record<string, Check>): Check => (v) =>
  isObject(v) && Object.entries(fields).every(([key, check]) => check(v[key]));

const author = oneOf("source", "user", "cocoon");
const strings = list(str);
const runs = list(shape({ text: str, bold: opt(bool), italic: opt(bool), underline: opt(bool) }));
const chartType = oneOf("bar", "line", "pie");

const BLOCKS: Record<string, Check> = {
  heading: shape({ id, level: oneOf(1, 2, 3), runs }),
  paragraph: shape({ id, runs, align: opt(oneOf("left", "center", "right")) }),
  list_item: shape({ id, runs, ordered: bool, indent: int(0, 20) }),
  quote: shape({ id, runs }),
  table: shape({ id, headers: strings, rows: list(strings) }),
  image: shape({ id, assetId: str, alt: str, caption: opt(str) }),
};
const block: Check = (v) =>
  isObject(v) && typeof v.type === "string" && Object.hasOwn(BLOCKS, v.type) && BLOCKS[v.type]!(v) && opt(author)(v.author);

const cell = shape({
  value: (v) => v === null || str(v) || num(v) || bool(v),
  formula: opt(str),
  format: opt(oneOf("general", "number", "currency", "percent", "date")),
  bold: opt(bool),
  error: opt(str),
  author: opt(author),
  from: opt(shape({ sourcePath: str, fileName: str, location: str, excerpt: str })),
});
const charts = list(shape({ id, type: chartType, title: str, labelsRange: str, valuesRanges: strings }));
const sheet = shape({ id, name: str, rows: list(list(cell)), columnWidths: opt(list(num)), charts });
const table = shape({ headers: strings, rows: list(strings) });
const slide = shape({
  id,
  layout: oneOf("title", "content", "two_columns", "table", "chart"),
  title: str,
  bullets: strings,
  bulletsRight: opt(strings),
  table: opt(table),
  chart: opt(shape({ type: chartType, labels: strings, series: list(shape({ name: str, values: list(num) })) })),
  notes: str,
  author: opt(author),
});

const after = nullable(id);
const lines = shape({ sheetId: id, at: int(0, MAX_ROW), count: int(1, 10_000) });
const OPS: Record<DocOp["op"], Check> = {
  set_title: shape({ title: (v) => typeof v === "string" && v.trim() !== "" && v.length <= 300 }),
  replace_block: shape({ blockId: id, block }),
  insert_block: shape({ afterId: after, block }),
  delete_block: shape({ blockId: id }),
  move_block: shape({ blockId: id, afterId: after }),
  set_table_cells: shape({ blockId: id, cells: list(shape({ row: int(0, MAX_ROW - 1), col: int(0, MAX_COL - 1), text: str })), beside: opt(str), author: opt(author) }),
  set_fields: shape({ fields: list(shape({ id: fieldId, value: str })), beside: opt(str) }),
  set_cells: shape({ sheetId: id, cells: list(shape({ row: int(0, MAX_ROW - 1), col: int(0, MAX_COL - 1), cell: nullable(cell) })) }),
  insert_rows: lines,
  delete_rows: lines,
  insert_cols: lines,
  delete_cols: lines,
  add_sheet: shape({ sheet, at: opt(int(0, 10_000)) }),
  rename_sheet: shape({ sheetId: id, name: str }),
  delete_sheet: shape({ sheetId: id }),
  set_charts: shape({ sheetId: id, charts }),
  replace_slide: shape({ slideId: id, slide }),
  insert_slide: shape({ afterId: after, slide }),
  delete_slide: shape({ slideId: id }),
  move_slide: shape({ slideId: id, afterId: after }),
  set_email: shape({ to: opt(strings), cc: opt(strings), subject: opt(str) }),
};

const box: Check = (v) => Array.isArray(v) && v.length === 4 && v.every(num);
const field = shape({
  id: fieldId, page: num, box, boxes: opt(list(box)), label: str, part: opt(str), type: oneOf("text", "check", "choice", "signature"),
  value: str, was: opt(str), options: opt(strings), lines: opt(oneOf(true)), most: opt(int(1, 1_000_000)), locked: opt(oneOf(true)),
});
const reply = shape({ from: str, subject: str, date: str, text: str });
const CONTENTS: Record<DocContent["kind"], Check> = {
  text: shape({ blocks: list(block) }),
  sheet: shape({ sheets: list(sheet) }),
  slides: shape({ slides: list(slide) }),
  email: shape({ email: shape({ to: strings, cc: strings, subject: str, blocks: list(block), replyTo: opt(reply) }) }),
  source: shape({ mime: str, pages: list(shape({ number: num, text: str, ocr: bool })), fields: opt(list(field)) }),
};

export function isOp(value: unknown): value is DocOp {
  return isObject(value) && typeof value.op === "string" && Object.hasOwn(OPS, value.op) && OPS[value.op as DocOp["op"]](value);
}

export function checkOps(value: unknown): asserts value is DocOp[] {
  if (!Array.isArray(value) || value.length > MAX_OPS || !value.every(isOp)) {
    throw new GatewayError("bad_request", WORDS.badChange);
  }
}

export function checkContent(value: unknown): asserts value is DocContent {
  if (!isObject(value) || typeof value.kind !== "string" || !Object.hasOwn(CONTENTS, value.kind) || !CONTENTS[value.kind as DocContent["kind"]](value)) {
    throw new GatewayError("bad_request", WORDS.badRequest);
  }
}

const FORMATS: ExportFormat[] = ["docx", "xlsx", "pptx", "eml", "pdf", "md", "txt", "csv"];
const format = oneOf(...FORMATS);
const saveInput = shape({
  format,
  mode: oneOf("copy", "overwrite"),
  path: opt((v) => typeof v === "string" && path.isAbsolute(v) && !v.includes("\0")),
  marked: opt(bool),
});

export function checkFormat(value: unknown): asserts value is ExportFormat {
  if (!format(value)) throw new GatewayError("bad_request", WORDS.badRequest);
}

export function checkSave(value: unknown): asserts value is SaveInput {
  if (!saveInput(value)) throw new GatewayError("bad_request", WORDS.badRequest);
}
