import { useEffect, useState } from "react";
import type { SaveMarkProps } from "./props.js";
import { Icon } from "./Icon.js";
import { Pixels } from "./Pixels.js";
import { cx } from "./cx.js";
import "./SaveMark.css";

/** A save shorter than this is not shown. */
const QUIET_MS = 400;

/**
 * Whether the work is saved, beside its name. Saved is one quiet check; only what needs the
 * person has words, and then a press tries again.
 */
export function SaveMark({ state, label, onRetry, className, style }: SaveMarkProps) {
  const [slow, setSlow] = useState(false);
  const [asked, setAsked] = useState(false);
  const saving = state === "saving";
  useEffect(() => {
    if (!saving) return;
    const timer = setTimeout(() => setSlow(true), QUIET_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [saving]);
  useEffect(() => {
    if (state === "saved" || state === "unsaved") setAsked(false);
  }, [state]);

  const spoken = state === "failed" || state === "unsaved";
  // The press that tries again keeps its button, and the focus on it, until the answer.
  const button = onRetry && (state === "failed" || (asked && saving));
  return (
    <span
      className={cx("ct-save", state === "failed" && "is-wrong", className)}
      style={style}
      data-state={state}
      aria-live={spoken ? "polite" : "off"}
    >
      {button ? (
        <button
          type="button"
          aria-disabled={saving || undefined}
          aria-busy={saving || undefined}
          onClick={() => {
            if (saving) return;
            setAsked(true);
            onRetry();
          }}
        >
          <Icon name="retry" />{label}
        </button>
      ) : spoken ? (
        <span>{label}</span>
      ) : (
        <span className="ct-save-sign" role="img" aria-label={label} title={label}>
          {slow ? <Pixels /> : <Icon name="check" />}
        </span>
      )}
    </span>
  );
}
