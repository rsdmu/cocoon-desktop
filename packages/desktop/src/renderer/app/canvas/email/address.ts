import type { Block, Connector, EmailContent } from "@cocoon/shared";
import { runsText } from "@cocoon/shared";

const ADDRESS = /^[^\s@<>(),;:"[\]\\]+@[^\s@<>(),;:"[\]\\.]+(\.[^\s@<>(),;:"[\]\\.]+)+$/;

export const addressOf = (entry: string): string => (/<([^<>]*)>\s*$/.exec(entry)?.[1] ?? entry).trim();
export const nameOf = (entry: string): string => {
  const name = /^(.*?)<[^<>]*>\s*$/.exec(entry)?.[1].trim().replace(/^"(.*)"$/, "$1");
  return name || addressOf(entry);
};
export const isAddress = (entry: string): boolean => {
  const address = addressOf(entry);
  return address.length <= 254 && ADDRESS.test(address) && !/[\r\n]/.test(entry);
};

/** Cuts « Anne <a@x.ca>; "Roy, Luc" <l@x.ca>, m@x.ca » where a person means it, not inside quotes. */
export function splitAddresses(text: string): string[] {
  const parts: string[] = [];
  let part = "";
  let quoted = false;
  let angled = false;
  for (const c of text) {
    if (c === '"') quoted = !quoted;
    if (!quoted && c === "<") angled = true;
    if (c === ">") angled = false;
    if (/[\r\n\t]/.test(c) || (!quoted && !angled && (c === "," || c === ";"))) {
      parts.push(part);
      part = "";
      quoted = angled = false;
    } else part += c;
  }
  parts.push(part);
  // « a@x.ca b@x.ca »: only spaces between whole addresses.
  return parts.map((p) => p.trim()).filter(Boolean).flatMap((p) => (p.includes(" ") && p.split(/\s+/).every(isAddress) ? p.split(/\s+/) : [p]));
}

export function addAddresses(list: readonly string[], text: string): { list: string[]; added: string[]; wrong: string[]; twice: string[] } {
  const next = [...list];
  const added: string[] = [], wrong: string[] = [], twice: string[] = [];
  for (const entry of splitAddresses(text)) {
    if (!isAddress(entry)) wrong.push(entry);
    else if (next.some((one) => addressOf(one).toLowerCase() === addressOf(entry).toLowerCase())) twice.push(entry);
    else {
      next.push(entry);
      added.push(entry);
    }
  }
  return { list: next, added, wrong, twice };
}

/** The account that may send, if one is signed in and sending is allowed. */
export function senderOf(connectors: readonly Connector[]): Connector | null {
  return connectors.find((c) => c.state === "on" && !c.readOnly && c.capabilities.some((one) => one.access === "write" && one.enabled && /mail|send/i.test(one.id))) ?? null;
}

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

/** What goes in the clipboard: the message alone, as text and as rich text. */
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

export const hasWords = (email: EmailContent): boolean => bodyFor(email.blocks).text.trim() !== "";
