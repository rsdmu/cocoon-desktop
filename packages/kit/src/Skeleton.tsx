import { useEffect, useState } from "react";
import type { SkeletonProps } from "./props.js";
import { cx } from "./cx.js";
import "./content.css";
import "./Skeleton.css";

const QUIET_MS = 200;
const LINES = { text: 3, row: 3, card: 3, page: 8 } as const;

/**
 * The place of what is being read, until it is there. Its room is kept from the first moment;
 * the boxes show only when the answer takes more than 200 ms. Never for a refresh or a save.
 */
export function Skeleton({ lines, shape = "text", label, className, style }: SkeletonProps) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), QUIET_MS);
    return () => clearTimeout(timer);
  }, []);
  const count = Math.max(1, lines ?? LINES[shape]);
  const pieces = Array.from({ length: count }, (_, index) => index);
  const two = <span className="ct-skeleton-lines"><i className="ct-skeleton-line" /><i className="ct-skeleton-line is-short" /></span>;
  return (
    <div className={cx("ct-skeleton", !shown && "is-quiet", className)} style={style} data-shape={shape}>
      <span className="ct-unseen" role="status">{shown ? label : ""}</span>
      <div className="ct-skeleton-pieces" aria-hidden="true">
        {shape === "page" ? <i className="ct-skeleton-title" /> : null}
        {pieces.map((index) => (
          <div key={index} className="ct-skeleton-piece">
            {shape === "row" ? <><i className="ct-skeleton-start" />{two}</>
              : shape === "card" ? <><i className="ct-skeleton-picture" />{two}</>
              : <i className="ct-skeleton-line" />}
          </div>
        ))}
      </div>
    </div>
  );
}
