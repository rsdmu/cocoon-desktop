import { useSyncExternalStore, type CSSProperties } from "react";
import type { MarkProps, PixelsProps, WordmarkProps } from "./props.js";
import "./Pixels.css";

/** The turn of each pixel, row by row: from the corner, round the edge, to the middle. */
const SPIRAL = [0, 1, 2, 7, 8, 3, 6, 5, 4];

/**
 * A wait with no measure: nine pixels lit one after the other, in a spiral. They take the ink of
 * the text beside them and say nothing themselves, unless they stand alone: give them a `label`.
 */
export function Pixels({ label }: PixelsProps) {
  const read = label ? ({ role: "img", "aria-label": label } as const) : ({ "aria-hidden": true } as const);
  return (
    <span className="ct-pixels" {...read}>
      {SPIRAL.map((turn, place) => (
        <i key={place} style={{ "--turn": turn } as CSSProperties} />
      ))}
    </span>
  );
}

const LETTER = [
  "..#####....",
  ".##...##...",
  "##.........",
  "##.........",
  "##.........",
  "##.........",
  "##.........",
  ".##...##...",
  "..#####....",
]
  .flatMap((row, y) => [...row.matchAll(/#+/g)].map((run) => `M${run.index} ${y}h${run[0].length}v1h-${run[0].length}z`))
  .join("");
const DOTS = [1, 4, 7];

const onResize = (changed: () => void) => {
  window.addEventListener("resize", changed);
  return () => window.removeEventListener("resize", changed);
};

/** The side of a cell that falls on whole pixels of this screen: at 125 % a mark stays sharp. */
function useCell(wanted: number): number {
  const density = useSyncExternalStore(onResize, () => window.devicePixelRatio || 1, () => 1);
  return Math.max(1, Math.round(wanted * density)) / density;
}

/** The mark of Cocoon, 11 cells by 9. While one waits, its three dots light up in turn. */
export function Mark({ cell = 2, waiting = false }: MarkProps) {
  const side = useCell(cell);
  return (
    <svg
      className={waiting ? "ct-mark ct-mark-waiting" : "ct-mark"}
      width={11 * side}
      height={9 * side}
      viewBox="0 0 11 9"
      fill="currentColor"
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
    >
      <path d={LETTER} />
      {DOTS.map((y, turn) => (
        <rect key={y} x="10" y={y} width="1" height="1" style={{ "--turn": turn } as CSSProperties} />
      ))}
    </svg>
  );
}

export function Wordmark({ waiting, className, style }: WordmarkProps) {
  return (
    <span className={className ? `ct-wordmark ${className}` : "ct-wordmark"} style={style} translate="no">
      <Mark waiting={waiting} />
      <span>Cocoon</span>
    </span>
  );
}
