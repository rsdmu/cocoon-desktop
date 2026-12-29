import type { Block } from "@cocoon/shared";
import { between, decode, escapeMd, linesOf, OTHERS, placedMarkdown, placedText, WAYS, type Placed } from "./plain.js";
import { keyOf, type Original } from "./stash.js";

/** A text or Markdown file with the changes of the person, and nothing else moved: what they did not touch stays letter for letter. */

const bare = (block: object): string => JSON.stringify({ ...block, id: "", author: "" });

/** Links and code were read as their words: they are put back where these words still stand. `lost`: one of them no longer has its place. */
function withLinks(raw: string, written: string): { text: string; lost: boolean } {
  const parts: string[] = [];
  let [lost, from] = [false, 0];
  for (const [all, sign, code, words, link] of raw.matchAll(OTHERS)) {
    if (sign !== undefined || (code === undefined && words === undefined)) continue;
    const said = escapeMd(code ?? (link && link !== words ? `${words} (${link})` : words!));
    const at = written.indexOf(said, from);
    if (at < 0) lost ||= written.includes(escapeMd(code ?? words!));
    else {
      parts.push(written.slice(from, at), all);
      from = at + said.length;
    }
  }
  let text = parts.join("") + written.slice(from);
  // « [ref][1] », « snake_case »: signs that the file already wrote so.
  const signs = /\\([\\`*_[\]<])/g;
  text = text.replace(/\S*\\[\\`*_[\]<]\S*/g, (word) => (!raw.includes(word) && raw.includes(word.replace(signs, "$1")) ? word.replace(signs, "$1") : word));
  return { text, lost };
}

/** The signs in front of a line that Cocoon has no name for: « #### », « - [ ] », « * », a fence round code. */
function withSigns(lines: string[], was: Placed["block"], now: Block, written: string): string {
  const first = lines[0]!;
  if (/^\s*```/.test(first) && now.type === "paragraph") return [first, now.runs.map((run) => run.text).join(""), ...(lines.length > 1 && /^\s*```/.test(lines.at(-1)!) ? [lines.at(-1)!] : ["```"])].join("\n");
  if (was.type === "heading" && now.type === "heading" && was.level === now.level) return written.replace(/^#+/, /^#+/.exec(first)![0]);
  // « | :-- | --: | »: how the columns stand.
  if (was.type === "table" && now.type === "table" && was.headers.length === now.headers.length) return written.split("\n").with(1, lines[1]!).join("\n");
  if (was.type !== "list_item" || now.type !== "list_item" || was.ordered !== now.ordered || was.indent !== now.indent) return written;
  return /^\s*(?:[-*+]|\d+[.)])\s+/.exec(first)![0] + written.replace(/^\s*(?:-|\d+\.) /, "").replace(/^\\\[([ xX])\\\]/, "[$1]");
}

export function writeBack(blocks: Block[], { bytes, key }: Original, format: "md" | "txt"): { bytes: Buffer; lost: boolean } {
  const { text } = decode(bytes);
  const lines = linesOf(text);
  const placed = format === "md" ? placedMarkdown(lines) : placedText(lines);
  const write = WAYS[format](blocks);
  const placeOf = ({ id }: Block): number => (keyOf(id) === key ? Number(id.slice(id.lastIndexOf("_") + 1)) : -1);
  const gap = (i: number): string[] => lines.slice(placed[i - 1]?.to ?? 0, placed[i]?.from);
  const isBlank = (some: string[]): boolean => some.every((line) => !line.trim());
  const here = new Set(blocks.map(placeOf));
  /** What stood before a block and is no block: empty lines, « --- ». Those of the blocks before it that are gone come along. */
  const before = (i: number): string[] => {
    const all = [gap(i)];
    for (let at = i - 1; at >= 0 && !here.has(at); at -= 1) if (!isBlank(gap(at))) all.unshift(gap(at));
    return all.flat();
  };
  let out = "";
  let lost = false;
  blocks.forEach((block, n) => {
    const i = placeOf(block);
    const own = placed[i];
    const raw = own ? lines.slice(own.from, own.to) : [];
    let words = raw.join("\n");
    if (!own || bare(own.block) !== bare(block)) {
      words = write(block);
      if (own && format === "md") {
        const linked = /^\s*```/.test(raw[0]!) ? { text: words, lost: false } : withLinks(raw.join("\n"), words);
        lost ||= linked.lost;
        words = withSigns(raw, own.block, block, linked.text);
      }
    }
    const last = blocks[n - 1];
    const stood = own ? before(i) : [];
    // As it stood, when the block above is still the one that was there.
    if (own && (last ? i > 0 && placeOf(last) === i - 1 : i === 0)) out += (last ? "\n" : "") + stood.map((line) => `${line}\n`).join("");
    else if (!isBlank(stood)) out += `${last ? "\n\n" : ""}${stood.join("\n").trim()}\n\n`;
    else if (last) out += between(last, block);
    out += words;
  });
  const end = before(placed.length);
  const all = [out, ...end].join("\n");
  const eol = /\r\n/.test(text) ? "\r\n" : /\r/.test(text) ? "\r" : "\n";
  const mark = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? "\ufeff" : "";
  return { bytes: Buffer.from(mark + all.replace(/\n/g, eol), "utf8"), lost };
}
