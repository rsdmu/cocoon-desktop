import { blockText, runsText, type Block } from "@cocoon/shared";
import { createEvidence } from "@cocoon/harness";
import { fold, keywords } from "./language.js";
import { replaceRange } from "./markdown.js";
import type { Edit } from "./sheets.js";

/** « Take out the part about the coat rack », « enlève tout ce qui parle du code »: what it is about. */
const OUT = new RegExp([
  "^(?:please |peux-tu |pouvez-vous )?(?:remove|delete|take out|drop|cut|leave out|enleve[rz]?|supprime[rz]?|retire[rz]?|ote[rz]?|efface[rz]?|coupe[rz]?) ",
  "(?:everything|anything|all|(?:the|every|any) (?:\\w+ )?(?:parts?|bits?|sentences?|lines?|passages?|mentions?)|tout|(?:la|le|les|toute) (?:parties?|bouts?|phrases?|lignes?|passages?|mentions?))",
  "\\b.*?\\b(?:about|on|of|mention(?:s|ing)|concerning|(?:talks?|speaks?) (?:about|of)|parle(?:nt)? d(?:e|u|es)|sur|concernant|mentionnent?|d(?:e|u|es)) ",
  "(?:the |my |our |l[ea] |les |l'|un |une )?([^.!?;,]+)[.! ]*$",
].join(""));

const { sentences } = createEvidence();

/** The sentences that hold every word of it go, whole. For when the model changed nothing: the person sees each one before it goes. */
export function withoutTopic(blocks: Block[], request: string): Edit[] {
  const topic = keywords(OUT.exec(fold(request).trim().replace(/’/g, "'"))?.[1] ?? "");
  if (!topic.length) return [];
  return blocks.flatMap((block): Edit[] => {
    if (!("runs" in block)) return [];
    const all = sentences(blockText(block));
    const gone = all.filter((one) => topic.every((word) => keywords(one).includes(word)));
    if (!gone.length) return [];
    if (gone.length === all.length) return [{ op: { op: "delete_block", blockId: block.id } }];
    const runs = gone.reduce((left, one) => {
      const text = runsText(left);
      const from = text.indexOf(one);
      const to = from + one.length;
      return from < 0 ? left : replaceRange(left, text[to] ? from : text.slice(0, from).trimEnd().length, to + (/^\s*/.exec(text.slice(to))?.[0].length ?? 0), "");
    }, block.runs);
    return [{ op: { op: "replace_block", blockId: block.id, block: { ...block, runs, author: "cocoon" } } }];
  });
}
