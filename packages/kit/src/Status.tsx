import type { StatusProps } from "./props.js";
import { cx } from "./cx.js";
import "./Status.css";

/** The state of one thing, on that thing: a small square and its word. The colour never speaks alone. */
export function Status({ tone, label, className, style }: StatusProps) {
  return (
    <span className={cx("ct-status", className)} style={style} data-tone={tone}>
      <i className="ct-status-square" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
