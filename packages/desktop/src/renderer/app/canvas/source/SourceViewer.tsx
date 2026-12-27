import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { sourceWords } from "../../../i18n/source.js";
import { useT } from "../../../i18n/index.js";
import { Button, State, matchKeys } from "@cocoon/kit";
import type { EditorProps } from "../../areas.js";
import { AskHere } from "./AskHere.js";
import { Fields } from "./Fields.js";
import { ImageView } from "./ImageView.js";
import type { ViewHandle } from "./PdfView.js";
import { SourceBar, type Mode } from "./SourceBar.js";
import { TextView } from "./TextView.js";
import type { Hit } from "./find.js";
import { inPlace } from "./marks.js";
import type { PDFDocumentProxy, PageWords } from "./pdf.js";
import { useAnswers, writtenIn } from "./useAnswers.js";
import { useFind, type Find } from "./useFind.js";
import { useForm } from "./useForm.js";
import { useGoal } from "./useGoal.js";
import { useSource } from "./useSource.js";
import "./SourceViewer.css";

const NONE: Hit[] = [];

/** A PDF, a scan or an image: read, searched, quoted; written in only where a form asks. */
export function SourceViewer({ doc, changeSets, readOnly }: EditorProps) {
  const t = useT(sourceWords);
  const content = doc.content.kind === "source" ? doc.content : null;
  const mime = content?.mime ?? "";
  const image = mime.startsWith("image/");
  const texts = useMemo(() => content?.pages ?? [], [content]);
  const { source, again } = useSource(doc.id, mime);
  const [chosen, setMode] = useState<Mode>("page");
  const [page, setPage] = useState(1);
  const [fitted, setFitted] = useState(false);
  const [turned, setTurned] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const view = useRef<ViewHandle>(null);
  const seen = useRef(1);

  const hasText = texts.some((one) => one.text.trim());
  const failed = source.state === "failed";
  const mode: Mode = failed && chosen === "page" ? "page" : chosen;
  const pdf = source.state === "pdf" ? source.pdf : null;
  const count = mode === "text" ? texts.length : pdf ? pdf.numPages : image ? 1 : texts.length;
  const ready = mode === "text" || source.state === "pdf" || source.state === "image";

  const words = useWords(pdf);
  const answers = useAnswers(doc);
  /** The words as they are shown: those of the file, or those found on this computer. */
  const textOf = useCallback(async (number: number) => {
    const page = texts.find((one) => one.number === number)?.text ?? "";
    if (mode !== "page" || !pdf) return page;
    const own = (await words(number)).text;
    return answers.after(number, own.trim() ? own : page);
  }, [mode, pdf, words, texts, answers]);

  const ordered = useCallback(
    async (number: number, hits: Hit[]) => (mode === "page" && hits.length > 1 ? inPlace(hits, await words(number), answers.at) : hits),
    [mode, words, answers],
  );

  const onPage = useCallback((next: number) => {
    seen.current = next;
    setPage(next);
  }, []);
  const goTo = useCallback((next: number) => {
    onPage(next);
    view.current?.goTo(next);
  }, [onPage]);

  const { goal, told, forget } = useGoal(doc, ready ? count : 0, textOf, answers.quoted, goTo);
  const pageNow = useCallback(() => seen.current, []);
  const find: Find = useFind(count, textOf, ordered, writtenIn(doc), pageNow, (hit) => {
    forget();
    // The only match, asked for again: one may have scrolled away from it.
    if (hit.page !== seen.current || find.hits.length === 1) goTo(hit.page);
  });

  const toSheet = useCallback(() => {
    forget();
    setMode("page");
  }, [forget]);
  const form = useForm(doc, changeSets, mode === "page" && pdf !== null, view, toSheet);

  const { open: finding, setOpen, go } = find;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      // The browser would only search the few pages that are drawn.
      if (matchKeys(event, "Mod+F")) {
        event.preventDefault();
        setOpen(true);
        root.current?.querySelector<HTMLInputElement>(".cv-src-bar input[type=search]")?.select();
      } else if (finding && matchKeys(event, "Mod+G")) {
        event.preventDefault();
        go(1);
      } else if (finding && matchKeys(event, "Mod+Shift+G")) {
        event.preventDefault();
        go(-1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [finding, setOpen, go]);

  // From one view to the other, the same page.
  const changeMode = (next: Mode) => {
    const at = seen.current;
    forget();
    setMode(next);
    requestAnimationFrame(() => goTo(at));
  };

  const hits = finding ? find.hits : goal?.hit ? [goal.hit] : NONE;
  const current = goal?.hit ?? (finding ? (find.hits[find.at] ?? null) : null);
  const edge = goal && !goal.hit ? goal.page : null;
  const label = t(image ? "picture" : "pages", { title: doc.title });

  return (
    <div ref={root} className="cv-src" onPointerDown={selecting}>
      {mode === "text" ? (
        <TextView ref={view} pages={texts} label={label} hits={hits} current={current} edge={edge} onPage={onPage} />
      ) : source.state === "pdf" ? (
        <source.View
          ref={view} pdf={source.pdf} first={source.first} label={label}
          pageLabel={(number) => t("pageOf", { page: number, count })}
          hits={hits} current={current} edge={edge} words={words} answerAt={answers.at} onPage={onPage} onFitted={setFitted}
          over={form.fields.length ? (number, box, scale) => <Fields page={number} box={box} scale={scale} form={form} readOnly={readOnly} /> : undefined}
        />
      ) : source.state === "image" ? (
        <ImageView ref={view} url={source.url} size={source.size} turned={turned} label={label} edge={edge !== null || current !== null} onFitted={setFitted} />
      ) : (
        <div className="cv-src-scroll">
          {source.state === "failed" ? (
            <State
              kind="failed" scene="none" title={t(source.why)} line={t(`${source.why}Line`)}
              acts={
                <>
                  {source.why === "absent" && <Button onPress={again}>{t("again")}</Button>}
                  {hasText && <Button kind="quiet" onPress={() => changeMode("text")}>{t("seeText")}</Button>}
                </>
              }
            />
          ) : (
            <State kind="wait" scene="none" title={t("waiting")} />
          )}
        </div>
      )}
      {ready && (
        <SourceBar
          root={root} image={image} mode={mode} onMode={changeMode} textOnly={failed}
          page={Math.min(page, Math.max(1, count))} count={count} onPage={(next) => { forget(); goTo(next); }}
          fitted={fitted} onFit={() => view.current?.fit()} onTurn={() => setTurned((now) => (now + 90) % 360)} find={find}
        />
      )}
      {ready && <AskHere docId={doc.id} root={root} />}
      <span className="cv-src-said" role="status">{told}</span>
    </div>
  );
}

/** The words of each page are asked for once. */
function useWords(pdf: PDFDocumentProxy | null): (page: number) => Promise<PageWords> {
  return useMemo(() => {
    const known = new Map<number, Promise<PageWords>>();
    return (page: number) => {
      let found = known.get(page);
      if (!found) {
        found = pdf ? import("./pdf.js").then(({ readWords }) => readWords(pdf, page)) : Promise.resolve({ text: "", starts: [], spots: [] });
        known.set(page, found);
      }
      return found;
    };
  }, [pdf]);
}

/**
 * The pieces of a text layer stand apart: between two of them the browser would select to the end of
 * the page. While one drags, an empty part placed just after the piece under the hand stops it.
 */
function selecting(event: { target: EventTarget }) {
  const layer = event.target instanceof Element ? event.target.closest<HTMLElement>(".cv-src-words") : null;
  if (!layer) return;
  let last: Range | null = null;
  const follow = () => {
    const now = document.getSelection();
    if (!now || now.rangeCount === 0 || now.isCollapsed) return;
    const range = now.getRangeAt(0);
    const start = Boolean(last && range.compareBoundaryPoints(Range.END_TO_END, last) === 0 && range.compareBoundaryPoints(Range.START_TO_START, last) !== 0);
    last = range.cloneRange();
    const node = start ? range.startContainer : range.endContainer;
    const piece = node instanceof Text ? node.parentElement : null;
    const end = piece?.closest(".cv-src-words")?.querySelector(".cv-src-end");
    if (piece && end) piece.parentElement?.insertBefore(end, start ? piece : piece.nextSibling);
  };
  const stop = () => {
    document.removeEventListener("selectionchange", follow);
    window.removeEventListener("pointerup", stop);
    window.removeEventListener("pointercancel", stop);
    for (const one of document.querySelectorAll(".cv-src-words.is-selecting")) {
      one.classList.remove("is-selecting");
      const end = one.querySelector(".cv-src-end");
      if (end) one.append(end);
    }
  };
  for (const one of layer.closest(".cv-src")?.querySelectorAll(".cv-src-words") ?? []) one.classList.add("is-selecting");
  document.addEventListener("selectionchange", follow);
  window.addEventListener("pointerup", stop);
  window.addEventListener("pointercancel", stop);
}
