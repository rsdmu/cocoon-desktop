import type { FieldBox, FormField } from "../formField.js";
import type { Author, Block, Cell, Citation, DocContent, DocOp, EmailContent, Sheet, SheetChart, Slide, SourcePage, TextRun } from "../workspace.js";
import { MAX_COLS, MAX_ROWS, parseA1 } from "../formula.js";
import { DocOpError } from "./error.js";

/** Reads untrusted JSON. Everything returned is new and holds known fields only. */

const LIMITS = {
  ops: 1_000,
  blocks: 20_000,
  runs: 5_000,
  text: 200_000,
  cellText: 32_767,
  formula: 8_192,
  cells: 200_000,
  tableRows: 5_000,
  tableCols: 100,
  sheets: 100,
  charts: 50,
  slides: 500,
  bullets: 200,
  people: 500,
  pages: 5_000,
  fields: 5_000,
};

type Fields = Record<string, unknown>;

function wrong(where: string): never {
  throw new DocOpError("invalid", `Invalid value: ${where}`);
}

function object(v: unknown, where: string): Fields {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Fields) : wrong(where);
}

function array<T>(v: unknown, max: number, where: string, read: (item: unknown, where: string) => T): T[] {
  if (!Array.isArray(v)) wrong(where);
  if (v.length > max) throw new DocOpError("too_large", `Too many items: ${where}`);
  return Array.from(v, (item, i) => read(item, `${where}[${i}]`));
}

function text(v: unknown, max: number, where: string): string {
  if (typeof v !== "string") wrong(where);
  if (v.length > max) throw new DocOpError("too_large", `Text too long: ${where}`);
  // Control characters break an Office file. Tab and line breaks stay.
  return v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
}

function id(v: unknown, where: string): string {
  return typeof v === "string" && /^[A-Za-z0-9_.:-]{1,120}$/.test(v) ? v : wrong(where);
}

const idOrNull = (v: unknown, where: string) => (v === null ? null : id(v, where));

function whole(v: unknown, min: number, max: number, where: string): number {
  return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : wrong(where);
}

function finite(v: unknown, where: string): number {
  return typeof v === "number" && Number.isFinite(v) ? v : wrong(where);
}

function flag(v: unknown, where: string): boolean {
  return typeof v === "boolean" ? v : wrong(where);
}

function one<const T extends string>(v: unknown, choices: readonly T[], where: string): T {
  return choices.includes(v as T) ? (v as T) : wrong(where);
}

const author = (v: unknown, where: string): Author => one(v, ["source", "user", "cocoon"], where);
const words = (max: number) => (v: unknown, where: string) => text(v, max, where);

function parseRun(input: unknown, where: string): TextRun {
  const o = object(input, where);
  const run: TextRun = { text: text(o.text, LIMITS.text, `${where}.text`) };
  for (const style of ["bold", "italic", "underline"] as const) {
    if (o[style] !== undefined && flag(o[style], `${where}.${style}`)) run[style] = true;
  }
  return run;
}

function parseTable(o: Fields, where: string): { headers: string[]; rows: string[][] } {
  const line = (v: unknown, w: string) => array(v, LIMITS.tableCols, w, words(LIMITS.cellText));
  return { headers: line(o.headers, `${where}.headers`), rows: array(o.rows, LIMITS.tableRows, `${where}.rows`, line) };
}

function parseBlock(input: unknown, where: string): Block {
  const o = object(input, where);
  const base = { id: id(o.id, `${where}.id`), author: author(o.author, `${where}.author`) };
  const runs = () => array(o.runs, LIMITS.runs, `${where}.runs`, parseRun);
  switch (o.type) {
    case "heading":
      return { ...base, type: "heading", level: whole(o.level, 1, 3, `${where}.level`) as 1 | 2 | 3, runs: runs() };
    case "paragraph": {
      const block: Block = { ...base, type: "paragraph", runs: runs() };
      if (o.align !== undefined) block.align = one(o.align, ["left", "center", "right"], `${where}.align`);
      return block;
    }
    case "list_item":
      return { ...base, type: "list_item", ordered: flag(o.ordered, `${where}.ordered`), indent: whole(o.indent, 0, 8, `${where}.indent`), runs: runs() };
    case "quote":
      return { ...base, type: "quote", runs: runs() };
    case "table":
      return { ...base, type: "table", ...parseTable(o, where) };
    case "image": {
      const block: Block = { ...base, type: "image", assetId: id(o.assetId, `${where}.assetId`), alt: text(o.alt, 2_000, `${where}.alt`) };
      if (o.caption !== undefined) block.caption = text(o.caption, 2_000, `${where}.caption`);
      return block;
    }
    default:
      return wrong(`${where}.type`);
  }
}

function unique<T extends { id: string }>(items: T[], where: string): T[] {
  if (new Set(items.map((item) => item.id)).size !== items.length) throw new DocOpError("duplicate", `Same id twice: ${where}`);
  return items;
}

export function parseBlocks(input: unknown): Block[] {
  return blocks(input, "blocks");
}

const blocks = (input: unknown, where: string) => unique(array(input, LIMITS.blocks, where, parseBlock), where);

function citation(input: unknown, where: string): Citation {
  const o = object(input, where);
  const said = (key: string, most: number) => text(o[key], most, `${where}.${key}`);
  return { sourcePath: said("sourcePath", 4_096), fileName: said("fileName", 500), location: said("location", 500), excerpt: said("excerpt", 1_000) };
}

function parseCell(input: unknown, where: string): Cell {
  const o = object(input, where);
  const v = o.value;
  const value =
    v === null || v === undefined || typeof v === "boolean" ? v ?? null
    : typeof v === "number" ? finite(v, `${where}.value`)
    : text(v, LIMITS.cellText, `${where}.value`);
  const cell: Cell = { value };
  if (o.formula !== undefined) {
    cell.formula = text(o.formula, LIMITS.formula, `${where}.formula`);
    if (!/^=./s.test(cell.formula)) wrong(`${where}.formula`);
  }
  if (o.format !== undefined) cell.format = one(o.format, ["general", "number", "currency", "percent", "date"], `${where}.format`);
  if (o.bold !== undefined && flag(o.bold, `${where}.bold`)) cell.bold = true;
  if (o.fill !== undefined) cell.fill = one(o.fill, ["red", "yellow", "green"], `${where}.fill`);
  if (o.error !== undefined) cell.error = text(o.error, 20, `${where}.error`);
  if (o.author !== undefined) cell.author = author(o.author, `${where}.author`);
  if (o.from !== undefined) cell.from = citation(o.from, `${where}.from`);
  return cell;
}

function parseChart(input: unknown, where: string): SheetChart {
  const o = object(input, where);
  const range = (v: unknown, w: string) => {
    const a1 = text(v, 40, w);
    return a1 === "" || (parseA1(a1) && !a1.includes("!")) ? a1 : wrong(w);
  };
  return {
    id: id(o.id, `${where}.id`),
    type: one(o.type, ["bar", "line", "pie"], `${where}.type`),
    title: text(o.title, 500, `${where}.title`),
    labelsRange: range(o.labelsRange, `${where}.labelsRange`),
    valuesRanges: array(o.valuesRanges, 50, `${where}.valuesRanges`, range),
  };
}

const charts = (v: unknown, where: string) => unique(array(v, LIMITS.charts, where, parseChart), where);

export function parseSheetName(v: unknown, where = "name"): string {
  const name = text(v, 100, where).trim();
  // What Excel refuses in the name of a sheet.
  return name.length > 0 && name.length <= 31 && !/[[\]:*?/\\\n\r\t]|^'|'$/.test(name) ? name : wrong(where);
}

function parseSheet(input: unknown, where: string): Sheet {
  const o = object(input, where);
  let count = 0;
  const rows = array(o.rows, MAX_ROWS, `${where}.rows`, (row, w) => {
    const cells = array(row, MAX_COLS, w, parseCell);
    count += cells.length;
    if (count > LIMITS.cells) throw new DocOpError("too_large", `Too many cells: ${where}`);
    return cells;
  });
  const sheet: Sheet = { id: id(o.id, `${where}.id`), name: parseSheetName(o.name, `${where}.name`), rows, charts: charts(o.charts, `${where}.charts`) };
  if (o.columnWidths !== undefined) {
    sheet.columnWidths = array(o.columnWidths, MAX_COLS, `${where}.columnWidths`, (v, w) => Math.min(2_000, Math.max(0, finite(v, w))));
  }
  return sheet;
}

function parseSlide(input: unknown, where: string): Slide {
  const o = object(input, where);
  const bullets = (v: unknown, w: string) => array(v, LIMITS.bullets, w, words(5_000));
  const slide: Slide = {
    id: id(o.id, `${where}.id`),
    layout: one(o.layout, ["title", "content", "two_columns", "table", "chart"], `${where}.layout`),
    title: text(o.title, 2_000, `${where}.title`),
    bullets: bullets(o.bullets, `${where}.bullets`),
    notes: text(o.notes, 50_000, `${where}.notes`),
    author: author(o.author, `${where}.author`),
  };
  if (o.bulletsRight !== undefined) slide.bulletsRight = bullets(o.bulletsRight, `${where}.bulletsRight`);
  if (o.table !== undefined) slide.table = parseTable(object(o.table, `${where}.table`), `${where}.table`);
  if (o.chart !== undefined) {
    const c = object(o.chart, `${where}.chart`);
    slide.chart = {
      type: one(c.type, ["bar", "line", "pie"], `${where}.chart.type`),
      labels: array(c.labels, 1_000, `${where}.chart.labels`, words(500)),
      series: array(c.series, 50, `${where}.chart.series`, (item, w) => {
        const s = object(item, w);
        return { name: text(s.name, 500, `${w}.name`), values: array(s.values, 1_000, `${w}.values`, finite) };
      }),
    };
  }
  return slide;
}

const people = (v: unknown, where: string) => array(v, LIMITS.people, where, words(500));
const subject = (v: unknown, where: string) => text(v, 2_000, where).replace(/[\r\n]+/g, " ");

function parseEmail(input: unknown, where: string): EmailContent {
  const o = object(input, where);
  const email: EmailContent = {
    to: people(o.to, `${where}.to`),
    cc: people(o.cc, `${where}.cc`),
    subject: subject(o.subject, `${where}.subject`),
    blocks: blocks(o.blocks, `${where}.blocks`),
  };
  if (o.replyTo !== undefined) {
    const r = object(o.replyTo, `${where}.replyTo`);
    email.replyTo = {
      from: text(r.from, 500, `${where}.replyTo.from`),
      subject: subject(r.subject, `${where}.replyTo.subject`),
      date: text(r.date, 100, `${where}.replyTo.date`),
      text: text(r.text, LIMITS.text, `${where}.replyTo.text`),
    };
  }
  return email;
}

const yes = (v: unknown, where: string): true => (v === true ? v : wrong(where));
/** The name that the file gives to a field: any words. */
const fieldId = (v: unknown, where: string): string => text(v, 500, where) || wrong(where);

const fieldBox = (v: unknown, where: string): FieldBox => {
  const [left, top, width, height] = array(v, 4, where, finite);
  return left === undefined || top === undefined || width === undefined || height === undefined ? wrong(where) : [left, top, width, height];
};

function parseField(input: unknown, where: string): FormField {
  const o = object(input, where);
  const at = (key: string) => `${where}.${key}`;
  return {
    id: fieldId(o.id, at("id")),
    page: whole(o.page, 0, 1_000_000, at("page")),
    box: fieldBox(o.box, at("box")),
    ...(o.boxes === undefined ? {} : { boxes: array(o.boxes, LIMITS.fields, at("boxes"), fieldBox) }),
    label: text(o.label, LIMITS.text, at("label")),
    ...(o.part === undefined ? {} : { part: text(o.part, LIMITS.text, at("part")) }),
    type: one(o.type, ["text", "check", "choice", "signature"], at("type")),
    value: text(o.value, LIMITS.text, at("value")),
    ...(o.was === undefined ? {} : { was: text(o.was, LIMITS.text, at("was")) }),
    ...(o.options === undefined ? {} : { options: array(o.options, LIMITS.fields, at("options"), words(LIMITS.text)) }),
    ...(o.lines === undefined ? {} : { lines: yes(o.lines, at("lines")) }),
    ...(o.most === undefined ? {} : { most: whole(o.most, 1, LIMITS.text, at("most")) }),
    ...(o.locked === undefined ? {} : { locked: yes(o.locked, at("locked")) }),
  };
}

/** A whole document from outside: the Word pane, a plugin. Formulas are not calculated here. */
export function parseContent(input: unknown): DocContent {
  const o = object(input, "content");
  switch (o.kind) {
    case "text":
      return { kind: "text", blocks: parseBlocks(o.blocks) };
    case "sheet": {
      const sheets = unique(array(o.sheets, LIMITS.sheets, "sheets", parseSheet), "sheets");
      if (new Set(sheets.map((s) => s.name.toLowerCase())).size !== sheets.length) throw new DocOpError("duplicate", "Two sheets have the same name");
      return { kind: "sheet", sheets };
    }
    case "slides":
      return { kind: "slides", slides: unique(array(o.slides, LIMITS.slides, "slides", parseSlide), "slides") };
    case "email":
      return { kind: "email", email: parseEmail(o.email, "email") };
    case "source":
      return {
        kind: "source",
        mime: text(o.mime, 200, "mime"),
        pages: array(o.pages, LIMITS.pages, "pages", (page, w): SourcePage => {
          const p = object(page, w);
          return { number: whole(p.number, 0, 1_000_000, `${w}.number`), text: text(p.text, LIMITS.text, `${w}.text`), ocr: flag(p.ocr, `${w}.ocr`) };
        }),
        ...(o.fields === undefined ? {} : { fields: unique(array(o.fields, LIMITS.fields, "fields", parseField), "fields") }),
      };
    default:
      return wrong("kind");
  }
}

function parseOp(input: unknown, where: string): DocOp {
  const o = object(input, where);
  const at = (key: string) => `${where}.${key}`;
  const op = o.op;
  switch (op) {
    case "set_title":
      return { op, title: text(o.title, 500, at("title")) };
    case "replace_block":
      return { op, blockId: id(o.blockId, at("blockId")), block: parseBlock(o.block, at("block")) };
    case "insert_block":
      return { op, afterId: idOrNull(o.afterId, at("afterId")), block: parseBlock(o.block, at("block")) };
    case "delete_block":
      return { op, blockId: id(o.blockId, at("blockId")) };
    case "move_block":
      return { op, blockId: id(o.blockId, at("blockId")), afterId: idOrNull(o.afterId, at("afterId")) };
    case "set_table_cells":
      return {
        op,
        blockId: id(o.blockId, at("blockId")),
        cells: array(o.cells, LIMITS.cells, at("cells"), (item, w) => {
          const c = object(item, w);
          return { row: whole(c.row, 0, MAX_ROWS - 1, `${w}.row`), col: whole(c.col, 0, MAX_COLS - 1, `${w}.col`), text: text(c.text, LIMITS.text, `${w}.text`) };
        }),
        ...(o.beside === undefined ? {} : { beside: text(o.beside, LIMITS.text, at("beside")) }),
      };
    case "set_fields":
      return {
        op,
        fields: array(o.fields, LIMITS.fields, at("fields"), (item, w) => {
          const f = object(item, w);
          return { id: fieldId(f.id, `${w}.id`), value: text(f.value, LIMITS.text, `${w}.value`) };
        }),
        ...(o.beside === undefined ? {} : { beside: text(o.beside, LIMITS.text, at("beside")) }),
      };
    case "set_cells":
      return {
        op,
        sheetId: id(o.sheetId, at("sheetId")),
        cells: array(o.cells, LIMITS.cells, at("cells"), (item, w) => {
          const c = object(item, w);
          return {
            row: whole(c.row, 0, MAX_ROWS - 1, `${w}.row`),
            col: whole(c.col, 0, MAX_COLS - 1, `${w}.col`),
            cell: c.cell === null ? null : parseCell(c.cell, `${w}.cell`),
          };
        }),
      };
    case "insert_rows":
    case "delete_rows":
    case "insert_cols":
    case "delete_cols": {
      const max = op.endsWith("rows") ? MAX_ROWS : MAX_COLS;
      return { op, sheetId: id(o.sheetId, at("sheetId")), at: whole(o.at, 0, max, at("at")), count: whole(o.count, 1, max, at("count")) };
    }
    case "add_sheet": {
      const sheet = parseSheet(o.sheet, at("sheet"));
      return o.at === undefined ? { op, sheet } : { op, sheet, at: whole(o.at, 0, LIMITS.sheets, at("at")) };
    }
    case "rename_sheet":
      return { op, sheetId: id(o.sheetId, at("sheetId")), name: parseSheetName(o.name, at("name")) };
    case "delete_sheet":
      return { op, sheetId: id(o.sheetId, at("sheetId")) };
    case "set_charts":
      return { op, sheetId: id(o.sheetId, at("sheetId")), charts: charts(o.charts, at("charts")) };
    case "replace_slide":
      return { op, slideId: id(o.slideId, at("slideId")), slide: parseSlide(o.slide, at("slide")) };
    case "insert_slide":
      return { op, afterId: idOrNull(o.afterId, at("afterId")), slide: parseSlide(o.slide, at("slide")) };
    case "delete_slide":
      return { op, slideId: id(o.slideId, at("slideId")) };
    case "move_slide":
      return { op, slideId: id(o.slideId, at("slideId")), afterId: idOrNull(o.afterId, at("afterId")) };
    case "set_email": {
      const out: Extract<DocOp, { op: "set_email" }> = { op };
      if (o.to !== undefined) out.to = people(o.to, at("to"));
      if (o.cc !== undefined) out.cc = people(o.cc, at("cc"));
      if (o.subject !== undefined) out.subject = subject(o.subject, at("subject"));
      return out;
    }
    default:
      return wrong(at("op"));
  }
}

export function parseDocOps(input: unknown): DocOp[] {
  return array(input, LIMITS.ops, "ops", parseOp);
}
