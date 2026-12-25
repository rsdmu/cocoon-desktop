import { newId, type Author, type Block, type TextRun } from "@cocoon/shared";

/** The small Markdown a small model writes, as blocks. Unknown marks stay plain words. */
export function runsOf(text: string): TextRun[] {
  const runs: TextRun[] = [];
  const pattern = /(\*\*\*|___)(?=\S)(.+?)(?<=\S)\1|(\*\*|__)(?=\S)(.+?)(?<=\S)\3|(?<![\w*])([*_])(?=\S)([^*_]+?)(?<=\S)\5(?![\w*])/g;
  let at = 0;
  for (const m of text.matchAll(pattern)) {
    if (m.index > at) runs.push({ text: text.slice(at, m.index) });
    if (m[2]) runs.push({ text: m[2], bold: true, italic: true });
    else if (m[4]) runs.push({ text: m[4], bold: true });
    else if (m[6]) runs.push({ text: m[6], italic: true });
    at = m.index + m[0].length;
  }
  if (at < text.length || !runs.length) runs.push({ text: text.slice(at) });
  return runs;
}

export const stripMarks = (text: string): string => runsOf(text).map((r) => r.text).join("");

const isRow = (line: string): boolean => /^\s*\|.*\|\s*$/.test(line);
const isRule = (line: string): boolean => /^\s*\|?[\s:|-]*-{2,}[\s:|-]*\|?\s*$/.test(line) && line.includes("|");
export const cellsOf = (line: string): string[] =>
  line.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((c) => stripMarks(c.replace(/\\\|/g, "|").trim()));

function lineBlock(line: string, author: Author): Block {
  const id = newId("b");
  let m = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*$/.exec(line);
  if (m) return { id, type: "heading", level: Math.min(3, m[1]!.length) as 1 | 2 | 3, runs: runsOf(stripMarks(m[2]!)), author };
  m = /^(\s*)(?:[-*•–]|(\d{1,3})[.)])\s+(.*)$/.exec(line);
  if (m) return { id, type: "list_item", ordered: Boolean(m[2]), indent: Math.min(4, Math.floor(m[1]!.length / 2)), runs: runsOf(m[3]!), author };
  m = /^\s*>\s?(.*)$/.exec(line);
  if (m) return { id, type: "quote", runs: runsOf(m[1]!), author };
  return { id, type: "paragraph", runs: runsOf(line.trim()), author };
}

/** Reads Markdown as it arrives and gives each block once, when it is complete. */
export class MarkdownReader {
  private line = "";
  private paragraph: string[] = [];
  private table: string[] = [];

  constructor(private readonly author: Author = "cocoon") {}

  push(text: string): Block[] {
    const out: Block[] = [];
    this.line += text;
    for (let at = this.line.indexOf("\n"); at >= 0; at = this.line.indexOf("\n")) {
      const line = this.line.slice(0, at);
      this.line = this.line.slice(at + 1);
      out.push(...this.take(line.replace(/\r$/, "")));
    }
    return out;
  }

  end(): Block[] {
    const rest = this.line;
    this.line = "";
    return [...(rest.trim() ? this.take(rest) : []), ...this.flush()];
  }

  private take(line: string): Block[] {
    if (isRow(line)) {
      const out = this.paragraph.length ? this.flush() : [];
      this.table.push(line);
      return out;
    }
    if (!line.trim()) return this.flush();
    if (/^\s*(?:-{3,}|\*{3,}|_{3,}|```.*)\s*$/.test(line)) return this.flush();
    if (/^\s{0,3}#{1,6}\s|^\s*(?:[-*•–]|\d{1,3}[.)])\s+|^\s*>/.test(line)) return [...this.flush(), lineBlock(line, this.author)];
    const out = this.table.length ? this.flush() : [];
    this.paragraph.push(line.trim());
    // An address, a greeting, a signature: short lines are lines, not one wrapped sentence.
    if (line.trim().length < 60 || / {2}$/.test(line)) out.push(...this.flush());
    return out;
  }

  private flush(): Block[] {
    const out: Block[] = [];
    if (this.table.length) {
      const rows = this.table.filter((l) => !isRule(l)).map(cellsOf);
      if (rows.length) out.push({ id: newId("b"), type: "table", headers: rows[0]!, rows: rows.slice(1), author: this.author });
      this.table = [];
    }
    if (this.paragraph.length) {
      out.push(lineBlock(this.paragraph.join(" "), this.author));
      this.paragraph = [];
    }
    return out;
  }
}

export function blocksOf(text: string, author: Author = "cocoon"): Block[] {
  const reader = new MarkdownReader(author);
  return [...reader.push(text), ...reader.end()];
}

/** Changes the words from `start` to `end` and keeps the look of what stands around. */
export function replaceRange(runs: TextRun[], start: number, end: number, text: string): TextRun[] {
  const out: TextRun[] = [];
  let at = 0;
  let placed = false;
  for (const run of runs) {
    const from = at;
    at += run.text.length;
    if (from < start) out.push({ ...run, text: run.text.slice(0, start - from) });
    if (!placed && at > start) {
      out.push({ ...run, text });
      placed = true;
    }
    if (at > end) out.push({ ...run, text: run.text.slice(Math.max(0, end - from)) });
  }
  if (!placed) out.push({ text });
  return out.filter((r) => r.text);
}
