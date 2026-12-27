import { useEffect, useState } from "react";
import type { Slide } from "@cocoon/shared";
import { Segment } from "@cocoon/kit";
import { useT } from "../../../i18n/index.js";
import { slidesWords } from "../../../i18n/slides.js";
import { choose, useChosen } from "../chosen.js";
import { onlyNotes, proposalOf, type Place } from "./model.js";
import { SlideView, type Fit } from "./SlideView.js";

interface StageProps {
  place: Place; slides: Slide[]; readOnly: boolean;
  onChange?: (slide: Slide) => void; onFit: (fit: Fit) => void; onCell: (row: number, col: number) => void;
}

/** The slide of the moment, and what Cocoon proposes for it, before and after. */
export function Stage({ place, slides, readOnly, onChange, onFit, onCell }: StageProps) {
  const t = useT(slidesWords);
  const [view, setView] = useState<"now" | "proposed">("proposed");
  const chosen = useChosen();
  const proposal = proposalOf(place, chosen);
  // The words at the foot decide on what is seen: to come to a slide is to choose its change.
  const id = proposal?.change.id;
  useEffect(() => {
    if (id && !readOnly) choose(id);
  }, [id, readOnly]);
  const op = proposal?.change.op;
  // Notes stand under the slide, and show both by themselves: the slide has no « before » then.
  const next = op?.op === "replace_slide" && !onlyNotes(place.slide, op.slide) ? op.slide : null;
  const shown = next && view === "proposed" ? next : null;

  let line = "";
  if (op?.op === "replace_slide") line = t(onlyNotes(place.slide, op.slide) ? "notesChanged" : "pReplace");
  else if (op?.op === "insert_slide") line = t("pInsert");
  else if (op?.op === "delete_slide") line = t("pDelete");
  else if (op?.op === "move_slide") {
    const others = slides.filter((s) => s.id !== op.slideId);
    line = t("pMove", { n: op.afterId === null ? 1 : others.findIndex((s) => s.id === op.afterId) + 2 });
  }

  return (
    <>
      {proposal && (
        <section className="cv-proposal" aria-label={t("proposal")}>
          <div className="cv-proposal-words">
            <p>{line}</p>
            {proposal.change.reason && <p className="cv-proposal-why">{proposal.change.reason}</p>}
          </div>
          {next && (
            <Segment label={t("view")} value={view} onChange={(id) => setView(id as typeof view)} items={[{ id: "now", label: t("now") }, { id: "proposed", label: t("proposed") }]} />
          )}
        </section>
      )}
      <div className="cv-stage-slide" data-slide={place.id} data-change={id} data-proposal={op?.op} data-view={next ? view : undefined}>
        {/* A proposal is read, not written in: it is accepted first, then changed. */}
        {shown
          ? <SlideView key="proposed" slide={shown} against={place.slide} onFit={onFit} />
          : <SlideView key="now" slide={place.slide} onChange={onChange} onFit={onFit} onCell={onCell} />}
      </div>
    </>
  );
}
