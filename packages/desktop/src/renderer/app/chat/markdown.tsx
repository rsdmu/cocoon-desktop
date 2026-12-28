import { createContext, Fragment, use, type ReactNode, type Ref } from "react";
import { MARK } from "./copied.js";

/**
 * A small Markdown for the answers: paragraphs, headings, lists, quotes, code, tables, bold,
 * italic and https links. It makes React elements and never HTML; what it does not know stays
 * text. An image is only its words, so that an answer can never make the page fetch anything.
 */
type Align = "left" | "center" | "right" | undefined;
interface ListItem { text: string; children: ListNode[] }
interface ListNode { type: "list"; ordered: boolean; start: number; items: ListItem[] }
type Node =
  | { type: "p" | "heading"; text: string }
  | { type: "quote"; nodes: Node[] }
  | { type: "code"; text: string }
  | { type: "line" }
  | { type: "table"; head: string[]; align: Align[]; rows: string[][] }
  | ListNode;

const FENCE = /^ {0,3}(```+|~~~+)/;
const HEADING = /^ {0,3}#{1,6}\s+(.+?)\s*#*\s*$/;
const ITEM = /^(\s*)([-*+•]|\d{1,9}[.)])\s+(.*)$/;
const RULE = /^ {0,3}([-*_])(\s*\1){2,}\s*$/;
const QUOTE = /^ {0,3}>\s?/;
const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const MAX_DEPTH = 6;

function cells(line: string): string[] {
  const inner = line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "");
  return inner.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, "|"));
}

function alignOf(cell: string): Align {
  if (!cell.endsWith(":")) return undefined;
  return cell.startsWith(":") ? "center" : "right";
}

const startsBlock = (line: string) =>
  FENCE.test(line) || HEADING.test(line) || ITEM.test(line) || RULE.test(line) || QUOTE.test(line);

function readList(lines: string[], from: number, depth: number): [ListNode, number] {
  const first = ITEM.exec(lines[from])!;
  const indent = first[1].length;
  const ordered = /\d/.test(first[2]);
  const list: ListNode = { type: "list", ordered, start: ordered ? parseInt(first[2], 10) : 1, items: [] };
  let at = from;
  while (at < lines.length) {
    const line = lines[at];
    if (!line.trim()) {
      // A blank line between two items does not end the list.
      const next = ITEM.exec(lines[at + 1] ?? "");
      if (!next || next[1].length < indent) break;
      at += 1;
      continue;
    }
    const item = ITEM.exec(line);
    const last = list.items.at(-1);
    if (!item) {
      if (!last || startsBlock(line)) break;
      last.text += `\n${line.trim()}`;
      at += 1;
    } else if (item[1].length > indent + 1 && last && depth < MAX_DEPTH) {
      const [child, next] = readList(lines, at, depth + 1);
      last.children.push(child);
      at = next;
    } else if (item[1].length < indent || /\d/.test(item[2]) !== ordered) {
      break;
    } else {
      list.items.push({ text: item[3], children: [] });
      at += 1;
    }
  }
  return [list, at];
}

/** `open`: the words still come, so a table is one from its first line and never jumps. */
function readBlocks(source: string, open: boolean, depth = 0): Node[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const nodes: Node[] = [];
  let at = 0;
  while (at < lines.length) {
    const line = lines[at];
    if (!line.trim()) {
      at += 1;
      continue;
    }
    const fence = FENCE.exec(line);
    if (fence) {
      const end = lines.findIndex((l, i) => i > at && l.trim().startsWith(fence[1]));
      const stop = end < 0 ? lines.length : end;
      nodes.push({ type: "code", text: lines.slice(at + 1, stop).join("\n") });
      at = stop + 1;
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      nodes.push({ type: "heading", text: heading[1] });
      at += 1;
      continue;
    }
    if (RULE.test(line)) {
      nodes.push({ type: "line" });
      at += 1;
      continue;
    }
    if (QUOTE.test(line) && depth < MAX_DEPTH) {
      const start = at;
      while (at < lines.length && QUOTE.test(lines[at])) at += 1;
      const inner = lines.slice(start, at).map((l) => l.replace(QUOTE, "")).join("\n");
      nodes.push({ type: "quote", nodes: readBlocks(inner, open, depth + 1) });
      continue;
    }
    if (ITEM.test(line)) {
      const [list, next] = readList(lines, at, 0);
      nodes.push(list);
      at = next;
      continue;
    }
    const rule = lines[at + 1];
    const coming = open && at >= lines.length - 2 && line.trimStart().startsWith("|") && /^[\s|:-]*$/.test(rule ?? "");
    if (line.includes("|") && ((rule?.includes("-") && TABLE_RULE.test(rule)) || coming)) {
      const head = cells(line);
      const align = rule ? cells(rule).map(alignOf) : [];
      const rows: string[][] = [];
      at += 2;
      while (at < lines.length && lines[at].trim() && lines[at].includes("|")) {
        const row = cells(lines[at]);
        rows.push(head.map((_, i) => row[i] ?? ""));
        at += 1;
      }
      nodes.push({ type: "table", head, align, rows });
      continue;
    }
    const start = at;
    at += 1;
    while (at < lines.length && lines[at].trim() && !startsBlock(lines[at])) at += 1;
    nodes.push({ type: "p", text: lines.slice(start, at).join("\n") });
  }
  return nodes;
}

/** Only https, and never an address that hides its host behind a name (`https://bank.com@other`). */
export function safeLink(address: string): URL | null {
  try {
    const url = new URL(address);
    return url.protocol === "https:" && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

function Link({ address, children }: { address: string; children: ReactNode }) {
  const url = safeLink(address);
  if (!url) return <>{children}</>;
  const said = typeof children === "string" ? children : "";
  return (
    <>
      <a href={url.href} target="_blank" rel="noopener noreferrer nofollow">{children}</a>
      {/* The words of a link can lie: the host stands beside them. */}
      {!said.includes(url.host) && <span className="ch-md-host"> ({url.host})</span>}
    </>
  );
}

/** `moments`: what stands in the place of the mark, by its source: the second where it was said. */
interface Marks { count: number; moments?: Array<ReactNode | undefined> }
const Sources = createContext<Marks>({ count: 0 });
/** « [1] », when there is a first source. Any other number in brackets is a word of the answer. */
function Mark({ words }: { words: string }) {
  const { count, moments } = use(Sources);
  const moment = moments?.[Number(/\[(\d+)\]/.exec(words)?.[1]) - 1];
  if (moment) return <span className={MARK}> {moment}</span>;
  return words.match(/\d+/g)!.every((n) => Number(n) >= 1 && Number(n) <= count) ? <span className={MARK}>{words}</span> : words;
}

const SPECIAL = /[\\`*_[!]|https:\/\//g;
const isWord = (c: string | undefined) => c !== undefined && /[\p{L}\p{N}]/u.test(c);

function closing(text: string, mark: string, from: number): number {
  let at = text.indexOf(mark, from);
  while (at >= 0) {
    const inWord = mark[0] === "_" && isWord(text[at + mark.length]);
    const longer = mark.length === 1 && (text[at + 1] === mark || text[at - 1] === mark);
    if (at > from && !/\s/.test(text[at - 1]) && !inWord && !longer) return at;
    at = text.indexOf(mark, at + (longer ? 2 : 1));
  }
  return -1;
}

function inline(text: string, open: boolean, depth = 0): ReactNode[] {
  const out: ReactNode[] = [];
  let plain = "";
  let at = 0;
  // A mark that nothing closes from here is not looked for again: the time stays in line with the text.
  const alone = new Set<string>();
  const put = (node: ReactNode) => {
    if (plain) out.push(plain);
    plain = "";
    out.push(<Fragment key={out.length}>{node}</Fragment>);
  };
  while (at < text.length) {
    SPECIAL.lastIndex = at;
    const next = SPECIAL.exec(text);
    if (!next || depth > MAX_DEPTH) {
      plain += text.slice(at);
      break;
    }
    plain += text.slice(at, next.index);
    at = next.index;
    const c = text[at];
    if (c === "\\" && /[\\`*_[\]()#+\-.!|>~]/.test(text[at + 1] ?? "")) {
      plain += text[at + 1];
      at += 2;
      continue;
    }
    if (c === "`") {
      const mark = /^`+/.exec(text.slice(at))![0];
      const end = alone.has(mark) ? -1 : text.indexOf(mark, at + mark.length);
      if (end < 0) alone.add(mark);
      else {
        put(<code>{text.slice(at + mark.length, end).trim()}</code>);
        at = end + mark.length;
        continue;
      }
    }
    if (c === "*" || c === "_") {
      const mark = text[at + 1] === c ? c + c : c;
      const from = at + mark.length;
      const opens = text[from] !== undefined && !/\s/.test(text[from]) && !(c === "_" && isWord(text[at - 1]));
      if (opens) {
        const end = alone.has(mark) ? -1 : closing(text, mark, from);
        if (end < 0) alone.add(mark);
        // While the words come, a bold that is not closed yet is already bold.
        if (end > 0 || (open && mark.length === 2)) {
          const inner = inline(text.slice(from, end > 0 ? end : undefined), open, depth + 1);
          put(mark.length === 2 ? <strong>{inner}</strong> : <em>{inner}</em>);
          at = end > 0 ? end + mark.length : text.length;
          continue;
        }
      }
      plain += mark;
      at = from;
      continue;
    }
    if (c === "[" || (c === "!" && text[at + 1] === "[")) {
      const start = at + (c === "!" ? 2 : 1);
      const link = /^([^[\]\n]{0,500})\]\(\s*<?([^\s()<>]{0,2000})>?(?:\s+"[^"\n]*")?\s*\)/.exec(text.slice(start, start + 3000));
      if (link) {
        if (c === "!") plain += link[1];
        else put(<Link address={link[2]}>{link[1]}</Link>);
        at = start + link[0].length;
        continue;
      }
    }
    const mark = c === "[" ? /^\[\d+(?:\s?[,;–-]\s?\d+)*\]/.exec(text.slice(at, at + 60))?.[0] : undefined;
    if (mark) {
      const space = /[ \u00a0\u202f]$/.exec(plain)?.[0] ?? "";
      plain = plain.slice(0, plain.length - space.length);
      put(<Mark words={space + mark} />);
      at += mark.length;
      continue;
    }
    if (c === "h") {
      const address = /^https:\/\/[^\s<>"'`|)\]»]+/.exec(text.slice(at, at + 2000))?.[0].replace(/[.,;:!?*_]+$/, "") ?? "";
      if (safeLink(address)) {
        put(<Link address={address}>{address}</Link>);
        at += address.length;
        continue;
      }
    }
    plain += c;
    at += 1;
  }
  if (plain) out.push(plain);
  return out;
}

function List({ node, open }: { node: ListNode; open: boolean }) {
  const items = node.items.map((item, i) => (
    <li key={i}>
      {inline(item.text, open && i === node.items.length - 1)}
      {item.children.map((child, j) => <List key={j} node={child} open={open} />)}
    </li>
  ));
  return node.ordered ? <ol start={node.start}>{items}</ol> : <ul>{items}</ul>;
}

function Block({ node, open }: { node: Node; open: boolean }): ReactNode {
  switch (node.type) {
    case "p":
      return <p>{inline(node.text, open)}</p>;
    case "heading":
      return <h3>{inline(node.text, open)}</h3>;
    case "quote":
      return <blockquote>{node.nodes.map((n, i) => <Block key={i} node={n} open={open} />)}</blockquote>;
    case "code":
      return <pre tabIndex={0}><code>{node.text}</code></pre>;
    case "line":
      return <hr />;
    case "list":
      return <List node={node} open={open} />;
    case "table":
      return (
        <div className="ch-md-table" tabIndex={0}>
          <table>
            <thead>
              <tr>{node.head.map((cell, i) => <th key={i} scope="col" style={{ textAlign: node.align[i] }}>{inline(cell, false)}</th>)}</tr>
            </thead>
            <tbody>
              {node.rows.map((row, r) => (
                <tr key={r}>{row.map((cell, i) => <td key={i} style={{ textAlign: node.align[i] }}>{inline(cell, false)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      );
  }
}

/** `sources`: how many the answer has. Their marks stay behind when one selects the words and copies them. */
export function Markdown({ text, streaming = false, sources = 0, moments, ref }: { text: string; streaming?: boolean; sources?: number; moments?: Marks["moments"]; ref?: Ref<HTMLDivElement> }) {
  const nodes = readBlocks(text, streaming);
  return (
    <Sources value={{ count: sources, moments }}>
      <div ref={ref} className="ch-md">
        {nodes.map((node, i) => <Block key={i} node={node} open={streaming && i === nodes.length - 1} />)}
      </div>
    </Sources>
  );
}

/** The same words without their marks, for a screen reader. */
export function plainText(text: string): string {
  return text
    .replace(/^\s*(```+|~~~+).*$/gm, "")
    .replace(/^\s*\|?[\s:|-]*-[\s:|-]*\|?\s*$/gm, "")
    .replace(/!?\[([^\]\n]*)\]\([^)\n]*\)/g, "$1")
    .replace(/^\s{0,3}(#{1,6}|>)\s+/gm, "")
    .replace(/(\*\*|__|`)/g, "")
    .replace(/\|/g, " ")
    .replace(/\n{2,}/g, "\n")
    .trim();
}
