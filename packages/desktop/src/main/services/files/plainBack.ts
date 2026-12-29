import type { Block } from "@cocoon/shared";
import { between, decode, escapeMd, linesOf, OTHERS, placedMarkdown, placedText, WAYS, type Placed } from "./plain.js";
import { keyOf, type Original } from "./stash.js";

/** A text or Markdown file with the changes of the person, and nothing else moved: what they did not touch stays letter for letter. */

const bare = (block: object): string => JSON.stringify({ ...block, id: "", author: "" });

/** Links and code were read as their words: they are put back where these words still stand. `lost`: one of them no longer has its place. */
function withLinks(raw: string, written: string): { text: string; lost: boolean } {
  let [text, lost, from] = [written, false, 0];
  for (const [all, sign, code, words, link] of raw.matchAll(OTHERS)) {
    if (sign !== undefined || (code === undefined && words === undefined)) continue;
    const said = escapeMd(code ?? (link && link !== words ? `${words} (${link})` : words!));
    const at = text.indexOf(said, from);
    if (at < 0) lost ||= text.includes(escapeMd(code ?? words!));
    else {
      text = text.slice(0, at) + all + text.slice(at + said.length);
      from = at + all.length;
    }
  }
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
  if (was.type !== "list_item" || now.type !== "list_item" || was.ordered !== now.ordered || was.indent !== now.indent) return written;
  return /^\s*(?:[-*+]|\d+[.)])\s+/.exec(first)![0] + written.replace(/^\s*(?:-|\d+\.) /, "").replace(/^\\\[([ xX])\\\]/, "[$1]");
}

export function writeBack(blocks: Block[], { bytes, key }: Original, format: "md" | "txt"): { bytes: Buffer; lost: boolean } {
  const { text } = decode(bytes);
  const lines = linesOf(text);
  const placed = format === "md" ? placedMarkdown(lines) : placedText(lines);
  const write = WAYS[format](blocks);
  const placeOf = ({ id }: Block): number => (keyOf(id) === key ? Number(id.slice(id.lastIndexOf("_") + 1)) : -1);
  const gap = (i: number): string[] => lines.slice(placed[i - 1]?.to ?? 0, placed[i]!.from);
  let out = "";
  let last = -1;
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
    // What stood between two blocks and is no block: empty lines, « --- », the head of the file.
    const kept: string[] = [];
    for (let at = last + 1; own && at <= i; at += 1) if (at === i || gap(at).some((line) => line.trim())) kept.push(...gap(at));
    const before = blocks[n - 1];
    const follows = own && before && i > 0 && placeOf(before) === i - 1;
    if (own) last = Math.max(last, i);
    if (follows || !before) out += (before ? "\n" : "") + kept.map((line) => `${line}\n`).join("");
    else if (kept.some((line) => line.trim())) out += `\n\n${kept.join("\n").trim()}\n\n`;
    else out += between(before, block);
    out += words;
  });
  const end = lines.slice(placed.at(-1)?.to ?? 0);
  const all = [out, ...end].join("\n");
  const eol = /\r\n/.test(text) ? "\r\n" : /\r/.test(text) ? "\r" : "\n";
  const mark = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? "\ufeff" : "";
  return { bytes: Buffer.from(mark + all.replace(/\n/g, eol), "utf8"), lost };
}
