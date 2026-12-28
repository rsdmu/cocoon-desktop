import { useCallback, useEffect, useRef, useState } from "react";
import { hear, sought } from "../areas.js";
import { answerCommands } from "./commands.js";

const FIELD = "textarea, [contenteditable='true'], input:not([type='hidden']):not([type='file'])";
const PAGE = "[data-canvas-focus], [contenteditable='true'], [role='grid']";

/** On the next frame: what was hidden can take the focus only once it is shown. */
function focusIn(place: HTMLElement | null, wanted: string): void {
  requestAnimationFrame(() => {
    if (!place || place.contains(document.activeElement)) return;
    (place.querySelector<HTMLElement>(wanted) ?? place).focus({ preventScroll: true });
  });
}

/** What is told at the foot of the window stands over the request, never on it. */
function keepFootFree(foot: HTMLElement): () => void {
  const { style } = document.documentElement;
  const measure = () => style.setProperty("--ct-room-foot", `${Math.round(window.innerHeight - foot.getBoundingClientRect().top)}px`);
  measure();
  window.addEventListener("resize", measure);
  const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
  watch?.observe(foot);
  return () => {
    window.removeEventListener("resize", measure);
    watch?.disconnect();
    style.removeProperty("--ct-room-foot");
  };
}

/** One page: the document, and at its foot what Cocoon says and what one asks. `earlier`: the requests before are shown. */
export function usePage(hasWork: boolean) {
  const [earlier, setEarlier] = useState(() => sought().length > 0);
  const foot = useRef<HTMLElement>(null);
  const page = useRef<HTMLElement>(null);

  useEffect(() => {
    if (hasWork && foot.current) return keepFootFree(foot.current);
  }, [hasWork]);

  // Asked to see a place of the document: nothing stands over it.
  const close = useCallback(() => setEarlier(false), []);
  useEffect(() => hear("reveal", close), [close]);
  useEffect(() => hear("citation", close), [close]);
  // A message is looked for among the requests before.
  useEffect(() => {
    const show = () => { if (sought().length) setEarlier(true); };
    window.addEventListener("hashchange", show);
    return () => window.removeEventListener("hashchange", show);
  }, []);
  useEffect(
    () =>
      answerCommands((command) => {
        const toPage = () => focusIn(page.current, PAGE);
        if (command === "focusCanvas" && hasWork) toPage();
        else if (command !== "focusChat") return false;
        // Pressed from the request itself, the same keys go back to the document.
        else if (hasWork && foot.current?.contains(document.activeElement)) toPage();
        else focusIn(foot.current, FIELD);
        return true;
      }),
    [hasWork],
  );

  return { earlier: earlier && hasWork, setEarlier, foot, page };
}
