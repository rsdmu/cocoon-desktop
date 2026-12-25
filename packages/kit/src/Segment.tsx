import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Icon } from "./Icon.js";
import type { SegmentProps } from "./props.js";
import "./Segment.css";

/** Two to five parts of one thing, one of them shown: words, and a row of pixels that glides under the one chosen. */
export function Segment({ label, items, value, onChange, as = "radio", idBase, className, style }: SegmentProps) {
  const own = useId();
  const base = idBase ?? own;
  const strip = useRef<HTMLDivElement>(null);
  const seen = useRef<string | null>(null);
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null);
  // The pill does not move on the first paint, nor when the window changes: only on a choice.
  const [glides, setGlides] = useState(false);
  const tabs = as === "tabs";

  const parts = () => [...(strip.current?.querySelectorAll<HTMLElement>("[data-part]") ?? [])];

  const measure = useCallback(() => {
    const line = strip.current;
    const part = [...(line?.querySelectorAll<HTMLElement>("[data-part]") ?? [])].find((one) => one.dataset.part === value);
    if (!line || !part?.offsetWidth) return setPill(null);
    const { offsetLeft: left, offsetWidth: width } = part;
    setPill((old) => (old?.left === left && old.width === width ? old : { left, width }));
    // The part shown is in sight. Only the strip scrolls, never the page behind it.
    const before = left - width / 2;
    const after = left + width * 1.5 - line.clientWidth;
    if (line.scrollLeft > before) line.scrollLeft = Math.max(0, before);
    else if (line.scrollLeft < after) line.scrollLeft = after;
  }, [value]);

  useLayoutEffect(() => {
    if (seen.current !== value) setGlides(seen.current !== null);
    seen.current = value;
    measure();
  }, [value, measure]);

  useEffect(() => {
    const line = strip.current;
    if (!line || typeof ResizeObserver === "undefined") return;
    let first = true;
    const watch = new ResizeObserver(() => {
      // It calls once by itself when it starts to watch: nothing has changed then.
      if (!first) setGlides(false);
      first = false;
      measure();
    });
    watch.observe(line);
    for (const part of line.querySelectorAll("[data-part]")) watch.observe(part);
    return () => watch.disconnect();
  }, [items, measure]);

  const choose = (id: string) => {
    const item = items.find((one) => one.id === id);
    if (item && !item.why && id !== value) onChange(id);
  };

  /** A closed part takes the focus, so that its reason is read, and changes nothing. */
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const all = parts();
    const at = all.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    const last = all.length - 1;
    const down = !tabs && event.key === "ArrowDown";
    const up = !tabs && event.key === "ArrowUp";
    let to: number;
    if (event.key === "ArrowRight" || down) to = at === last ? 0 : at + 1;
    else if (event.key === "ArrowLeft" || up) to = at === 0 ? last : at - 1;
    else if (event.key === "Home") to = 0;
    else if (event.key === "End") to = last;
    else return;
    event.preventDefault();
    const part = all[to];
    part?.focus();
    if (part?.dataset.part) choose(part.dataset.part);
  };

  const reached = items.some((item) => item.id === value) ? value : items[0]?.id;

  return (
    <div
      ref={strip}
      role={tabs ? "tablist" : "radiogroup"}
      aria-label={label}
      className={["ct-segment", `is-${as}`, pill && "is-measured", className].filter(Boolean).join(" ")}
      style={style}
      onKeyDown={onKeyDown}
    >
      {pill && (
        <span
          className={glides ? "ct-segment-pill is-gliding" : "ct-segment-pill"}
          style={{ width: `calc(${pill.width}px - 2 * var(--ct-pad-word))`, transform: `translateX(${pill.left}px)` }}
          aria-hidden="true"
        />
      )}
      {items.map((item) => {
        const shown = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            id={`${base}-tab-${item.id}`}
            data-part={item.id}
            className={shown ? "ct-segment-part is-shown" : "ct-segment-part"}
            role={tabs ? "tab" : "radio"}
            aria-selected={tabs ? shown : undefined}
            aria-checked={tabs ? undefined : shown}
            aria-controls={tabs && shown && idBase ? `${base}-panel-${item.id}` : undefined}
            aria-disabled={item.why ? true : undefined}
            aria-describedby={item.why ? `${base}-why-${item.id}` : undefined}
            title={item.why}
            tabIndex={item.id === reached ? 0 : -1}
            onClick={() => choose(item.id)}
          >
            {item.icon && <Icon name={item.icon} />}
            <span>{item.label}</span>
            {item.count !== undefined && <span className="ct-segment-count">{item.count}</span>}
          </button>
        );
      })}
      {items.map((item) => item.why && <span key={item.id} hidden id={`${base}-why-${item.id}`}>{item.why}</span>)}
    </div>
  );
}
