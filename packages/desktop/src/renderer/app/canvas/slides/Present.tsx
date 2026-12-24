import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Slide } from "@cocoon/shared";
import { IconButton } from "@cocoon/kit";
import { useT } from "../../../i18n/index.js";
import { slidesWords } from "../../../i18n/slides.js";
import { SlideView } from "./SlideView.js";
import "./Present.css";

const REST = 2500;

/** The slides alone, over everything. The full screen is asked for; without it (a phone) the page is covered all the same. */
export function Present({ slides, from, onClose }: { slides: Slide[]; from: string; onClose: (at: string) => void }) {
  const t = useT(slidesWords);
  const root = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(() => Math.max(0, slides.findIndex((s) => s.id === from)));
  const [awake, setAwake] = useState(true);
  const down = useRef<{ x: number; y: number } | null>(null);
  const last = slides.length - 1;
  const place = Math.min(at, last);

  const latest = useRef({ place, slides, onClose });
  latest.current = { place, slides, onClose };
  const close = useCallback(() => {
    const now = latest.current;
    now.onClose(now.slides[now.place]?.id ?? "");
  }, []);
  const go = useCallback((step: number) => setAt((now) => Math.max(0, Math.min(latest.current.slides.length - 1, now + step))), []);

  useEffect(() => {
    const el = root.current;
    const before = document.activeElement as HTMLElement | null;
    el?.focus();
    let full = false;
    el?.requestFullscreen?.().then(() => { full = true; }).catch(() => undefined);
    // In full screen Escape goes to the browser: leaving it ends the presentation.
    const left = () => { if (full && !document.fullscreenElement) close(); };
    document.addEventListener("fullscreenchange", left);
    return () => {
      document.removeEventListener("fullscreenchange", left);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      before?.focus?.();
    };
  }, [close]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const onButton = (event.target as HTMLElement | null)?.closest?.("button");
      const step = { ArrowRight: 1, ArrowDown: 1, PageDown: 1, ArrowLeft: -1, ArrowUp: -1, PageUp: -1, Backspace: -1 }[event.key]
        ?? ((event.key === " " || event.key === "Enter") && !onButton ? (event.shiftKey ? -1 : 1) : 0);
      if (event.key === "Escape") close();
      else if (event.key === "Home") setAt(0);
      else if (event.key === "End") setAt(latest.current.slides.length - 1);
      else if (step) go(step);
      else if (event.key === "Tab") {
        // The focus stays among the buttons of the presentation.
        const buttons = [...(root.current?.querySelectorAll<HTMLElement>("button:not([disabled])") ?? [])];
        const now = buttons.indexOf(document.activeElement as HTMLElement);
        setAwake(true);
        buttons[(now + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
      } else return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [close, go]);

  useEffect(() => {
    if (!awake) return;
    const timer = setTimeout(() => setAwake(false), REST);
    return () => clearTimeout(timer);
  }, [awake, place]);

  const slide = slides[place];
  if (!slide) return null;
  return createPortal(
    <div
      ref={root} className="cv-present" role="dialog" aria-modal="true" aria-label={t("presentation")} aria-describedby="cv-present-help" tabIndex={-1}
      data-awake={awake || undefined} onPointerMove={() => setAwake(true)}
      onPointerDown={(e) => { setAwake(true); down.current = { x: e.clientX, y: e.clientY }; }}
      onPointerUp={(e) => {
        const start = down.current;
        down.current = null;
        if (!start || (e.target as HTMLElement).closest("button")) return;
        const moved = e.clientX - start.x;
        if (Math.abs(moved) > 40 && Math.abs(moved) > Math.abs(e.clientY - start.y)) return go(moved < 0 ? 1 : -1);
        if (Math.abs(moved) < 10) go(e.clientX < window.innerWidth / 3 ? -1 : 1);
      }}
    >
      <p id="cv-present-help" className="cv-sr">{t("presentHelp")}</p>
      <div className="cv-present-page" inert><SlideView slide={slide} /></div>
      <p className="cv-sr" aria-live="polite">{t("slideNamed", { n: place + 1, title: slide.title || t("untitled") })}. {slide.layout === "content" || slide.layout === "two_columns" ? [...slide.bullets, ...(slide.bulletsRight ?? [])].join(". ") : ""}</p>
      <div className="cv-present-pane">
        <IconButton icon="back" label={t("previous")} why={place === 0 ? t("of", { n: 1, all: slides.length }) : undefined} onPress={() => go(-1)} />
        <span className="cv-present-count">{place + 1} / {slides.length}</span>
        <IconButton icon="chevron-right" label={t("next")} why={place === last ? t("over") : undefined} onPress={() => go(1)} />
        <span className="cv-present-line" aria-hidden="true" />
        <IconButton icon="close" label={t("close")} onPress={close} />
      </div>
    </div>,
    document.body,
  );
}
