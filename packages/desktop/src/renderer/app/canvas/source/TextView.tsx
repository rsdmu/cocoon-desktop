import { useEffect, useImperativeHandle, useRef, type ReactNode, type Ref } from "react";
import type { SourcePage } from "@cocoon/shared";
import { sourceWords } from "../../../i18n/source.js";
import { useT } from "../../../i18n/index.js";
import { State, Status } from "@cocoon/kit";
import type { Hit } from "./find.js";
import type { ViewHandle } from "./PdfView.js";

export interface TextViewProps {
  pages: SourcePage[];
  label: string;
  hits: Hit[];
  current: Hit | null;
  edge: number | null;
  onPage: (page: number) => void;
  ref: Ref<ViewHandle>;
}

/** The words found on this computer, page by page, on one sheet to read. */
export function TextView({ pages, label, hits, current, edge, onPage, ref }: TextViewProps) {
  const t = useT(sourceWords);
  const scroller = useRef<HTMLDivElement>(null);

  const goTo = (page: number) =>
    scroller.current?.querySelector(`[data-page="${page}"]`)?.scrollIntoView?.({ block: "start" });
  useImperativeHandle(ref, () => ({ goTo, fit: () => undefined }), []);

  useEffect(() => {
    if (current) scroller.current?.querySelector("mark[data-current]")?.scrollIntoView?.({ block: "center" });
  }, [current]);

  const look = () => {
    const el = scroller.current;
    if (!el) return;
    const line = el.getBoundingClientRect().top + el.clientHeight / 3;
    let seen = pages[0]?.number ?? 1;
    for (const part of el.querySelectorAll<HTMLElement>("[data-page]")) {
      if (part.getBoundingClientRect().top > line) break;
      seen = Number(part.dataset.page);
    }
    onPage(seen);
  };

  const empty = pages.every((page) => !page.text.trim());
  return (
    <div ref={scroller} className="cv-src-scroll" tabIndex={0} role="group" aria-label={label} onScroll={look}>
      {empty ? (
        <State kind="empty" scene="none" title={t("noTextAll")} line={t("noTextAllLine")} />
      ) : (
        <div className="cv-src-text">
          {pages.map((page) => (
            <section key={page.number} data-page={page.number} data-edge={edge === page.number || undefined}>
              <header>
                <h3>{t("pageOf", { page: page.number, count: pages.length })}</h3>
                {page.ocr && <Status tone="warning" label={t("ocr")} />}
              </header>
              {page.text.trim()
                ? <p>{marked(page.text, hits.filter((hit) => hit.page === page.number), current)}</p>
                : <p className="cv-src-none">{t("noText")}</p>}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function marked(text: string, hits: Hit[], current: Hit | null): ReactNode[] {
  const out: ReactNode[] = [];
  let from = 0;
  for (const hit of hits) {
    if (hit.start < from) continue;
    out.push(text.slice(from, hit.start));
    out.push(<mark key={hit.start} data-current={hit === current || undefined}>{text.slice(hit.start, hit.end)}</mark>);
    from = hit.end;
  }
  out.push(text.slice(from));
  return out;
}
