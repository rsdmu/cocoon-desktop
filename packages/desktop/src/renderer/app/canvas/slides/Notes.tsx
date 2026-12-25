import type { Slide } from "@cocoon/shared";
import { useT } from "../../../i18n/index.js";
import { slidesWords } from "../../../i18n/slides.js";
import { diffRuns, rewritten, type Piece } from "../text/proposals.js";

interface NotesProps {
  slide: Slide;
  /** What Cocoon proposes for this slide: notes that differ are shown, struck and lit. */
  next: Slide | null;
  /** Without it the notes are only read. */
  onChange?: (slide: Slide) => void;
}

/** Word by word; two texts that share too little are read one after the other. */
function piecesOf(now: string, after: string): Piece[] {
  const pieces = diffRuns([{ text: now }], [{ text: after }]);
  if (!rewritten(pieces)) return pieces;
  return [{ kind: "del", text: now }, { kind: "ins", text: after }];
}

/** What the speaker reads, under the slide. As on the slide, a proposal is accepted first, then changed. */
export function Notes({ slide, next, onChange }: NotesProps) {
  const t = useT(slidesWords);
  if (next && next.notes !== slide.notes) {
    return (
      // It scrolls when it is long: the keyboard must reach it.
      <div className="cv-notes cv-notes-change" role="group" aria-label={t("notesChanged")} tabIndex={0}>
        {piecesOf(slide.notes, next.notes).map((piece, i) =>
          piece.kind === "del" ? <del key={i}>{piece.text}</del> : piece.kind === "ins" ? <ins key={i}>{piece.text}</ins> : <span key={i}>{piece.text}</span>)}
      </div>
    );
  }
  if (!onChange && !slide.notes) return <span className="cv-notes" />;
  return (
    <textarea
      className="cv-notes" rows={1} aria-label={t("notes")} placeholder={t("notes")} value={slide.notes} readOnly={!onChange}
      onChange={(e) => onChange?.({ ...slide, notes: e.target.value })}
    />
  );
}
