import { newId, type Block, type TextRun } from "@cocoon/shared";
import { marksOf } from "./dom.js";
import { MAX_INDENT, tidy } from "./model.js";

/** What comes in is read as words and styles, block by block. No tag, no style and no link of it goes on the page. */
const SKIP = new Set(["SCRIPT", "STYLE", "HEAD", "META", "TITLE", "LINK", "NOSCRIPT", "TEMPLATE", "SVG", "IFRAME", "OBJECT", "BUTTON", "SELECT", "TEXTAREA", "INPUT"]);
const BLOCKS = new Set(["P", "DIV", "H1", "H2", "H3", "H4", "H5", "H6", "LI", "UL", "OL", "BLOCKQUOTE", "TABLE", "SECTION", "ARTICLE", "HEADER", "FOOTER", "MAIN", "ASIDE", "PRE", "HR", "FIGURE", "FIGCAPTION", "DL", "DT", "DD", "ADDRESS", "BODY"]);
const MOST_BLOCKS = 5000;

type Line = { type: "paragraph" | "quote" } | { type: "heading"; level: 1 | 2 | 3 } | { type: "list_item"; ordered: boolean; indent: number };

const clean = (text: string) => text.replace(/[\u200b\ufeff\u00ad]/g, "").replace(/[ \t\r\n\f]+/g, " ");

export function htmlToBlocks(html: string): Block[] {
  const page = new DOMParser().parseFromString(html, "text/html");
  const out: Block[] = [];
  let runs: TextRun[] = [];
  let line: Line = { type: "paragraph" };

  const close = () => {
    const own = trim(runs);
    runs = [];
    if (own.length && out.length < MOST_BLOCKS) out.push({ id: newId("b"), ...line, runs: own, author: "user" } as Block);
  };
  const open = (next: Line, inside: () => void) => {
    close();
    const was = line;
    line = next;
    inside();
    close();
    line = was;
  };

  const walk = (node: Node, marks: Omit<TextRun, "text">, keep: boolean) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = keep ? (node.nodeValue ?? "") : clean(node.nodeValue ?? "");
      if (text) runs.push({ text, ...marks });
      return;
    }
    if (!(node instanceof HTMLElement) || SKIP.has(node.tagName.toUpperCase())) return;
    const style = node.getAttribute("style") ?? "";
    // Word writes the bullet of a list as text, and its hidden notes.
    if (/mso-list:\s*ignore/i.test(style) || /display:\s*none|mso-hide:\s*all/i.test(style)) return;
    const tag = node.tagName;
    if (tag === "BR") { runs.push({ text: "\n", ...marks }); return; }
    if (tag === "TABLE") {
      close();
      const table = readTable(node);
      if (table) out.push(table);
      return;
    }
    const own = { ...marks, ...marksOf(node) };
    const inside = () => node.childNodes.forEach((child) => walk(child, own, keep || tag === "PRE"));
    const heading = /^H([1-6])$/.exec(tag);
    if (heading) {
      // Bold is the look of a heading, not a choice of its words.
      open({ type: "heading", level: Math.min(3, Number(heading[1])) as 1 | 2 | 3 }, () => { inside(); runs = runs.map(({ bold: _bold, ...run }) => run); });
    } else if (tag === "LI") open(listLine(node), inside);
    else if (tag === "P" && /mso-list:\s*l\d/i.test(style)) open(wordList(node, style), inside);
    else if (tag === "BLOCKQUOTE") open({ type: "quote" }, inside);
    else if (BLOCKS.has(tag)) open(tag === "UL" || tag === "OL" ? { type: "paragraph" } : line, inside);
    else inside();
  };
  // Google Docs wraps everything in a <b style="font-weight:normal">: `marksOf` reads the style first.
  page.body.childNodes.forEach((node) => walk(node, {}, false));
  close();
  return out;
}

function trim(runs: TextRun[]): TextRun[] {
  const own = tidy(runs);
  for (let i = 1; i < own.length; i += 1) if (/\s$/.test(own[i - 1].text)) own[i].text = own[i].text.replace(/^ +/, "");
  if (own[0]) own[0].text = own[0].text.trimStart();
  if (own.length) own[own.length - 1].text = own[own.length - 1].text.trimEnd();
  return tidy(own);
}

function listLine(li: HTMLElement): Line {
  let indent = -1;
  for (let at: Element | null = li.parentElement; at; at = at.parentElement) if (at.tagName === "UL" || at.tagName === "OL") indent += 1;
  const level = Number(li.getAttribute("aria-level"));
  if (indent <= 0 && level > 1) indent = level - 1;
  return { type: "list_item", ordered: li.parentElement?.tagName === "OL", indent: Math.min(MAX_INDENT, Math.max(0, indent)) };
}

function wordList(p: HTMLElement, style: string): Line {
  const level = Number(/level(\d+)/i.exec(style)?.[1] ?? 1);
  const mark = [...p.querySelectorAll("[style]")].find((el) => /mso-list:\s*ignore/i.test(el.getAttribute("style") ?? ""))?.textContent ?? "";
  return { type: "list_item", ordered: /^[\s(]*(\d+|[a-z]{1,4})[.)]/i.test(mark), indent: Math.min(MAX_INDENT, level - 1) };
}

function readTable(table: HTMLElement): Block | null {
  const rows = [...table.querySelectorAll("tr")]
    .filter((tr) => tr.closest("table") === table)
    .map((tr) => [...tr.children].filter((c) => /^T[DH]$/.test(c.tagName)).map((c) => clean(c.textContent ?? "").trim()));
  const width = Math.max(0, ...rows.map((r) => r.length));
  if (!width) return null;
  const full = rows.map((r) => [...r, ...Array<string>(width - r.length).fill("")]);
  return { id: newId("b"), type: "table", headers: full[0], rows: full.slice(1), author: "user" };
}

/** Plain text: a line is a paragraph, « - » and « 1. » are lists. */
export function textToBlocks(text: string): Block[] {
  return text.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n").slice(0, MOST_BLOCKS).filter((l, _, all) => all.length === 1 || l.trim()).map((raw): Block => {
    const base = { id: newId("b"), author: "user" as const };
    const item = /^(\s*)(?:([-*•])|(\d{1,3})[.)])\s+(.*)$/.exec(raw);
    if (item) return { ...base, type: "list_item", ordered: !!item[3], indent: Math.min(MAX_INDENT, Math.floor(item[1].replace(/\t/g, "  ").length / 2)), runs: tidy([{ text: item[4] }]) };
    const heading = /^(#{1,3})\s+(.*)$/.exec(raw);
    if (heading) return { ...base, type: "heading", level: heading[1].length as 1 | 2 | 3, runs: tidy([{ text: heading[2] }]) };
    return { ...base, type: "paragraph", runs: tidy([{ text: raw }]) };
  });
}

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function runsHtml(runs: TextRun[]): string {
  return runs.map((run) => {
    let html = escape(run.text).replace(/\n/g, "<br>");
    if (run.bold) html = `<strong>${html}</strong>`;
    if (run.italic) html = `<em>${html}</em>`;
    return run.underline ? `<u>${html}</u>` : html;
  }).join("");
}

export function blocksToHtml(blocks: Block[]): string {
  let html = "";
  const open: string[] = [];
  const closeTo = (depth: number) => { while (open.length > depth) html += `</${open.pop()}>`; };
  for (const block of blocks) {
    if (block.type === "list_item") {
      const tag = block.ordered ? "ol" : "ul";
      closeTo(block.indent + 1);
      if (open.length === block.indent + 1 && open[block.indent] !== tag) closeTo(block.indent);
      while (open.length < block.indent + 1) { open.push(tag); html += `<${tag}>`; }
      html += `<li>${runsHtml(block.runs)}</li>`;
      continue;
    }
    closeTo(0);
    if (block.type === "heading") html += `<h${block.level}>${runsHtml(block.runs)}</h${block.level}>`;
    else if (block.type === "quote") html += `<blockquote>${runsHtml(block.runs)}</blockquote>`;
    else if (block.type === "paragraph") html += `<p>${runsHtml(block.runs)}</p>`;
    else if (block.type === "table") {
      const row = (cells: string[], tag: string) => `<tr>${cells.map((c) => `<${tag}>${escape(c)}</${tag}>`).join("")}</tr>`;
      html += `<table>${row(block.headers, "th")}${block.rows.map((r) => row(r, "td")).join("")}</table>`;
    } else html += `<p>${escape(block.caption || block.alt)}</p>`;
  }
  closeTo(0);
  // One line alone goes in the line where it is put, not under it.
  const only = blocks[0];
  return blocks.length === 1 && only.type === "paragraph" ? runsHtml(only.runs) : html;
}

