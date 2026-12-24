import path from "node:path";
import { blockText, type Block, type DocContent } from "@cocoon/shared";
import { blocksOf, canonical } from "./view.js";

const MAX_TITLE = 120;

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim().slice(0, MAX_TITLE);

/** The name a document gives itself: its first heading, first slide or subject. */
export function ownTitle(content: DocContent): string | null {
  if (content.kind === "email") return oneLine(content.email.subject) || null;
  if (content.kind === "slides") return oneLine(content.slides[0]?.title ?? "") || null;
  for (const block of blocksOf(content)) {
    const words = block.type === "heading" ? oneLine(blockText(block)) : "";
    if (words) return words;
  }
  return null;
}

export const fileTitle = (name: string): string => oneLine(path.parse(name).name);

/**
 * The document as Word gives it now, laid over the one we had. What did not change stays the
 * same block, with its author and its id, so that the suggestions made on it still fit.
 */
export function mergeWord(before: DocContent, now: DocContent): DocContent {
  if (before.kind !== "text" || now.kind !== "text") return now;
  const known = new Map(before.blocks.map((b) => [b.id, b]));
  const given = new Set(now.blocks.map((b) => b.id));
  const words = (block: Block): string => canonical({ ...block, id: "" });
  // Blocks whose id was lost by Word are found again by their words, first come first served.
  const free = new Map<string, Block[]>();
  for (const block of before.blocks) {
    if (given.has(block.id)) continue;
    const key = words(block);
    free.set(key, [...(free.get(key) ?? []), block]);
  }
  const blocks = now.blocks.map((block): Block => {
    const old = known.get(block.id) ?? free.get(words(block))?.shift();
    return old && words(old) === words(block) ? old : { ...block, author: "user" };
  });
  return { kind: "text", blocks };
}
