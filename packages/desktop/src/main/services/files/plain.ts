import { fileRunsOf, parseInput, type Block, type Cell, type Sheet, type TextRun } from "@cocoon/shared";
import { joinRuns } from "./docxRead.js";
import { MAX_CELLS, MAX_LINES, TooLarge } from "./formats.js";

/** Text, Markdown and CSV, both ways. */
export function decode(bytes: Uint8Array): { text: string; guessed: boolean } {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return { text: new TextDecoder("utf-16le").decode(bytes), guessed: false };
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return { text: new TextDecoder("utf-16be").decode(bytes), guessed: false };
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), guessed: false };
  } catch {
    return { text: new TextDecoder("windows-1252").decode(bytes), guessed: true };
  }
}

type Bare = Block extends infer B ? (B extends Block ? Omit<B, "id" | "author"> : never) : never;
const numbered = (blocks: Bare[], key: string): Block[] =>
  blocks.map((b, i) => ({ ...b, id: `s${key}_${i}`, author: "source" }) as Block);

export const linesOf = (text: string): string[] => text.replace(/\r\n?/g, "\n").split("\n");

/** A block and the lines of the file that it was read from; `to` is not one of them. */
export interface Placed {
  block: Bare;
  from: number;
  to: number;
}

export function placedText(lines: string[]): Placed[] {
  const out: Placed[] = [];
  for (let from = 0; from < lines.length; from += 1) {
    if (!lines[from]!.trim()) continue;
    let to = from;
    while (lines[to]?.trim()) to += 1;
    out.push({ block: { type: "paragraph", runs: [{ text: lines.slice(from, to).join("\n").trimEnd() }] }, from, to });
    from = to;
  }
  return out;
}

export const readText = (text: string, key: string): Block[] => numbered(placedText(linesOf(text)).map(({ block }) => block), key);

/** Stands for each thing that is not bold or italic while those are read: a sign written `\*`, `code`, a link, `<u>`. */
const HELD = "\ue000";
export const OTHERS = /\\([\\`*_{}[\]()#+\-.!|<>~])|`([^`]+)`|!?\[([^[\]]*)\]\(([^()\s]*(?:\([^()\s]*\)[^()\s]*)*)(?:\s[^()]*)?\)|<\/?u>|\ue000/g;

function inline(text: string): TextRun[] {
  const held: string[] = [];
  const turns = new Set<number>();
  let opened = -1;
  const bare = text.replace(OTHERS, (all: string, sign?: string, code?: string, words?: string, link?: string) => {
    if (all === "<u>" && opened < 0) opened = held.length;
    if (all === "</u>" && opened >= 0) {
      turns.add(opened).add(held.length);
      opened = -1;
    }
    held.push(sign ?? code ?? (words === undefined ? all : link && link !== words ? `${words} (${link})` : words));
    return HELD;
  });
  let at = 0;
  let underline = false;
  // A mark may go on after a line break, so these are not line breaks while the marks are read.
  return joinRuns(fileRunsOf(bare.replace(/[\n\u2028\u2029]/g, "\v")).flatMap((run) => run.text.split(/(\ue000)/).map((part) => {
    if (part !== HELD) return { ...run, text: part.replace(/\v/g, "\n"), ...(underline ? { underline } : {}) };
    const turn = turns.has(at);
    if (turn) underline = !underline;
    const said = turn ? "" : held[at]!;
    at += 1;
    return { ...run, text: said, ...(underline ? { underline } : {}) };
  })));
}

const bareRow = (line: string): string => line.trim().replace(/^\||(?<!\\)\|$/g, "");
const tableRow = (line: string): string[] =>
  bareRow(line).split(/(?<!\\)\|/).map((c) => inline(c.trim().replace(/<br\s*\/?>/g, "\n")).map((r) => r.text).join(""));
/** « | --- | :-: | », under the titles of a table. */
const isRule = (line = ""): boolean => line.includes("-") && bareRow(line).split("|").every((c) => /^:?-+:?$/.test(c.trim()));

/** « --- » or « * * * »: a line across the page. */
function isBreak(line: string): boolean {
  const bare = line.replace(/\s/g, "");
  return bare.length > 2 && /^[-*_]/.test(bare) && bare === bare[0]!.repeat(bare.length);
}

/** The lines of a paragraph follow each other, unless one ends with two spaces or `\`. */
const flow = (lines: string[]): string =>
  lines.map((l, i) => (i === lines.length - 1 ? l : l.endsWith("\\") ? `${l.slice(0, -1)}\n` : l.endsWith("  ") ? `${l.trimEnd()}\n` : `${l} `)).join("");

export const readMarkdown = (text: string, key: string): Block[] => numbered(placedMarkdown(linesOf(text)).map(({ block }) => block), key);

export function placedMarkdown(lines: string[]): Placed[] {
  const out: Placed[] = [];
  let paragraph: string[] = [];
  let i = 0;
  const add = (block: Bare, from: number, to = i + 1) => out.push({ block, from, to });
  const close = () => {
    if (paragraph.length) add({ type: "paragraph", runs: inline(flow(paragraph)) }, i - paragraph.length, i);
    paragraph = [];
  };
  for (; i < lines.length; i += 1) {
    const from = i;
    const line = lines[i]!;
    const heading = /^#{1,6}(?=\s)/.exec(line)?.[0].length;
    const item = /^(\s*)([-*+]|\d+[.)])\s+/.exec(line);
    if (/^\s*```/.test(line)) {
      close();
      const code: string[] = [];
      for (i += 1; i < lines.length && !/^\s*```/.test(lines[i]); i += 1) code.push(lines[i]);
      if (code.length) add({ type: "paragraph", runs: [{ text: code.join("\n") }] }, from, Math.min(i + 1, lines.length));
    } else if (!line.trim() || isBreak(line)) close();
    else if (heading) {
      close();
      add({ type: "heading", level: Math.min(3, heading) as 1 | 2 | 3, runs: inline(line.slice(heading).trim().replace(/(^|\s)#+$/, "").trim()) }, from);
    } else if (item) {
      close();
      const indent = Math.min(8, Math.floor(item[1].replace(/\t/g, "    ").length / 2));
      add({ type: "list_item", ordered: /\d/.test(item[2]), indent, runs: inline(line.slice(item[0].length)) }, from);
    } else if (/^\s*>/.test(line)) {
      close();
      const quote = [line];
      while (/^\s*>/.test(lines[i + 1] ?? "")) quote.push(lines[++i]);
      add({ type: "quote", runs: inline(quote.map((q) => q.replace(/^\s*>\s?/, "").trimEnd()).join("\n")) }, from);
    } else if (line.includes("|") && isRule(lines[i + 1])) {
      close();
      const headers = tableRow(line);
      const rows: string[][] = [];
      for (i += 1; (lines[i + 1] ?? "").includes("|"); ) rows.push(tableRow(lines[++i]));
      add({ type: "table", headers, rows }, from);
    } else paragraph.push(line);
  }
  close();
  return out.filter(({ block }) => !("runs" in block) || block.runs.length > 0);
}

export const escapeMd = (text: string): string => text.replace(/([\\`*_[\]]|<(?=\/?u>))/g, "\\$1");

function mdRuns(runs: TextRun[]): string {
  return joinRuns(runs).map((r) => {
    const mark = `${r.bold ? "**" : ""}${r.italic ? "*" : ""}`;
    // Marks must touch the words, so the spaces go outside.
    const body = r.text.trim();
    if (!body) return r.text;
    const at = r.text.indexOf(body);
    const inner = r.underline ? `<u>${escapeMd(body)}</u>` : escapeMd(body);
    return `${r.text.slice(0, at)}${mark}${inner}${[...mark].reverse().join("")}${r.text.slice(at + body.length)}`;
  }).join("").replace(/\n/g, "  \n");
}

const mdTable = (headers: string[], rows: string[][]): string => {
  const cell = (t: string) => escapeMd(t).replace(/\|/g, "\\|").replace(/\n/g, "<br>");
  const line = (cells: string[]) => `| ${headers.map((_, i) => cell(cells[i] ?? "")).join(" | ")} |`;
  return [line(headers), `|${" --- |".repeat(headers.length)}`, ...rows.map(line)].join("\n");
};

type Way = (block: Block) => string;
const markdownOf = (blocks: Block[]): Way => {
  const numbers = listNumbers(blocks);
  return (b) => (b.type === "heading" ? `${"#".repeat(b.level)} ${mdRuns(b.runs)}`
    : b.type === "list_item" ? `${"   ".repeat(b.indent)}${b.ordered ? `${numbers.get(b.id)}.` : "-"} ${mdRuns(b.runs)}`
    : b.type === "quote" ? mdRuns(b.runs).split("\n").map((l) => `> ${l}`).join("\n")
    : b.type === "table" ? mdTable(b.headers, b.rows)
    : b.type === "image" ? `*${escapeMd(b.caption || b.alt)}*`
    : mdRuns(b.runs).replace(/^(\s*)([#>+-]|\d+[.)])(\s)/, "$1\\$2$3"));
};
const wordsOf = (blocks: Block[]): Way => {
  const numbers = listNumbers(blocks);
  return (b) => (b.type === "table" ? [b.headers, ...b.rows].map((r) => r.join("\t")).join("\n")
    : b.type === "image" ? `[${b.caption || b.alt}]`
    : `${b.type === "list_item" ? `${"   ".repeat(b.indent)}${b.ordered ? `${numbers.get(b.id)}.` : "•"} ` : ""}${b.runs.map((r) => r.text).join("")}`);
};
/** How each block is written in this format, in a file of its own. */
export const WAYS = { md: markdownOf, txt: wordsOf } as const;

/** The number of each item in a numbered list; it starts again after anything else. */
function listNumbers(blocks: Block[]): Map<string, number> {
  const numbers = new Map<string, number>();
  let counts: number[] = [];
  for (const b of blocks) {
    if (b.type !== "list_item") counts = [];
    else {
      counts.length = Math.min(counts.length, b.indent + 1);
      counts[b.indent] = b.ordered ? (counts[b.indent] ?? 0) + 1 : 0;
      numbers.set(b.id, counts[b.indent]);
    }
  }
  return numbers;
}

/** Items of a list follow each other; all the rest has an empty line between. */
export const between = (before: Block, next: Block): string => (next.type === "list_item" && before.type === "list_item" ? "\n" : "\n\n");
const writeAll = (blocks: Block[], write: Way): string => `${blocks.map((b, i) => (i ? between(blocks[i - 1]!, b) : "") + write(b)).join("")}\n`;
export const writeMarkdown = (blocks: Block[]): string => writeAll(blocks, markdownOf(blocks));
export const writeText = (blocks: Block[]): string => writeAll(blocks, wordsOf(blocks));

/** The separator that cuts the first lines most often: Excel in French writes « ; ». */
function separatorOf(text: string): string {
  const first = text.split(/\r?\n/, 5).join("\n").replace(/"[^"]*"/g, "");
  return [",", ";", "\t"].map((s) => [s, first.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
}

interface Field {
  text: string;
  quoted: boolean;
}

/** « x, "1,250.50" »: a space came before the quotes. Whether they go round the whole field, and close on its line. By hand: a pattern has no room for a field of megabytes. */
function closes(source: string, from: number, separator: string): boolean {
  let at = from + 1;
  for (; source[at] !== '"' || source[at + 1] === '"'; at += source[at] === '"' ? 2 : 1) if (at >= source.length || source[at] === "\n") return false;
  do at += 1; while (source[at] === " ");
  return at >= source.length || source[at] === "\n" || source[at] === separator;
}

function fieldsOf(text: string, separator: string): Field[][] {
  const rows: Field[][] = [];
  let row: Field[] = [];
  let cells = 0;
  let field = "";
  let quoted = false;
  let wasQuoted = false;
  /** Only spaces so far: kept beside the field, which may be megabytes long. */
  let blank = true;
  const endField = () => {
    row.push({ text: field, quoted: wasQuoted });
    if ((cells += 1) > MAX_CELLS || rows.length > MAX_LINES) throw new TooLarge();
    field = "";
    wasQuoted = false;
    blank = true;
  };
  const endRow = () => {
    endField();
    rows.push(row);
    row = [];
  };
  const source = text.replace(/\r\n?/g, "\n");
  for (let i = 0; i < source.length; i += 1) {
    const c = source[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (source[i + 1] === '"') field += source[++i];
      else quoted = false;
    } else if (c === '"' && blank && (field === "" || closes(source, i, separator))) {
      field = "";
      quoted = wasQuoted = true;
    } else if (c === separator) endField();
    else if (c === "\n") endRow();
    else {
      field += c;
      blank &&= c === " " || c === "\u00a0" || c === "\u202f";
    }
  }
  if (field || row.length) endRow();
  return rows;
}

const widthOf = (rows: unknown[][]): number => rows.reduce((most, row) => Math.max(most, row.length), 0);

const cellsOf = (fields: Field[][], separator: string): Cell[][] => {
  const rows = fields.map((row) => row.map(({ text, quoted }): Cell => ({ value: quoted ? text : csvValue(text, separator) })));
  readAmounts(rows);
  return rows;
};

export function readCsv(text: string, name: string, key: string): Sheet {
  const separator = separatorOf(text);
  return { id: `s${key}_0`, name, rows: cellsOf(fieldsOf(text, separator), separator), charts: [] };
}

const GROUP = "[ \\u00a0\\u202f]";
/**
 * How a column writes its amounts: « 9 600,00 » or « $9,600.00 ». `sign` is what only that language
 * writes: « 1,250 » is a thousand and more in English and a little over one in French.
 */
const AMOUNTS = {
  fr: { all: new RegExp(`^-?(?:0|[1-9]\\d{0,2}(?:${GROUP}?\\d{3})*)(?:,(?:\\d{2}|\\d{4,}))?(?:${GROUP}?\\$)?$`), sign: /,\d{2}(?:\D|$)|\d\s?\$$/ },
  en: { all: /^-?\$?(?:0|[1-9]\d{0,2}(?:,?\d{3})*)(?:\.\d+)?$/, sign: /,\d{3},|\.\d|^-?\$/ },
} as const;
type Written = keyof typeof AMOUNTS;

/**
 * A comma inside puts an amount in quotes, and it came as words. A whole column written the same way
 * is read as numbers. One that could be either language follows the others of the file, or stays words.
 */
function readAmounts(rows: Cell[][]): void {
  const width = widthOf(rows);
  const columns = Array.from({ length: width }, (_, c) => {
    const cells = rows.flatMap((r, i) => {
      const said = String(r[c]?.value ?? "").trim();
      // The first line is a title, unless it is an amount too: « 2025 » is a title, « 9 600,00 » is not.
      const title = i === 0 && (/^\d*$/.test(said) || !(AMOUNTS.fr.all.test(said) || AMOUNTS.en.all.test(said)));
      return said && !title ? [r[c]!] : [];
    });
    const words = cells.flatMap(({ value }) => (typeof value === "string" ? [value.trim()] : []));
    const can = (["fr", "en"] as const).filter((l) => words.length && words.every((w) => AMOUNTS[l].all.test(w)));
    return { cells, can, sure: can.find((l) => words.some((w) => AMOUNTS[l].sign.test(w))), grouped: words.some((w) => /,\d{3}/.test(w)) };
  });
  const spoken = new Set<Written>(columns.flatMap(({ sure }) => sure ?? []));
  for (const { cells, can, sure, grouped } of columns) {
    const style = sure ?? (grouped && spoken.size === 1 ? can.find((l) => spoken.has(l)) : undefined);
    if (style) for (const cell of cells) if (typeof cell.value === "string") Object.assign(cell, parseInput(cell.value, style));
  }
}

/** Numbers become numbers, except what only looks like one: a postal code, a file number « 007 ». */
function csvValue(field: string, separator: string): Cell["value"] {
  const text = field.trim();
  if (text === "") return null;
  const plain = separator === ";" ? text.replace(/[\s\u00a0\u202f](?=\d{3}(\D|$))/g, "").replace(",", ".") : text;
  return /^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(plain) ? Number(plain) : field;
}

interface Seen {
  row: number;
  text: string;
  value: number;
}
type Hand = (n: number, row: number) => string;

/** Without the noise of a calculation: 0.1 + 0.2 is 0.3. */
const clean = (n: number): number => Number(n.toPrecision(15));

/** How the numbers of a column were written, to write them again and to write new ones like them. */
function handOf(seen: Seen[], comma: boolean, separator: string): Hand {
  const byRow = new Map(seen.map((one) => [one.row, one]));
  const byValue = new Map(seen.map((one) => [one.value, one]));
  const all = seen.map(({ text }) => text);
  const mark = all.some((t) => /\.\d/.test(t)) || !comma ? "." : ",";
  const decimals = all.map((t) => (t.includes(mark) ? t.slice(t.indexOf(mark) + 1).replace(/\D/g, "").length : 0));
  const most = Math.max(0, ...decimals);
  const group = all.map((t) => /\d([ ,\u00a0\u202f])\d{3}(?!\d)/.exec(t)?.[1]).find((g) => g && g !== mark) ?? "";
  const before = all.some((t) => /^-?\$/.test(t)) ? "$" : "";
  const after = all.map((t) => /\s?\$$/.exec(t)?.[0]).find(Boolean) ?? "";
  // One or three decimals after a comma could be something else: these are written with one more.
  const doubtful = (digits: number) => mark === "," && (separator === "," || after !== "") && (digits === 1 || digits === 3);
  return (n, row) => {
    const was = byRow.get(row)?.value === n ? byRow.get(row) : byValue.get(n);
    const short = String(Math.abs(clean(n)));
    if (was || /e/.test(short)) return was?.text ?? String(n);
    const needed = short.split(".")[1]?.length ?? 0;
    const digits = needed === 0 && decimals.includes(0) ? 0 : Math.max(most, needed);
    const [whole = "", rest = ""] = short.split(".");
    const end = rest.padEnd(doubtful(digits) ? digits + 1 : digits, "0");
    return `${n < 0 ? "-" : ""}${before}${whole.replace(/\B(?=(?:\d{3})+$)/g, group)}${end ? mark + end : ""}${after}`;
  };
}

/** For each column, the hand of the file as it was opened. */
function handsOf(sheet: Sheet, width: number, fields: Field[][], separator: string): Hand[] {
  const cells = cellsOf(fields, separator);
  const columns: Seen[][] = [];
  fields.forEach((fieldsOfRow, row) => fieldsOfRow.forEach(({ text }, c) => {
    const { value } = cells[row]![c]!;
    if (typeof value === "number") (columns[c] ??= []).push({ row, text: text.trim(), value });
  }));
  const shows = (sign: RegExp) => columns.flat().some(({ text }) => sign.test(text));
  const comma = separator === ";" ? shows(/,/) || !shows(/\./) : shows(/,\d{2}(?!\d)/);
  const before = (fields[0] ?? []).map(({ text }) => text);
  const now = (sheet.rows[0] ?? []).map((cell) => String(cell?.value ?? ""));
  // A column that moved is known by its title, one with a new title by its place.
  const from = (c: number): number => (now[c] === before[c] || !now[c] ? c : before.includes(now[c]!) ? before.indexOf(now[c]!) : now.includes(before[c] ?? "") ? -1 : c);
  return Array.from({ length: width }, (_, c) => handOf(columns[from(c)] ?? [], comma, separator));
}

/** `original`: the file as it was opened. Its separator and the way it writes its numbers stay. */
export function writeCsv(sheet: Sheet, original?: string): Buffer {
  const width = widthOf(sheet.rows);
  const separator = original ? separatorOf(original) : ",";
  const hands = original ? handsOf(sheet, width, fieldsOf(original, separator), separator) : [];
  const said = (cell: Cell | undefined): Cell["value"] => cell?.error ?? cell?.value ?? "";
  const textOf = (value: Cell["value"], row: number, c: number): string => {
    if (typeof value === "number") return hands[c]?.(value, row) ?? String(clean(value));
    // Words that begin like a formula would run when the file is opened in a spreadsheet.
    return typeof value === "string" && /^[=@]/.test(value) ? `'${value}` : String(value);
  };
  const quote = (text: string): string => (text.includes(separator) || /["\n\r]|^\s|\s$/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);
  const write = (): string => sheet.rows.map((r, row) => Array.from({ length: width }, (_, c) => quote(textOf(said(r[c]), row, c))).join(separator)).join("\r\n");
  // A column of numbers that would not be read again as the same ones is written plainly.
  const again = original ? cellsOf(fieldsOf(write(), separator), separator) : [];
  hands.forEach((_, c) => {
    const column = sheet.rows.map((r) => said(r[c]));
    const same = column.every((value, row) => typeof value !== "number" || clean(Number(again[row]?.[c]?.value)) === clean(value));
    if (!same && !column.slice(1).some((value) => typeof value === "string" && value.trim())) delete hands[c];
  });
  // The mark at the start tells Excel that the accents are in UTF-8.
  return Buffer.from(`\ufeff${write()}\r\n`, "utf8");
}
