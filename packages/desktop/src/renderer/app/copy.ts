import { markdownToBlocks, runsText, type Block } from "@cocoon/shared";

const safe = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function runsHtml(block: Block): string {
  if (!("runs" in block)) return "";
  return block.runs.map((r) => {
    let html = safe(r.text).replace(/\n/g, "<br>");
    if (r.bold) html = `<b>${html}</b>`;
    if (r.italic) html = `<i>${html}</i>`;
    if (r.underline) html = `<u>${html}</u>`;
    return html;
  }).join("");
}

/** What goes in the clipboard: the words alone, as text and as rich text. */
export function bodyFor(blocks: readonly Block[]): { text: string; html: string } {
  const lines: string[] = [];
  const html: string[] = [];
  let list: "ol" | "ul" | null = null;
  let count = 0;
  const close = () => { if (list) html.push(`</${list}>`); list = null; };
  for (const block of blocks) {
    const item = block.type === "list_item";
    const tag = item ? (block.ordered ? "ol" : "ul") : null;
    if (tag !== list) { close(); if (tag) { html.push(`<${tag}>`); list = tag; count = 0; } }
    if (item) {
      count += 1;
      html.push(`<li>${runsHtml(block)}</li>`);
      const line = `${"  ".repeat(block.indent)}${block.ordered ? `${count}.` : "-"} ${runsText(block.runs)}`;
      if (count > 1) lines[lines.length - 1] += `\n${line}`;
      else lines.push(line);
    } else if (block.type === "table") {
      const rows = [block.headers, ...block.rows];
      lines.push(rows.map((r) => r.join("\t")).join("\n"));
      html.push(`<table>${rows.map((r, i) => `<tr>${r.map((c) => (i ? `<td>${safe(c)}</td>` : `<th>${safe(c)}</th>`)).join("")}</tr>`).join("")}</table>`);
    } else if (block.type === "image") {
      const words = block.caption || block.alt;
      if (words) { lines.push(words); html.push(`<p>${safe(words)}</p>`); }
    } else {
      const name = block.type === "heading" ? `h${block.level}` : block.type === "quote" ? "blockquote" : "p";
      lines.push(runsText(block.runs));
      html.push(`<${name}>${runsHtml(block) || "<br>"}</${name}>`);
    }
  }
  close();
  return { text: lines.join("\n\n"), html: html.join("") };
}

const MARKS = /[ \u00a0\u202f]?\[\d+(?:\s?[,;–-]\s?\d+)*\]/g;

/** An answer as one sends it: no stars, no « [1] » of a source. Without sources, « [1] » is a word like another. */
export function answerFor(text: string, cited: boolean): { text: string; html?: string } {
  const words = cited ? text.replace(MARKS, "") : text;
  // Code keeps its lines and its indents: it goes as it was written.
  return words.includes("```") ? { text: words } : bodyFor(markdownToBlocks(words, "cocoon"));
}

/** Refuses as the browser does: the caller says so. */
export async function toClipboard({ text, html }: { text: string; html?: string }): Promise<void> {
  if (!html || typeof ClipboardItem === "undefined" || !navigator.clipboard.write) return navigator.clipboard.writeText(text);
  const blob = (words: string, type: string) => new Blob([words], { type });
  await navigator.clipboard.write([new ClipboardItem({ "text/plain": blob(text, "text/plain"), "text/html": blob(html, "text/html") })]);
}
