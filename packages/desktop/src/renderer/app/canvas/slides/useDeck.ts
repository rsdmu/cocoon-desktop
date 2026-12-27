import { useEffect, useMemo, useRef, useState } from "react";
import type { CanvasDoc, ChangeSet, DocOp, Slide } from "@cocoon/shared";
import { toast } from "@cocoon/kit";
import { useT } from "../../../i18n/index.js";
import { slidesWords } from "../../../i18n/slides.js";
import { actions, setSelection, useLocale } from "../../../client/store.js";
import { hear } from "../../areas.js";
import { afterAt, blankSlide, copySlide, drawn, leaving, placesOf, slideText, withLayout, type Layout, type Left, type Names, type Place } from "./model.js";
import { splitSlide, type Room } from "./split.js";

/** By document and slide: the tables and charts of the layouts that were left. Kept while the window is open, never saved. */
const left = new Map<string, Left>();

/** Which slide is shown, and what is done to the slides. The drawing is elsewhere. */
export function useDeck(doc: CanvasDoc, changeSets: ChangeSet[]) {
  const t = useT(slidesWords);
  const locale = useLocale();
  const slides = useMemo(() => (doc.content.kind === "slides" ? doc.content.slides : []), [doc.content]);
  const places = useMemo(() => placesOf(slides, changeSets), [slides, changeSets]);
  const [picked, pick] = useState(() => places[0]?.id ?? "");
  const [said, say] = useState("");

  // The slide that was shown is gone: the one that took its place is shown.
  const lastAt = useRef(0);
  const found = places.findIndex((p) => p.id === picked);
  const at = found >= 0 ? found : Math.min(lastAt.current, places.length - 1);
  lastAt.current = Math.max(0, at);
  const place = places[at] as Place | undefined;

  useEffect(() => hear("reveal", (to) => { if (to.docId === doc.id && to.slideId) pick(to.slideId); }), [doc.id]);
  const id = place?.id;
  const words = place && !place.added ? slideText(place.slide) : null;
  useEffect(() => {
    setSelection(id && words !== null ? { docId: doc.id, slideId: id, text: words } : null);
  }, [doc.id, id, words]);
  useEffect(() => () => setSelection(null), []);

  // A failed write has already been said by the store.
  const send = (ops: DocOp[], step: boolean) => void actions.edit(doc.id, ops, { step }).catch(() => undefined);
  const edit = (...ops: DocOp[]) => send(ops, true);
  const insert = (afterId: string | null, slide: Slide) => {
    edit({ op: "insert_slide", afterId, slide });
    pick(slide.id);
  };
  const key = (slideId: string) => `${doc.id}/${slideId}`;
  const write = (next: Slide, step = false) => send([{ op: "replace_slide", slideId: next.id, slide: next }], step);

  return {
    slides, places, place, at, said, pick, write,
    add() {
      // After a proposed slide, the new one goes after the last one that is really there.
      const after = places.slice(0, at + 1).reverse().find((p) => !p.added)?.id ?? null;
      insert(after, blankSlide(slides.length ? "content" : "title"));
    },
    copy(from: string) {
      const slide = slides.find((s) => s.id === from);
      if (!slide) return;
      const copy = copySlide(slide);
      const kept = left.get(key(from));
      if (kept) left.set(key(copy.id), structuredClone(kept));
      insert(from, copy);
      say(t("copied"));
    },
    move(which: string, to: number) {
      edit({ op: "move_slide", slideId: which, afterId: afterAt(slides, which, to) });
      pick(which);
      say(t("moved", { n: to + 1, all: slides.length }));
    },
    remove(which: string) {
      const from = slides.findIndex((s) => s.id === which);
      const gone = slides[from];
      if (!gone) return;
      const after = slides[from - 1]?.id ?? null;
      if (which === id) pick(places[at + 1]?.id ?? places[at - 1]?.id ?? "");
      edit({ op: "delete_slide", slideId: which });
      // Put back as it was, even when other things were done since.
      toast({ text: t("deleted"), stay: false, act: { label: t("undo"), onPress: () => insert(after, gone) } });
    },
    layout(which: string, layout: Layout) {
      const from = slides.find((s) => s.id === which);
      if (!from || from.layout === layout) return;
      const names: Names = { column: t("column"), row: t("row"), figure: (n) => (locale === "fr" ? String(n).replace(".", ",") : String(n)) };
      const kept = leaving(from, names, left.get(key(which)));
      left.set(key(which), kept);
      write(withLayout(from, layout, names, kept), true);
    },
    split(slide: Slide, room: Room | null) {
      const parts = splitSlide(slide, room);
      if (!parts) return;
      const [first, ...others] = parts;
      // Its lines are now on several slides: the table they came from would say them twice.
      if (!drawn(slide).table) left.delete(key(slide.id));
      edit({ op: "replace_slide", slideId: slide.id, slide: first }, ...others.map((one, i): DocOp => ({ op: "insert_slide", afterId: parts[i].id, slide: one })));
      say(t("splitDone", { n: parts.length }));
    },
  };
}

export type Deck = ReturnType<typeof useDeck>;
