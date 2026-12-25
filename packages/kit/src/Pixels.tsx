import type { CSSProperties } from "react";
import type { PixelsProps, WordmarkProps } from "./props.js";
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

/** The name of Cocoon, in its own letters. Its C in square cells is the icon of the app, not repeated in the window. */
export function Wordmark({ className, style }: WordmarkProps) {
  return (
    <span className={className ? `ct-wordmark ${className}` : "ct-wordmark"} style={style} translate="no">Cocoon</span>
  );
}
