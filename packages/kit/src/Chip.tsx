import type { ChipProps } from "./props.js";
import { Icon } from "./Icon.js";
import { cx } from "./cx.js";
import "./Chip.css";

/** One word that stands for a thing: a source, a file joined to a request, a filter that is on. */
export function Chip({ label, icon, tone = "plain", onRemove, removeLabel, onPress, className, style, ...rest }: ChipProps) {
  const inside = (
    <>
      {icon ? <Icon name={icon} /> : null}
      <span className="ct-chip-word">{label}</span>
    </>
  );
  return (
    <span
      className={cx("ct-chip", (onPress || onRemove) && "is-live", className)}
      style={style}
      data-tone={tone}
      data-testid={rest["data-testid"]}
    >
      {onPress ? (
        <button type="button" className="ct-chip-words" title={label} onClick={onPress}>{inside}</button>
      ) : (
        <span className="ct-chip-words" title={label}>{inside}</span>
      )}
      {onRemove ? (
        <button type="button" className="ct-chip-cross" aria-label={!removeLabel ? label : removeLabel.includes(label) ? removeLabel : `${removeLabel} · ${label}`} onClick={onRemove}>
          <Icon name="close" />
        </button>
      ) : null}
    </span>
  );
}
