import { memo, useEffect, useRef, useState } from "react";
import type { Hit } from "./find.js";
import { sharpness } from "./layout.js";
import { boxesOf, type Box } from "./marks.js";
import { AnnotationMode, TextLayer, type PDFDocumentProxy, type PageWords } from "./pdf.js";

export interface PdfPageProps {
  pdf: PDFDocumentProxy;
  number: number;
  /** Pixels of the screen for one point of the file. */
  scale: number;
  box: { top: number; left: number; width: number; height: number };
  label: string;
  hits: Hit[];
  current: Hit | null;
  /** The whole page is what was asked for. */
  edge: boolean;
  words: (page: number) => Promise<PageWords>;
  answerAt: (hit: Hit) => Box | null;
  /** The words asked for stand at this height of the page, 0 to 1. */
  onPlace: (page: number, hit: Hit, part: number) => void;
}

/** While one scrolls fast or zooms, nothing is drawn for a moment. */
const SETTLE = 90;

/** One sheet: the picture, the marks, and over them the words that can be selected. */
export const PdfPage = memo(function PdfPage({ pdf, number, scale, box, label, hits, current, edge, words, answerAt, onPlace }: PdfPageProps) {
  const sheet = useRef<HTMLElement>(null);
  const picture = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [text, setText] = useState<{ words: PageWords; divs: HTMLElement[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [boxes, setBoxes] = useState<Array<{ hit: Hit; boxes: Box[] }>>([]);

  // The picture. The old one stays, stretched, until the new one is ready.
  useEffect(() => {
    let gone = false;
    let task: { cancel: () => void } | null = null;
    const start = setTimeout(async () => {
      const canvas = document.createElement("canvas");
      try {
        const page = await pdf.getPage(number);
        if (gone) return;
        const size = page.getViewport({ scale });
        const sharp = sharpness(size.width, size.height, window.devicePixelRatio || 1);
        const viewport = page.getViewport({ scale: scale * sharp });
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        // With what was written over the page: the answers of a form, a stamp, words underlined.
        const drawing = page.render({ canvas, viewport, annotationMode: AnnotationMode.ENABLE });
        task = drawing;
        await drawing.promise;
        if (gone) return;
        setFailed(false);
        release(picture.current);
        picture.current?.replaceChildren(canvas);
      } catch {
        canvas.width = canvas.height = 0;
        if (!gone) setFailed(true);
      }
    }, SETTLE);
    return () => {
      gone = true;
      clearTimeout(start);
      task?.cancel();
    };
  }, [pdf, number, scale]);

  // A page that leaves gives its memory back at once: a canvas is not freed before long otherwise.
  useEffect(() => {
    const holder = picture.current;
    return () => {
      release(holder);
      void pdf.getPage(number).then((page) => page.cleanup()).catch(() => undefined);
    };
  }, [pdf, number]);

  // The words. They follow the scale through CSS and are made once.
  useEffect(() => {
    const container = layer.current;
    if (!container) return;
    let gone = false;
    let made: TextLayer | null = null;
    const start = setTimeout(async () => {
      try {
        const page = await pdf.getPage(number);
        const found = await words(number);
        if (gone) return;
        made = new TextLayer({ textContentSource: page.streamTextContent(), container, viewport: page.getViewport({ scale: 1 }) });
        await made.render();
        if (gone) return;
        const end = document.createElement("div");
        end.className = "cv-src-end";
        container.append(end);
        setText({ words: found, divs: made.textDivs });
      } catch {
        // Without its words the page is still there to be read.
      }
    }, SETTLE);
    return () => {
      gone = true;
      clearTimeout(start);
      made?.cancel();
      container.replaceChildren();
      setText(null);
    };
  }, [pdf, number, words]);

  useEffect(() => {
    if (!text || !sheet.current) return;
    const all = current && !hits.includes(current) ? [...hits, current] : hits;
    const frame = sheet.current;
    const next = all.map((hit) => {
      const answer = answerAt(hit);
      return { hit, boxes: answer ? [answer] : boxesOf(frame, text.divs, text.words, hit.start, hit.end) };
    });
    setBoxes(next);
  }, [text, hits, current, answerAt]);

  const place = boxes.find((one) => one.hit === current)?.boxes[0];
  useEffect(() => {
    if (current && place) onPlace(number, current, place.top / 100);
  }, [current, place, number, onPlace]);

  const found = Boolean(place);
  // A scan has no words of its own: its edge says where the words were found.
  const around = edge || (current !== null && text !== null && !found);

  return (
    <section
      ref={sheet}
      className="cv-src-sheet light"
      aria-label={label}
      data-page={number}
      data-edge={around || undefined}
      data-failed={failed || undefined}
      style={{ ...box, ["--total-scale-factor" as string]: scale }}
    >
      <div ref={picture} className="cv-src-picture" aria-hidden="true" />
      <div className="cv-src-marks" aria-hidden="true">
        {boxes.flatMap(({ hit, boxes: parts }) =>
          parts.map((part, i) => (
            <i
              key={`${hit.start}-${i}`}
              data-current={hit === current || undefined}
              style={{ left: `${part.left}%`, top: `${part.top}%`, width: `${part.width}%`, height: `${part.height}%` }}
            />
          )),
        )}
      </div>
      <div ref={layer} className="cv-src-words" />
    </section>
  );
});

function release(holder: HTMLElement | null) {
  for (const old of holder?.querySelectorAll("canvas") ?? []) old.width = old.height = 0;
}
