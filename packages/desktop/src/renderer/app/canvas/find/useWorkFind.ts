import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { CanvasDoc } from "@cocoon/shared";
import { toast } from "@cocoon/kit";
import { actions, useLocale } from "../../../client/store.js";
import { findWords } from "../../../i18n/find.js";
import { useT } from "../../../i18n/index.js";
import { tell } from "../../areas.js";
import { toastUndoable } from "../undoable.js";
import { step, type Fold } from "../source/find.js";
import { mark, unmark } from "./marks.js";
import { hitsIn, like, replaceOps, spotsOf, type Hit } from "./spots.js";

/** As long as in a source. */
const PAUSE = 160;

/** Where the search stands: the hit from here on is the one of the moment, whatever is written before it. */
interface Mark { key: string; start: number }

function grouped(hits: readonly Hit[]): Map<string, Hit[]> {
  const out = new Map<string, Hit[]>();
  for (const hit of hits) {
    const own = out.get(hit.spot.key);
    if (own) own.push(hit);
    else out.set(hit.spot.key, [hit]);
  }
  return out;
}

/** The search in a work one writes. It lives while it is open, reads the work again at each change, and never moves the page for that. */
export function useWorkFind(doc: CanvasDoc, root: RefObject<HTMLElement | null>) {
  const t = useT(findWords);
  const locale = useLocale();
  const { content } = doc;
  const [query, setQuery] = useState("");
  const [from, setFrom] = useState<Mark | null>(null);
  const folds = useRef(new Map<string, Fold>());
  const spots = useMemo(() => spotsOf(content, locale), [content, locale]);
  const order = useMemo(() => new Map(spots.map((spot, i) => [spot.key, i])), [spots]);
  const [searched, setSearched] = useState("");
  // Not at each letter: in a long work the next one would wait.
  useEffect(() => {
    const pause = setTimeout(() => setSearched(query), PAUSE);
    return () => clearTimeout(pause);
  }, [query]);
  const hits = useMemo(() => hitsIn(spots, searched, folds.current), [spots, searched]);
  const at = useMemo(() => {
    if (!from) return hits.length ? 0 : -1;
    const stands = order.get(from.key) ?? 0;
    const next = hits.findIndex(({ spot, start }) => {
      const here = order.get(spot.key)!;
      return here > stands || (here === stands && start >= from.start);
    });
    return next >= 0 ? next : hits.length ? 0 : -1;
  }, [hits, order, from]);
  const now: Hit | null = hits[at] ?? null;

  // Gone to when it was asked, once the work says what it says now.
  const wants = useRef(false);
  useEffect(() => {
    if (!wants.current || searched !== query) return;
    wants.current = false;
    if (now) tell("reveal", { docId: doc.id, ...now.spot.place });
  });

  const go = useCallback((by: 1 | -1) => {
    const next = hits[step(hits.length, at, by)];
    if (!next) return;
    wants.current = true;
    setFrom({ key: next.spot.key, start: next.start });
  }, [hits, at]);

  const bySpot = useMemo(() => grouped(hits), [hits]);
  useLayoutEffect(() => {
    const room = root.current;
    if (!room) return;
    let frame = 0;
    const draw = () => { frame = 0; mark(room, bySpot, now); };
    draw();
    // Editors draw again as one writes, turns to a slide or scrolls a long sheet.
    const again = () => { frame ||= requestAnimationFrame(draw); };
    const drawn = new MutationObserver(again);
    drawn.observe(room, { subtree: true, childList: true, characterData: true });
    room.addEventListener("scroll", again, { capture: true, passive: true });
    // A window made taller shows more places.
    const sized = new ResizeObserver(again);
    sized.observe(room);
    return () => {
      sized.disconnect();
      room.removeEventListener("scroll", again, { capture: true });
      drawn.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [root, bySpot, now]);
  useEffect(() => unmark, []);

  const put = (some: Hit[], by: string) => actions.edit(doc.id, replaceOps(content, some, searched, by, locale), { step: true });
  return {
    query, hits, at, now, go,
    /** The words typed are not searched yet: nothing is written over the ones before. */
    busy: searched !== query,
    ask(words: string) {
      wants.current = true;
      setFrom(null);
      setQuery(words);
    },
    /** The one of the moment, then on to the next. */
    replace(by: string) {
      if (!now || now.spot.fixed || searched !== query) return;
      const { spot, start, end } = now;
      wants.current = true;
      setFrom({ key: spot.key, start: start + like(spot.text.slice(start, end), searched, by).length });
      void put([now], by).catch(() => undefined);
    },
    /** All of them, in one step: undone at once. */
    replaceAll(by: string) {
      if (searched !== query) return;
      const kept = new Set(hits.filter((hit) => hit.spot.fixed).map((hit) => hit.spot.key)).size;
      const count = hits.filter((hit) => !hit.spot.fixed).length;
      const done = count === 0 ? t("doneNone") : count === 1 ? t("doneOne") : t("done", { n: count });
      const text = kept === 0 ? done : t(kept === 1 ? "leftOne" : "left", { done, n: kept });
      if (count === 0) return void toast({ text });
      put(hits, by).then(
        (made) => toastUndoable(made, t("undo"), { text, tone: "success", stay: false }),
        // The store said why.
        () => undefined,
      );
    },
  };
}
