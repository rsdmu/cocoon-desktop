import { useLayoutEffect, useRef, useState, type RefObject } from "react";

export interface Room { width: number; top: number; bottom: number }

/** What the frame leaves free, in pixels: the padding of the scrolled part is made of the `--cv-room-…` names. */
export function useRoom(): { scroller: RefObject<HTMLDivElement | null>; room: Room } {
  const scroller = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<Room>({ width: 0, top: 0, bottom: 0 });
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => {
      const style = getComputedStyle(el);
      const size = (value: string) => Number.parseFloat(value) || 0;
      const next = {
        width: Math.max(0, el.clientWidth - size(style.paddingLeft) - size(style.paddingRight)),
        top: size(style.paddingTop),
        bottom: size(style.paddingBottom),
      };
      setRoom((old) => (old.width === next.width && old.top === next.top && old.bottom === next.bottom ? old : next));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return { scroller, room };
}
