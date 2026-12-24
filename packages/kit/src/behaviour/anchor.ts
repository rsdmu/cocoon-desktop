/**
 * A place beside something, inside the part of the window that is really seen.
 *
 * `useAnchor(ref, { to })` puts a menu or a popover next to its anchor, turns it over when the
 * other side alone has the room, slides it back into the window, gives it the height that is left
 * (it scrolls inside) and the point its opening grows from. It follows scroll, size, and the
 * on-screen keyboard. An anchor in a bar: the bar carries `data-anchor-edge`, and the distance is
 * counted from the bar.
 */
import { useLayoutEffect, type RefObject } from "react";

export type AnchorSide = `${"top" | "bottom" | "left" | "right"}-${"start" | "center" | "end"}`;
export interface Box { left: number; top: number; right: number; bottom: number }
export type AnchorTo = Element | Box | null | undefined;
export interface AnchorOptions {
  to: AnchorTo;
  side?: AnchorSide;
  /** From the anchor, in px. 4 when it is not given. */
  gap?: number;
  /** As wide as the anchor at least: a list under its field. */
  wide?: boolean;
  /** Off: the style of the part places it (a sheet on a phone). */
  off?: boolean;
}
export interface Placed { left: number; top: number; side: string; maxHeight: number; originX: number; originY: number }

const clamp = (value: number, least: number, most: number): number => Math.max(least, Math.min(value, most));
const OPPOSITE = { top: "bottom", bottom: "top", left: "right", right: "left" } as const;

/** Where a box of `size` goes in `view`. No page is read here. */
export function placeBeside(ask: {
  anchor: Box; edge?: Box; size: { width: number; height: number }; view: Box; side?: AnchorSide; gap?: number; margin?: number;
}): Placed {
  const { anchor, size, view, side = "bottom-start", gap = 0, margin = 0 } = ask;
  const edge = ask.edge ?? anchor;
  const [asked, align] = side.split("-") as [keyof typeof OPPOSITE, "start" | "center" | "end"];
  const far: Box = { left: view.left + margin, top: view.top + margin, right: view.right - margin, bottom: view.bottom - margin };
  const upright = asked === "top" || asked === "bottom";
  const room = (on: keyof typeof OPPOSITE): number =>
    ({ top: edge.top - far.top, bottom: far.bottom - edge.bottom, left: edge.left - far.left, right: far.right - edge.right })[on] - gap;
  const need = upright ? size.height : size.width;
  const other = OPPOSITE[asked];
  const on = room(asked) >= need || room(other) <= room(asked) ? asked : other;

  const most = Math.max(0, far.bottom - far.top);
  const maxHeight = upright ? clamp(room(on), 0, most) : most;
  const height = Math.min(size.height, maxHeight);
  const [from, to, long] = upright ? [anchor.left, anchor.right, size.width] : [anchor.top, anchor.bottom, height];
  const across = align === "start" ? from : align === "end" ? to - long : (from + to - long) / 2;
  const away = { bottom: edge.bottom + gap, top: edge.top - gap - height, right: edge.right + gap, left: edge.left - gap - size.width }[on];
  const left = clamp(upright ? across : away, far.left, Math.max(far.left, far.right - size.width));
  const top = clamp(upright ? away : across, far.top, Math.max(far.top, far.bottom - height));
  const line = align === "start" ? from : align === "end" ? to : (from + to) / 2;
  return {
    left, top, side: on, maxHeight,
    originX: upright ? clamp(line - left, 0, size.width) : on === "right" ? 0 : size.width,
    originY: upright ? (on === "bottom" ? 0 : height) : clamp(line - top, 0, height),
  };
}

function viewNow(): Box {
  const seen = window.visualViewport;
  const [left, top] = [seen?.offsetLeft ?? 0, seen?.offsetTop ?? 0];
  return { left, top, right: left + (seen?.width ?? window.innerWidth), bottom: top + (seen?.height ?? window.innerHeight) };
}

const WRITTEN = ["position", "left", "top", "max-height", "min-width", "transform-origin"];

export function useAnchor(ref: RefObject<HTMLElement | null>, { to, side = "bottom-start", gap = 4, wide = false, off = false }: AnchorOptions): void {
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || !to || off) return;
    let frame = 0;
    const place = (): void => {
      frame = 0;
      if (to instanceof Element && !to.isConnected) return;
      const anchor = to instanceof Element ? to.getBoundingClientRect() : to;
      const bar = to instanceof Element ? to.closest("[data-anchor-edge]") : null;
      const { style } = node;
      style.position = "fixed";
      style.minWidth = wide ? `${anchor.right - anchor.left}px` : "";
      // Its whole height, before it is given less.
      const scrolled = node.scrollTop;
      style.maxHeight = "none";
      const placed = placeBeside({
        anchor, edge: bar?.getBoundingClientRect(), size: { width: node.offsetWidth, height: node.offsetHeight },
        view: viewNow(), side, gap, margin: 8,
      });
      style.left = `${Math.round(placed.left)}px`;
      style.top = `${Math.round(placed.top)}px`;
      style.maxHeight = `${Math.floor(placed.maxHeight)}px`;
      style.transformOrigin = `${Math.round(placed.originX)}px ${Math.round(placed.originY)}px`;
      node.dataset.side = placed.side;
      node.scrollTop = scrolled;
    };
    const later = (): void => {
      frame ||= requestAnimationFrame(place);
    };
    const onScroll = ({ target }: Event): void => {
      // Its own list scrolling moves nothing.
      if (!(target instanceof Node && node.contains(target))) later();
    };
    place();
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(later);
    watch?.observe(node);
    if (to instanceof Element) watch?.observe(to);
    window.addEventListener("resize", later);
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    window.visualViewport?.addEventListener("resize", later);
    window.visualViewport?.addEventListener("scroll", later);
    return () => {
      cancelAnimationFrame(frame);
      watch?.disconnect();
      window.removeEventListener("resize", later);
      window.removeEventListener("scroll", onScroll, { capture: true });
      window.visualViewport?.removeEventListener("resize", later);
      window.visualViewport?.removeEventListener("scroll", later);
      for (const name of WRITTEN) node.style.removeProperty(name);
    };
  }, [ref, to, side, gap, wide, off]);
}
