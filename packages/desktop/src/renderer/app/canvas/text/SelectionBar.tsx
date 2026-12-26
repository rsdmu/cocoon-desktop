import { useLayoutEffect, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { textWords } from "../../../i18n/text-editor.js";
import { useT } from "../../../i18n/index.js";
import { Icon, useNarrow, useRoving } from "@cocoon/kit";
import type { EditorCore, Tools } from "./core.js";
import { Marks } from "./Marks.js";
import { StyleMenu } from "./StyleMenu.js";

export interface AskActs { ask: () => void; shorten: () => void; clearer: () => void }

interface Props { core: EditorCore; tools: Tools; host: RefObject<HTMLElement | null>; bar: RefObject<HTMLDivElement | null>; acts: AskActs; onLeave: (to: Node | null) => void }

const GAP = 8;

/** A small pane of glass on what is selected. Above it; under it on a phone, whose own menu is above. */
export function SelectionBar({ core, tools, host, bar, acts, onLeave }: Props) {
  const t = useT(textWords);
  const narrow = useNarrow();
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  useRoving(bar, { axis: "horizontal" });

  useLayoutEffect(() => {
    const put = () => {
      const found = document.getSelection();
      const box = host.current?.getBoundingClientRect();
      const own = bar.current;
      if (!box || !own || !found?.rangeCount || found.isCollapsed || !core.root?.contains(found.anchorNode)) return;
      const range = found.getRangeAt(0);
      const rects = [...(range.getClientRects?.() ?? [])].filter((r) => r.width > 0);
      // A break alone has no shape of its own: the bar still has to be reached.
      if (!rects.length) return setPlace({ left: box.left + GAP, top: Math.max(box.top, 0) + GAP });
      const first = rects[0];
      const end = rects[rects.length - 1];
      const room = scrollRoom(host.current!);
      const above = first.top - own.offsetHeight - GAP;
      const under = end.bottom + GAP;
      const top = !narrow && above >= room.top ? above : Math.min(under, room.bottom - own.offsetHeight - GAP);
      const wanted = first.left + first.width / 2 - own.offsetWidth / 2;
      const left = Math.min(Math.max(wanted, box.left + GAP), box.right - own.offsetWidth - GAP);
      setPlace({ left, top });
    };
    put();
    window.addEventListener("resize", put);
    window.addEventListener("scroll", put, true);
    return () => {
      window.removeEventListener("resize", put);
      window.removeEventListener("scroll", put, true);
    };
  }, [tools, narrow, core, host, bar]);

  // On the page itself: the sheet can be drawn larger, the bar never is.
  return createPortal(
    <div
      ref={bar}
      role="toolbar"
      aria-label={t("onSelection")}
      className="cv-glass cv-bar"
      style={place ? { left: place.left, top: place.top } : { visibility: "hidden" }}
      // The words stay selected while a button is pressed.
      onMouseDown={(event) => event.preventDefault()}
      onBlur={(event) => onLeave(event.relatedTarget)}
      onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); core.wantSel = true; core.restoreSel(); } }}
    >
      {/* On a phone the rail at the foot has them, and the room is for the words. */}
      {tools.inCell || narrow ? null : (
        <>
          <StyleMenu core={core} tools={tools} side="bottom-start"
            trigger={({ ref, onPress, expanded, name }) => (
              <button ref={ref} type="button" className="cv-bar-act cv-bar-style" aria-haspopup="menu" aria-expanded={expanded} aria-label={name ? `${t("style")}, ${name}` : t("style")} onClick={onPress}>
                {name ?? t("style")}<Icon name="chevron-down" />
              </button>
            )} />
          <Marks core={core} tools={tools} />
          <span className="cv-glass-line" aria-hidden="true" />
        </>
      )}
      <button type="button" className="cv-bar-act cv-bar-ask" onClick={acts.ask}>{t("ask")}</button>
      <button type="button" className="cv-bar-act" onClick={acts.shorten}>{t("shorten")}</button>
      <button type="button" className="cv-bar-act" onClick={acts.clearer}>{t("clearer")}</button>
    </div>,
    document.body,
  );
}

/** What can be seen between the panes that float over the top and the foot of the canvas. */
function scrollRoom(el: HTMLElement): { top: number; bottom: number } {
  const scroll = el.closest<HTMLElement>("[data-scroll]");
  if (!scroll) return { top: 0, bottom: window.innerHeight };
  const box = scroll.getBoundingClientRect();
  const style = getComputedStyle(scroll);
  return { top: box.top + parseFloat(style.paddingTop || "0"), bottom: box.bottom - parseFloat(style.paddingBottom || "0") };
}
