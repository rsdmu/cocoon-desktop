import { memo, useLayoutEffect, useRef } from "react";
import { blockText, type Block } from "@cocoon/shared";
import { ChangeView, StaleView } from "./Change.js";
import type { EditorCore } from "./core.js";
import { syncRuns } from "./dom.js";
import { ImageView } from "./ImageView.js";
import { isText, styleOf } from "./model.js";
import { cellsOf, type Proposal } from "./proposals.js";
import { StaticBlock, TextTag } from "./StaticBlock.js";
import { TableView } from "./TableView.js";

/** What a block can ask of its editor. One object for all of them: it never changes. */
export interface BlockActs {
  core: EditorCore;
  remove: (blockId: string) => void;
  /** Out of a table or an image, to the words above or under it. */
  leave: (blockId: string, by: 1 | -1) => void;
  dismiss: (proposal: Proposal) => void;
}

interface Props {
  docId: string;
  block: Block;
  kind: "block" | "new";
  n?: number;
  lang?: string;
  holder?: string;
  proposal?: Proposal;
  stale?: Proposal;
  /** The answers that wait in the cells of a table. */
  cells?: Proposal[];
  /** The person writes in it: its words stay theirs, the proposal stands under them. */
  held: boolean;
  /** The words of the block it would go after, when it would move. */
  after?: string;
  readOnly: boolean;
  canSettle: boolean;
  acts: BlockActs;
}

/** One block. Drawn again only when its own words, its proposal or its number change. */
export const BlockView = memo(function BlockView(props: Props) {
  const { block, kind, proposal, stale, cells, held, lang, after, readOnly, canSettle, acts, docId, n, holder } = props;
  // What moves, and what is being written, keeps its own words.
  const shown = proposal && proposal.change.op.op !== "move_block" && !held;
  const change = proposal ? <ChangeView docId={docId} block={block} kind={kind} n={n} proposal={proposal} held={held} after={after} canSettle={canSettle} /> : null;
  const own = shown ? change
    : readOnly ? <StaticBlock docId={docId} block={block} n={n} cells={cells && cellsOf(cells, null)} />
      : block.type === "table" ? <TableView block={block} acts={acts} proposals={cells} />
        : block.type === "image" ? <ImageView docId={docId} block={block} acts={acts} />
          : <WrittenBlock block={block} n={n} holder={holder} core={acts.core} />;
  const island = shown || readOnly || !isText(block);
  return (
    <div
      className={`cv-b cv-b-${styleOf(block) ?? block.type}${proposal ? " cv-b-proposed" : ""}`}
      data-bid={kind === "block" ? block.id : undefined}
      data-pid={kind === "new" ? block.id : undefined}
      lang={lang}
      contentEditable={island ? false : undefined}
      suppressContentEditableWarning
    >
      {own}
      {change && !shown ? <div contentEditable={false} suppressContentEditableWarning>{change}</div> : null}
      {stale && !proposal ? <StaleView docId={docId} proposal={stale} acts={acts} canSettle={canSettle} /> : null}
    </div>
  );
});

function WrittenBlock({ block, n, holder, core }: { block: Extract<Block, { runs: unknown }>; n?: number; holder?: string; core: EditorCore }) {
  const ref = useRef<HTMLElement | null>(null);
  // React draws the element, never the words: the browser writes in them.
  useLayoutEffect(() => {
    if (ref.current && !core.composing) syncRuns(ref.current, block.runs);
  }, [block, core]);
  return <TextTag block={block} n={n} holder={holder} textRef={(el) => { ref.current = el; }} />;
}

export const firstWords = (block: Block | undefined): string => (block ? blockText(block).trim() : "");
