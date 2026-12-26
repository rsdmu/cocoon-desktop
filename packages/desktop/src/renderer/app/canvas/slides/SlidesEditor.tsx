import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Button, Menu, Notice, State } from "@cocoon/kit";
import { useT } from "../../../i18n/index.js";
import { slidesWords } from "../../../i18n/slides.js";
import type { EditorProps } from "../../areas.js";
import { useChosen } from "../chosen.js";
import { useZoom } from "../context.js";
import { ChartData } from "./ChartData.js";
import { drawn, proposalOf, type Place } from "./model.js";
import { Notes } from "./Notes.js";
import { Present } from "./Present.js";
import type { Fit } from "./SlideView.js";
import { Stage } from "./Stage.js";
import { roomOf, splitSlide } from "./split.js";
import { Strip } from "./Strip.js";
import { tableActs, type CellAt } from "./tools.js";
import { useDeck, type Deck } from "./useDeck.js";
import "./SlidesEditor.css";

/** The slides at the left, the one of the moment as large as the window allows, its notes under it. */
export function SlidesEditor({ doc, changeSets, readOnly }: EditorProps) {
  const t = useT(slidesWords);
  const deck = useDeck(doc, changeSets);
  const { place, slides } = deck;
  const [presenting, setPresenting] = useState(false);
  const { zoom } = useZoom();

  if (!place) {
    return (
      <div className="cv-slides">
        <State
          kind="empty" scene="desk" title={t("emptyTitle")} line={readOnly ? t("emptyRead") : t("emptyLine")}
          acts={readOnly ? undefined : <Button onPress={deck.add}>{t("add")}</Button>}
        />
      </div>
    );
  }

  return (
    <div className="cv-slides">
      <div className="cv-slides-room">
        <Strip
          places={deck.places} current={place.id} count={slides.length} readOnly={readOnly}
          onPick={deck.pick} onMove={deck.move} onAdd={deck.add} onCopy={deck.copy} onDelete={deck.remove} onLayout={deck.layout}
        />
        <div className="cv-stage">
          <div className="cv-stage-in" style={{ "--zoom": zoom } as CSSProperties}>
            <OneSlide key={place.id} deck={deck} place={place} readOnly={readOnly} onPresent={() => setPresenting(true)} />
          </div>
        </div>
      </div>
      <p className="cv-sr" role="status">{deck.said}</p>
      {presenting && <Present slides={slides} from={place.id} onClose={(id) => { setPresenting(false); if (id) deck.pick(id); }} />}
    </div>
  );
}

interface OneSlideProps { deck: Deck; place: Place; readOnly: boolean; onPresent: () => void }

function OneSlide({ deck, place, readOnly, onPresent }: OneSlideProps) {
  const t = useT(slidesWords);
  const { slide } = place;
  const mine = !readOnly && !place.added;
  const op = proposalOf(place, useChosen())?.change.op;
  const next = op?.op === "replace_slide" ? op.slide : null;
  const { table, chart } = mine ? drawn(slide) : {};
  const [fit, setFit] = useState<Fit>("fits");
  const [cell, setCell] = useState<CellAt>(null);
  const under = useRef<HTMLDivElement>(null);
  // The slide itself, drawn just before: what fits is measured on it.
  const split = () => {
    const stage = under.current?.parentElement;
    const strip = stage?.closest(".cv-slides-room");
    deck.split(slide, roomOf(stage?.querySelector(".cv-stage-slide"), slide));
    // The word goes with the fault: a keyboard that was on it goes on from the slide, beside the new ones.
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) strip?.querySelector<HTMLElement>(".cv-thumb[aria-current]")?.focus();
    });
  };
  // A chart without any figure yet asks for them.
  const blank = Boolean(chart?.series.every((s) => s.values.every((v) => v === 0)));
  const [figures, setFigures] = useState(blank);
  useEffect(() => { if (blank) setFigures(true); }, [blank]);

  return (
    <>
      <Stage place={place} readOnly={readOnly} slides={deck.slides} onChange={mine ? deck.write : undefined} onFit={setFit} onCell={(row, col) => setCell({ row, col })} />
      {fit === "over" && (
        <Notice tone="warning" acts={mine && !next && splitSlide(slide) ? <Button onPress={split}>{t("split")}</Button> : undefined}>{t("full")}</Notice>
      )}
      <div ref={under} className="cv-under">
        <Notes slide={slide} next={next} onChange={mine ? deck.write : undefined} />
        {table && (
          <Menu
            label={t("layout_table")} side="bottom-end" items={tableActs(slide, cell, setCell, (next) => deck.write(next, true), t)}
            trigger={({ ref, onPress, expanded }) => <Button ref={ref} kind="plain" onPress={onPress} aria-expanded={expanded}>{t("layout_table")}</Button>}
          />
        )}
        {chart && <Button kind="plain" aria-expanded={figures} onPress={() => setFigures(!figures)}>{t("figures")}</Button>}
        {/* One main word on the page: while a change waits, it is « Accept ». */}
        {deck.slides.length > 0 && <Button kind={op && !readOnly ? "plain" : "solid"} onPress={onPresent}>{t("present")}</Button>}
      </div>
      {chart && figures && <ChartData chart={chart} onChange={(next) => deck.write({ ...slide, chart: next, author: "user" })} />}
    </>
  );
}
