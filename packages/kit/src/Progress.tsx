import type { CSSProperties } from "react";
import type { ProgressProps } from "./props.js";
import { usePageLanguage } from "./words.js";
import { cx } from "./cx.js";
import { tagOf } from "./behaviour/keys.js";
import "./Progress.css";

const SQUARES = 24;

/**
 * How far a thing is, as a row of squares. `value` goes from 0 to 1 and is a real measure;
 * `null`: nothing measures it, and a light runs along the row instead of a figure.
 */
export function Progress({ label, value, line, className, style }: ProgressProps) {
  const locale = usePageLanguage();
  const share = value === null || !Number.isFinite(value) ? null : Math.min(1, Math.max(0, value));
  // Rounded down: « 100 % » is said only when it is over.
  const percent = share === null ? null : Math.floor(share * 100 + 1e-9);
  const words = percent === null ? undefined : new Intl.NumberFormat(tagOf(locale), { style: "percent" }).format(percent / 100);
  const filled = share === null ? 0 : Math.floor(share * SQUARES + 1e-9);
  return (
    <div className={cx("ct-progress", className)} style={style}>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent ?? undefined}
        aria-valuetext={words}
      >
        <div className="ct-progress-head">
          <span className="ct-progress-label">{label}</span>
          {words ? <span className="ct-progress-figure">{words}</span> : null}
        </div>
        <div className="ct-progress-squares" data-waits={share === null || undefined} aria-hidden="true">
          {Array.from({ length: SQUARES }, (_, index) => (
            <i key={index} data-on={index < filled || undefined} style={{ "--at": index / SQUARES } as CSSProperties} />
          ))}
        </div>
      </div>
      {line ? <p className="ct-progress-line">{line}</p> : null}
    </div>
  );
}
