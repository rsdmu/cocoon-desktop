import { useId } from "react";
import type { StateProps } from "./props.js";
import { Pixels } from "./Pixels.js";
import { cx } from "./cx.js";
import "./State.css";

/** What takes the place of a page, a list or a panel when there is nothing to show in it: words and an act. */
export function State({ kind, title, line, acts, className, style }: StateProps) {
  const id = useId();
  const waits = kind === "wait";
  return (
    <section className={cx("ct-state", className)} style={style} data-kind={kind} aria-busy={waits || undefined} aria-labelledby={id}>
      {waits ? <Pixels /> : null}
      <div className="ct-state-words" role={waits ? "status" : kind === "failed" ? "alert" : undefined}>
        <h2 id={id}>{title}</h2>
        {line ? <div className="ct-state-line">{line}</div> : null}
      </div>
      {acts ? <div className="ct-state-acts">{acts}</div> : null}
    </section>
  );
}
