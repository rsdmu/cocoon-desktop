import { useMemo, useState } from "react";
import type { Block } from "@cocoon/shared";
import { textWords } from "../../../i18n/text-editor.js";
import { useT } from "../../../i18n/index.js";
import { IconButton } from "@cocoon/kit";
import type { BlockActs } from "./BlockView.js";
import { isText, styleOf } from "./model.js";
import { diffRuns, onlyStyle, rewritten, type Piece, type Proposal } from "./proposals.js";
import { StaticBlock } from "./StaticBlock.js";

interface Props {
  docId: string;
  block: Block;
  kind: "block" | "new";
  n?: number;
  proposal: Proposal;
  /** The person writes in the block: its own words stand, what is proposed is under them. */
  held: boolean;
  /** The words of the block it would go after, when it would move. */
  after?: string;
  canSettle: boolean;
  acts: BlockActs;
}

type Look =
  /** Read at a glance: only what comes, only what goes, or a few words in their place. */
  | { is: "new" | "gone" | "same"; block: Block }
  | { is: "words"; block: Block; pieces: Piece[] }
  | { is: "cells"; block: Block }
  /** Too much changes to be read word by word: the new text alone, the old one when it is asked. */
  | { is: "rewritten"; block: Block };

function lookOf({ block, kind, proposal, held }: Pick<Props, "block" | "kind" | "proposal" | "held">): Look | null {
  const { op } = proposal.change;
  if (kind === "new") return { is: "new", block };
  if (op.op === "delete_block") return { is: "gone", block };
  if (op.op !== "replace_block") return null;
  const next = op.block;
  if (held) return { is: "new", block: next };
  if (onlyStyle(block, next)) return { is: "same", block: next };
  if (block.type === "table" && next.type === "table") return { is: "cells", block: next };
  if (!isText(block) || !isText(next)) return { is: "rewritten", block: next };
  const pieces = diffRuns(block.runs, next.runs);
  return rewritten(pieces) ? { is: "rewritten", block: next } : { is: "words", block: next, pieces };
}

/** A change Cocoon proposes, drawn where it would stand, with « yes » and « no » in the margin. */
export function ChangeView({ docId, block, kind, n, held, proposal, after, canSettle, acts }: Props) {
  const t = useT(textWords);
  const [old, setOld] = useState(false);
  const { op, reason } = proposal.change;
  const look = useMemo(() => lookOf({ block, kind, proposal, held }), [block, kind, proposal, held]);
  const whole = look?.is === "rewritten";
  const name = kind === "new" ? t("proposesNew")
    : op.op === "delete_block" ? t("proposesGone")
      : op.op === "move_block" ? (op.afterId ? t("proposesMove", { text: (after ?? "").slice(0, 40) }) : t("proposesFirst"))
        : t("proposes");
  const style = look?.is === "same" ? styleOf(look.block) : null;
  // Said only where the page does not show it by itself.
  const note = look?.is === "same" ? (style && style !== styleOf(block) ? t("proposesStyle", { style: t(style) }) : t("proposesLook"))
    : op.op === "move_block" ? name
      : whole || look?.is === "gone" ? reason : undefined;
  const drawn = look && <StaticBlock docId={docId} block={look.block} n={n ?? 1} pieces={look.is === "words" ? look.pieces : undefined} before={look.is === "cells" ? block : undefined} />;

  return (
    <div className="cv-change" role="group" aria-label={name} aria-description={reason && note !== reason ? reason : undefined} data-own="">
      {whole && old ? <del className="cv-gone"><StaticBlock docId={docId} block={block} n={n} /></del> : null}
      <div data-ct-tip={reason && note !== reason ? reason : undefined}>
        {look?.is === "gone" ? <del className="cv-gone">{drawn}</del>
          : look?.is === "new" || whole ? <ins className="cv-added">{drawn}</ins>
            : drawn}
      </div>
      <div className="cv-p">
        {note || whole ? (
          <p className="cv-p-note">
            {note ? <span>{note}</span> : null}
            {whole ? <button type="button" className="cv-p-more" aria-expanded={old} onClick={() => setOld(!old)}>{t(old ? "oldHide" : "oldShow")}</button> : null}
          </p>
        ) : null}
        {canSettle ? (
          <span className="cv-p-acts">
            <IconButton icon="check" label={t("accept")} onPress={() => acts.settle(proposal, true)} data-testid="accept" />
            <IconButton icon="close" label={t("reject")} onPress={() => acts.settle(proposal, false)} data-testid="reject" />
          </span>
        ) : null}
      </div>
    </div>
  );
}

/** The person changed the words first: the proposal can only be read, and put away. */
export function StaleView({ docId, proposal, acts, canSettle }: { docId: string; proposal: Proposal; acts: BlockActs; canSettle: boolean }) {
  const t = useT(textWords);
  const [open, setOpen] = useState(false);
  const { op } = proposal.change;
  return (
    <div className="cv-change" role="group" aria-label={t("stale")} contentEditable={false} suppressContentEditableWarning data-own="">
      {open && op.op === "replace_block" ? <ins className="cv-added"><StaticBlock docId={docId} block={op.block} /></ins> : null}
      <p className="cv-p-note">
        <span>{t("stale")}</span>
        {op.op === "replace_block" ? <button type="button" className="cv-p-more" aria-expanded={open} onClick={() => setOpen(!open)}>{t(open ? "staleHide" : "staleShow")}</button> : null}
        {canSettle ? <button type="button" className="cv-p-more" onClick={() => acts.dismiss(proposal)}>{t("dismiss")}</button> : null}
      </p>
    </div>
  );
}
