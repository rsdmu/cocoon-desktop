import { useEffect } from "react";

/** Under this part of the window, what is missing is the keyboard and not a bar of the browser. */
const KEYBOARD = 0.78;

function typing(): boolean {
  const at = document.activeElement;
  return at instanceof HTMLElement && (at.isContentEditable || at.matches("input, textarea, select"));
}

/**
 * iOS lays its keyboard over the page without telling the layout. The height really seen goes in
 * `--sh-height`, its start in `--sh-from`, and `data-keyboard` hides what is not needed to write.
 */
export function useKeyboardRoom(): void {
  useEffect(() => {
    const seen = window.visualViewport;
    if (!seen) return;
    const root = document.documentElement;
    const measure = () => {
      // Two fingers zoomed the page: the person reads closer, nothing should move.
      if (seen.scale > 1.01) return;
      const short = seen.height < root.clientHeight - 1 || seen.offsetTop > 0;
      if (short) {
        root.style.setProperty("--sh-height", `${Math.round(seen.height)}px`);
        root.style.setProperty("--sh-from", `${Math.round(seen.offsetTop)}px`);
      } else {
        root.style.removeProperty("--sh-height");
        root.style.removeProperty("--sh-from");
      }
      root.toggleAttribute("data-keyboard", typing() && seen.height < window.screen.height * KEYBOARD && window.matchMedia("(pointer: coarse)").matches);
    };
    measure();
    seen.addEventListener("resize", measure);
    seen.addEventListener("scroll", measure);
    document.addEventListener("focusin", measure);
    document.addEventListener("focusout", measure);
    return () => {
      seen.removeEventListener("resize", measure);
      seen.removeEventListener("scroll", measure);
      document.removeEventListener("focusin", measure);
      document.removeEventListener("focusout", measure);
      root.removeAttribute("data-keyboard");
      root.style.removeProperty("--sh-height");
      root.style.removeProperty("--sh-from");
    };
  }, []);
}
