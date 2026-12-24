import { newId, runsText } from "../workspace.js";
import type { Author, Block, DocContent, Sheet, Slide, TextRun } from "../workspace.js";
import type { LocaleCode } from "../types.js";
import { cellText, columnName } from "../formula.js";

/* ───────── Words with bold and italic ───────── */

type Style = Pick<TextRun, "bold" | "italic" | "underline">;

/** Marks without their pair stay as they were typed. A link keeps its words and its address. */
export function markdownToRuns(md: string): TextRun[] {
  const out: TextRun[] = [];
  inline(md.replace(/<br\s*\/?>/gi, "\n"), {}, out, 0);
  return out;
}

function add(out: TextRun[], text: string, style: Style): void {
  if (!text) return;
  const last = out[out.length - 1];
  if (last && !last.bold === !style.bold && !last.italic === !style.italic && !last.underline === !style.underline) last.text += text;
  else out.push({ text, ...style });
}

function inline(md: string, style: Style, out: TextRun[], depth: number): void {
  let plain = "";
  let i = 0;
  const flush = () => {
    add(out, plain, style);
    plain = "";
  };
  // A mark that has no pair after it has none further on either: without this, « **** … » would be read again and again.
  const unpaired = new Set<string>();
  while (i < md.length) {
    const ch = md[i]!;
    if (ch === "\\" && /[\\`*_{}[\]()#+\-.!|>~<]/.test(md[i + 1] ?? "")) {
      plain += md[i + 1];
      i += 2;
      continue;
    }
    if ((ch === "*" || ch === "_") && depth < 8) {
      let size = 1;
      while (size < 3 && md[i + size] === ch) size += 1;
      const mark = ch.repeat(size);
      const end = unpaired.has(mark) ? -1 : closing(md, i, mark);
      if (end > 0) {
        flush();
        inline(md.slice(i + size, end), { ...style, ...(size > 1 && { bold: true }), ...(size !== 2 && { italic: true }) }, out, depth + 1);
        i = end + size;
        continue;
      }
      if (/\S/.test(md[i + size] ?? " ")) unpaired.add(mark);
      plain += mark;
      i += size;
      continue;
    }
    if (ch === "`" || ch === "<" || ch === "[" || ch === "!") {
      const rest = md.slice(i, i + 4_000);
      const code = /^(`+)([^`]+)\1(?!`)/.exec(rest);
      const under = depth < 8 ? /^<u>([^<]*)<\/u>/i.exec(rest) : null;
      const link = /^!?\[([^[\]]*)\]\(\s*<?([^()\s<>]*(?:\([^()\s]*\)[^()\s<>]*)?)>?(?:\s+"[^"]*")?\s*\)/.exec(rest);
      if (code) plain += code[2];
      else if (under) {
        flush();
        inline(under[1]!, { ...style, underline: true }, out, depth + 1);
      } else if (link) {
        flush();
        inline(link[1]!, style, out, depth + 1);
        const url = link[2]!;
        if (ch === "[" && url && url !== link[1] && url !== `mailto:${link[1]}`) plain += ` (${url.replace(/^mailto:/, "")})`;
      }
      const taken = code ?? under ?? link;
      if (taken) {
        i += taken[0].length;
        continue;
      }
    }
    plain += ch;
    i += 1;
  }
  flush();
}

/** Where the mark opened at `start` closes, or -1. « _ » inside a word, as in a file name, is only a letter. */
function closing(md: string, start: number, mark: string): number {
  const letter = /[\p{L}\p{N}]/u;
  const from = start + mark.length;
  if (!/\S/.test(md[from] ?? " ")) return -1;
  if (mark[0] === "_" && letter.test(md[start - 1] ?? "")) return -1;
  for (let at = md.indexOf(mark, from + 1); at >= 0; at = md.indexOf(mark, at + 1)) {
    if (/\s/.test(md[at - 1]!) || md[at - 1] === "\\") continue;
    // A single star does not close on half of a double one.
    if (mark.length === 1 && (md[at + 1] === mark || md[at - 1] === mark)) {
      while (md[at + 1] === mark) at += 1;
      continue;
    }
    if (mark[0] === "_" && letter.test(md[at + mark.length] ?? "")) continue;
    while (md[at + mark.length] === mark[0] && mark.length > 1) at += 1;
    return at;
  }
  return -1;
}

/* ───────── Blocks ───────── */

const LIST = /^(\s*)(?:([-*+•‣◦–])|(\d{1,4}|[a-z])[.)])\s+(.*)$/;
const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

/** Reads what a small model writes: missing blank lines, « • » bullets, tables without their rule, a fence around it all. */
export function markdownToBlocks(md: string, author: Author): Block[] {
  const lines = unfence(md.replace(/\r\n?/g, "\n")).split("\n");
  const blocks: Block[] = [];
  const indents: number[] = [];
  /** The last block of words, while the next line can still continue it. */
  let open: Extract<Block, { runs: TextRun[] }> | null = null;
  let previous = "";
  const put = (block: Block) => {
    blocks.push(block);
    open = "runs" in block ? block : null;
  };
  const base = () => ({ id: newId("b"), author });

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i]!.replace(/\t/g, "    ");
    const line = raw.trim();
    const before = previous;
    previous = raw;
    if (line === "") {
      open = null;
      continue;
    }
    if (/^(?:[-*_]\s*){3,}$/.test(line) || /^```/.test(line)) {
      open = null;
      continue;
    }
    const current = open as Extract<Block, { runs: TextRun[] }> | null;
    if (/^={3,}$/.test(line)) {
      if (current?.type === "paragraph") blocks[blocks.length - 1] = { id: current.id, author, type: "heading", level: 1, runs: current.runs };
      open = null;
      continue;
    }
    const heading = /^(#{1,6})(?:\s+|(?=[^\s#\d]))(.+?)\s*#*$/.exec(line);
    // « #word » alone is a hashtag; « ##Word » is a title typed too fast.
    if (heading && (heading[1]!.length > 1 || /^#\s/.test(line))) {
      const title = heading[2]!.replace(/^\*\*(.+)\*\*$/, "$1");
      put({ ...base(), type: "heading", level: Math.min(3, heading[1]!.length) as 1 | 2 | 3, runs: markdownToRuns(title) });
      open = null;
      indents.length = 0;
      continue;
    }
    const table = readTable(lines, i);
    if (table) {
      put({ ...base(), type: "table", headers: table.headers, rows: table.rows });
      i = table.end - 1;
      previous = "";
      indents.length = 0;
      continue;
    }
    if (line.startsWith(">")) {
      const words = line.replace(/^(>\s?)+/, "").trim();
      if (!words) open = null;
      else if (current?.type === "quote") current.runs = join(current.runs, markdownToRuns(words));
      else put({ ...base(), type: "quote", runs: markdownToRuns(words) });
      continue;
    }
    const item = LIST.exec(raw);
    // « a. » counts as a list only inside one: « M. Roy » and « a. » in a sentence are words.
    if (item && (item[2] || /\d/.test(item[3]!) || indents.length > 0)) {
      const width = item[1]!.length;
      while (indents.length && width < indents[indents.length - 1]!) indents.pop();
      if (!indents.length || width >= indents[indents.length - 1]! + 2) indents.push(width);
      const words = item[4]!.replace(/^\[([ xX])\]\s+/, (_, x: string) => (x === " " ? "☐ " : "☑ "));
      put({ ...base(), type: "list_item", ordered: !item[2], indent: Math.min(8, indents.length - 1), runs: markdownToRuns(words) });
      continue;
    }
    if (current?.type === "list_item" && /^\s/.test(raw)) {
      current.runs = join(current.runs, markdownToRuns(line));
      continue;
    }
    // A long line was wrapped by the writer; a short one (an address, a signature) ends where it ends.
    if (current?.type === "paragraph" && before.length >= 60 && !/(?: {2}|\\)$/.test(before)) {
      current.runs = join(current.runs, markdownToRuns(line));
      continue;
    }
    if (!/^\s/.test(raw)) indents.length = 0;
    put({ ...base(), type: "paragraph", runs: markdownToRuns(line.replace(/\\$/, "")) });
  }
  return blocks;
}

function join(a: TextRun[], b: TextRun[]): TextRun[] {
  const out = a.map((run) => ({ ...run }));
  const last = out[out.length - 1];
  if (last) last.text += " ";
  for (const { text, ...style } of b) add(out, text, style);
  return out;
}

function unfence(md: string): string {
  const m = /^\s*```(?:markdown|md|text)?[ \t]*\n([\s\S]*?)\n?```\s*$/i.exec(md);
  return m && !m[1]!.includes("```") ? m[1]! : md;
}

function readTable(lines: string[], start: number): { headers: string[]; rows: string[][]; end: number } | null {
  const first = lines[start]!;
  if (!first.includes("|") || TABLE_RULE.test(first)) return null;
  const framed = (line: string | undefined) => line !== undefined && /^\s*\|.*\|\s*$/.test(line);
  const ruled = lines[start + 1] !== undefined && lines[start + 1]!.includes("-") && TABLE_RULE.test(lines[start + 1]!);
  if (!ruled && !(framed(first) && framed(lines[start + 1]))) return null;
  const rows: string[][] = [];
  let end = start + (ruled ? 2 : 1);
  for (; end < lines.length && lines[end]!.trim() !== "" && lines[end]!.includes("|"); end += 1) {
    if (!TABLE_RULE.test(lines[end]!)) rows.push(splitRow(lines[end]!));
  }
  const headers = splitRow(first);
  const width = rows.reduce((w, row) => Math.max(w, row.length), headers.length);
  const fill = (row: string[]) => [...row, ...Array<string>(width - row.length).fill("")];
  return { headers: fill(headers), rows: rows.map(fill), end };
}

function splitRow(line: string): string[] {
  const inside = line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "");
  return inside.split(/(?<!\\)\|/).map((cell) => runsText(markdownToRuns(cell.trim())));
}

/* ───────── Writing ───────── */

function escapeText(text: string): string {
  return text.replace(/\\(?=[\\`*_{}[\]()#+\-.!|>~<])|[*`]|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])|\[(?=[^\]]*\]\()|<(?=\/?(?:u|br)\b)/giu, "\\$&");
}

function runsToMarkdown(runs: readonly TextRun[]): string {
  let out = "";
  for (const run of runs) {
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(run.text)!;
    const mark = `${run.bold ? "**" : ""}${run.italic ? "*" : ""}`;
    let core = escapeText(m[2]!);
    if (core && run.underline) core = `<u>${core}</u>`;
    out += m[1]! + (core ? mark + core + [...mark].reverse().join("") : "") + m[3]!;
  }
  return out.replace(/\n/g, "<br>");
}

/** At the start of a line these would make a list, a title or a quote. */
function escapeStart(line: string): string {
  return line.replace(/^(\s*)([-+•‣◦–>#=]|\|)/, "$1\\$2").replace(/^(\s*\d{1,4})([.)]\s)/, "$1\\$2");
}

function tableToMarkdown(headers: string[], rows: string[][]): string {
  const width = Math.max(1, headers.length, ...rows.map((row) => row.length));
  const line = (row: string[]) =>
    `| ${Array.from({ length: width }, (_, i) => escapeText(row[i] ?? "").replace(/\|/g, "\\|").replace(/\n/g, "<br>")).join(" | ")} |`;
  return [line(headers), `|${" --- |".repeat(width)}`, ...rows.map(line)].join("\n");
}

export function blocksToMarkdown(blocks: readonly Block[]): string {
  let out = "";
  const counts: number[] = [];
  blocks.forEach((block, i) => {
    const inList = block.type === "list_item" && blocks[i - 1]?.type === "list_item";
    if (!inList) counts.length = 0;
    if (i > 0) out += inList ? "\n" : "\n\n";
    switch (block.type) {
      case "heading": out += `${"#".repeat(block.level)} ${runsToMarkdown(block.runs)}`; break;
      case "paragraph": out += escapeStart(runsToMarkdown(block.runs)); break;
      case "quote": out += `> ${runsToMarkdown(block.runs)}`; break;
      case "table": out += tableToMarkdown(block.headers, block.rows); break;
      case "image": out += `![${escapeText(block.caption || block.alt)}](${block.assetId})`; break;
      case "list_item": {
        counts.length = Math.min(counts.length, block.indent + 1);
        const n = (counts[block.indent] ?? 0) + 1;
        for (let level = counts.length; level < block.indent; level += 1) counts[level] = 0;
        counts[block.indent] = block.ordered ? n : 0;
        out += `${"    ".repeat(block.indent)}${block.ordered ? `${n}.` : "-"} ${runsToMarkdown(block.runs)}`;
      }
    }
  });
  return out;
}

/** The words of a slide, one line each, notes last. */
export function slideText(slide: Slide): string {
  const table = slide.table ? [slide.table.headers, ...slide.table.rows].map((row) => row.join(" | ")) : [];
  const chart = slide.chart ? slide.chart.series.map((s) => `${s.name}: ${s.values.map((v, i) => `${slide.chart!.labels[i] ?? ""} ${v}`.trim()).join(", ")}`) : [];
  return [slide.title, ...slide.bullets, ...(slide.bulletsRight ?? []), ...table, ...chart, slide.notes].filter(Boolean).join("\n");
}

function slideToMarkdown(slide: Slide): string {
  const parts = [`## ${escapeText(slide.title)}`];
  for (const list of [slide.bullets, slide.bulletsRight ?? []]) {
    if (list.length) parts.push(list.map((b) => `- ${escapeText(b).replace(/\n/g, "<br>")}`).join("\n"));
  }
  if (slide.table) parts.push(tableToMarkdown(slide.table.headers, slide.table.rows));
  if (slide.chart) {
    const { labels, series } = slide.chart;
    parts.push(tableToMarkdown(["", ...series.map((s) => s.name)], labels.map((label, i) => [label, ...series.map((s) => String(s.values[i] ?? ""))])));
  }
  if (slide.notes) parts.push(slide.notes.split("\n").map((l) => `> ${escapeText(l)}`).join("\n"));
  return parts.join("\n\n");
}

function sheetToMarkdown(sheet: Sheet, locale: LocaleCode, coordinates: boolean): string {
  const title = `## ${escapeText(sheet.name)}`;
  const width = sheet.rows.reduce((w, row) => Math.max(w, row.length), 0);
  if (width === 0) return title;
  const cells = sheet.rows.map((row) => Array.from({ length: width }, (_, col) => cellText(row[col], locale)));
  if (!coordinates) return `${title}\n\n${tableToMarkdown(cells[0]!, cells.slice(1))}`;
  const shown = cells.map((row, r) => [
    String(r + 1),
    ...row.map((value, c) => {
      const formula = sheet.rows[r]![c]?.formula;
      return formula ? `${value} (${formula})` : value;
    }),
  ]);
  return `${title}\n\n${tableToMarkdown(["", ...Array.from({ length: width }, (_, c) => columnName(c))], shown)}`;
}

export interface MarkdownOptions {
  /** How numbers are written, and the words before « To » and « Subject ». */
  locale?: LocaleCode;
  /** Sheets with the letters of columns, the numbers of rows and the formulas, for a reader that must name cells. */
  coordinates?: boolean;
}

export function contentToMarkdown(content: DocContent, options: MarkdownOptions = {}): string {
  const { locale = "en", coordinates = false } = options;
  switch (content.kind) {
    case "text": return blocksToMarkdown(content.blocks);
    case "sheet": return content.sheets.map((s) => sheetToMarkdown(s, locale, coordinates)).join("\n\n");
    case "slides": return content.slides.map(slideToMarkdown).join("\n\n");
    case "source": return content.pages.map((page) => page.text).join("\n\n");
    case "email": {
      const { to, cc, subject, blocks } = content.email;
      const label = locale === "fr" ? { to: "À :", cc: "Cc :", subject: "Objet :" } : { to: "To:", cc: "Cc:", subject: "Subject:" };
      const head = [
        ...(to.length ? [`**${label.to}** ${escapeText(to.join(", "))}`] : []),
        ...(cc.length ? [`**${label.cc}** ${escapeText(cc.join(", "))}`] : []),
        ...(subject ? [`**${label.subject}** ${escapeText(subject)}`] : []),
      ];
      return [...head, ...(blocks.length ? [blocksToMarkdown(blocks)] : [])].join("\n\n");
    }
  }
}
