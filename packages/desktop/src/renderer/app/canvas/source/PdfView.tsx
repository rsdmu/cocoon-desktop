import { Fragment, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import type { FieldBox } from "@cocoon/shared";
import type { Hit } from "./find.js";
import { POINT, column, mostSeen, near, type PageSize } from "./layout.js";
import type { PDFDocumentProxy, PageWords } from "./pdf.js";
import type { Box } from "./marks.js";
import { PdfPage } from "./PdfPage.js";
import { useFit } from "./useFit.js";
import { useRoom } from "./useRoom.js";

export interface ViewHandle {
  /** `spot`: what must be seen on it, instead of its head. */
  goTo: (page: number, spot?: FieldBox) => void;
  fit: () => void;
}

export interface PdfViewProps {
  pdf: PDFDocumentProxy;
  first: PageSize;
  label: string;
  pageLabel: (page: number) => string;
  hits: Hit[];
  current: Hit | null;
  edge: number | null;
  words: (page: number) => Promise<PageWords>;
  /** Where a hit stands that is not in the words of the page. */
  answerAt: (hit: Hit) => Box | null;
  onPage: (page: number) => void;
  onFitted: (fitted: boolean) => void;
  /** What is laid over a page: the fields of a form. */
  over?: (page: number, box: PageBox, scale: number) => ReactNode;
  ref: Ref<ViewHandle>;
}

/** Where a page stands in the column, in pixels. */
export interface PageBox { top: number; left: number; width: number; height: number }

const GAP = 16;
const NONE: Hit[] = [];

/** The pages in one column. Only those near the window exist. */
export function PdfView({ pdf, first, label, pageLabel, hits, current, edge, words, answerAt, onPage, onFitted, over, ref }: PdfViewProps) {
  const { scroller, room } = useRoom();
  const sizes = useSizes(pdf, first);
  // The usual page fills the room: one wide plan among them must not make all the others tiny.
  const { scale: zoom, fitted, fit } = useFit(first.width * POINT, room.width);
  const scale = zoom * POINT;
  const col = useMemo(() => column(sizes, scale, GAP, 0, 0), [sizes, scale]);
  const [range, setRange] = useState<[number, number]>([0, 0]);
  const anchor = useRef({ page: 0, part: 0 });

  useEffect(() => onFitted(fitted), [fitted, onFitted]);

  const look = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const clear = el.clientHeight - room.top - room.bottom;
    // The column starts under the room of the top: at scroll 0, its height 0 is at the top of the clear part.
    const top = el.scrollTop;
    const at = mostSeen(col, top, clear);
    const line = near(col, top, 0, 0)[0];
    anchor.current = { page: line, part: (top - col.tops[line]) / col.heights[line] };
    const [from, to] = near(col, top - room.top, el.clientHeight);
    setRange((old) => (old[0] === from && old[1] === to ? old : [from, to]));
    onPage(at + 1);
  }, [scroller, col, room, onPage]);

  // Zoom, a new width, a size learnt late: what one reads stays under the eyes.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const { page, part } = anchor.current;
    const top = col.tops[page] + part * col.heights[page];
    if (Math.abs(el.scrollTop - top) > 1) el.scrollTop = top;
    look();
  }, [scroller, col, look]);

  // One time for each place asked: zooming later must not bring the person back to it.
  const placed = useRef<{ hit: Hit; part: number } | null>(null);
  const width = Math.max(col.width, room.width);
  const boxOf = useCallback(
    (i: number): PageBox => ({ top: col.tops[i], left: Math.round((width - col.widths[i]) / 2), width: col.widths[i], height: col.heights[i] }),
    [col, width],
  );
  /** Brings a height of the column in the clear part, unless it is there. */
  const bringLine = useCallback((y: number) => {
    const el = scroller.current;
    if (!el) return;
    const clear = el.clientHeight - room.top - room.bottom;
    if (y < el.scrollTop + 24 || y > el.scrollTop + clear - 48) el.scrollTop = Math.max(0, y - clear / 3);
  }, [scroller, room]);

  const goTo = useCallback((page: number, spot?: FieldBox) => {
    const el = scroller.current;
    const top = col.tops[page - 1];
    if (!el || top === undefined) return;
    if (spot) {
      const sheet = boxOf(page - 1);
      bringLine(top + spot[1] * sheet.height);
      // Enlarged, a page is wider than the room.
      const [from, to] = [sheet.left + spot[0] * sheet.width, sheet.left + (spot[0] + spot[2]) * sheet.width];
      if (from < el.scrollLeft || to > el.scrollLeft + room.width) el.scrollLeft = Math.max(0, from - 24);
      return look();
    }
    const known = placed.current;
    // Back to a match already found: to its line, not to the head of its page.
    const line = known && known.hit === current && known.hit.page === page ? known.part * col.heights[page - 1] - el.clientHeight / 4 : 0;
    el.scrollTop = Math.max(0, top + line);
    look();
  }, [scroller, col, look, current, boxOf, bringLine, room]);

  useImperativeHandle(ref, () => ({ goTo, fit }), [goTo, fit]);

  const onPlace = useCallback((page: number, hit: Hit, part: number) => {
    if (!scroller.current || placed.current?.hit === hit) return;
    placed.current = { hit, part };
    bringLine(col.tops[page - 1] + part * col.heights[page - 1]);
    look();
  }, [scroller, col, bringLine, look]);

  const byPage = useMemo(() => {
    const map = new Map<number, Hit[]>();
    for (const hit of hits) map.set(hit.page, [...(map.get(hit.page) ?? []), hit]);
    return map;
  }, [hits]);

  // The page one writes in stays drawn wherever one scrolls: the field, and the letters typed, would go with it.
  const [held, setHeld] = useState<number | null>(null);
  const close = Array.from({ length: Math.min(range[1], sizes.length - 1) - range[0] + 1 }, (_, i) => range[0] + i);
  const shown = held === null || close.includes(held) ? close : [...close, held].sort((a, b) => a - b);

  return (
    <div ref={scroller} className="cv-src-scroll" tabIndex={0} role="group" aria-label={label} onScroll={look}>
      <div
        className="cv-src-column" style={{ width, height: col.height }}
        onFocus={({ target }) => {
          const page = target.closest<HTMLElement>("[data-fields]")?.dataset.fields;
          setHeld(page ? Number(page) - 1 : null);
        }}
        // Let go only when the keys go elsewhere: not to the next field, nor to another window, from which one comes back.
        onBlur={({ target, currentTarget, relatedTarget }) => {
          if (document.activeElement !== target && !currentTarget.contains(relatedTarget)) setHeld(null);
        }}
      >
        {room.width > 0 && shown.map((i) => (
          <Fragment key={i}>
            <PdfPage
              pdf={pdf}
              number={i + 1}
              scale={scale}
              box={boxOf(i)}
              label={pageLabel(i + 1)}
              hits={byPage.get(i + 1) ?? NONE}
              current={current?.page === i + 1 ? current : null}
              edge={edge === i + 1}
              words={words}
              answerAt={answerAt}
              onPlace={onPlace}
            />
            {over?.(i + 1, boxOf(i), scale)}
          </Fragment>
        ))}
      </div>
    </div>
  );
}

/** All pages are taken to be like the first, then each one tells its own size, by small groups. */
function useSizes(pdf: PDFDocumentProxy, first: PageSize): PageSize[] {
  const [sizes, setSizes] = useState<PageSize[]>(() => Array.from({ length: pdf.numPages }, () => first));
  useEffect(() => {
    let gone = false;
    void (async () => {
      const known = Array.from({ length: pdf.numPages }, () => first);
      let differs = false;
      for (let i = 1; i < pdf.numPages && !gone; i += 1) {
        try {
          const { width, height } = (await pdf.getPage(i + 1)).getViewport({ scale: 1 });
          if (Math.abs(width - first.width) > 0.5 || Math.abs(height - first.height) > 0.5) {
            known[i] = { width, height };
            differs = true;
          }
        } catch {
          // A page that is damaged keeps the size of the first.
        }
        if (differs && (i % 50 === 0 || i === pdf.numPages - 1) && !gone) {
          setSizes([...known]);
          differs = false;
        }
      }
    })();
    return () => { gone = true; };
  }, [pdf, first]);
  return sizes;
}
