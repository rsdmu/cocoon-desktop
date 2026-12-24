import { useState } from "react";
import type { Slide } from "@cocoon/shared";
import { Button, Segment } from "@cocoon/kit";
import { useT } from "../../../i18n/index.js";
import { slidesWords } from "../../../i18n/slides.js";
import { actions } from "../../../client/store.js";
import type { Place } from "./model.js";
import { SlideView, type Fit } from "./SlideView.js";

interface StageProps {
  place: Place; slides: Slide[]; docId: string; readOnly: boolean;
  onChange?: (slide: Slide) => void; onFit: (fit: Fit) => void; onCell: (row: number, col: number) => void;
}

/** The slide of the moment, and what Cocoon proposes for it, before and after. */
export function Stage({ place, slides, docId, readOnly, onChange, onFit, onCell }: StageProps) {
  const t = useT(slidesWords);
  const [view, setView] = useState<"now" | "proposed">("proposed");
  const [busy, setBusy] = useState(false);
  const proposal = place.proposals[0];
  const op = proposal?.change.op;
  const next = op?.op === "replace_slide" ? op.slide : null;
  const shown = next && view === "proposed" ? next : null;

  const settle = (choice: "accept" | "reject") => {
    setBusy(true);
    actions.settle(docId, proposal.setId, { [choice]: [proposal.change.id] }).catch(() => undefined).finally(() => setBusy(false));
  };

  let line = "";
  if (op?.op === "replace_slide") line = t("pReplace");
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
          {!readOnly && (
            <div className="cv-proposal-acts">
              <Button icon="reject" kind="plain" busy={busy} onPress={() => settle("reject")}>{t("reject")}</Button>
              <Button icon="accept" busy={busy} onPress={() => settle("accept")}>{t("accept")}</Button>
            </div>
          )}
        </section>
      )}
      <div className="cv-stage-slide" data-proposal={op?.op} data-view={next ? view : undefined}>
        {/* A proposal is read, not written in: it is accepted first, then changed. */}
        {shown
          ? <SlideView key="proposed" slide={shown} against={place.slide} onFit={onFit} />
          : <SlideView key="now" slide={place.slide} onChange={onChange} onFit={onFit} onCell={onCell} />}
      </div>
    </>
  );
}
