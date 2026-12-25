import { useId, type MouseEvent } from "react";
import type { IconButtonProps } from "./props.js";
import { Icon } from "./Icon.js";
import { Pixels } from "./Pixels.js";
import { useTips } from "./behaviour/tips.js";
import { ariaKeys, pageLocale } from "./behaviour/keys.js";
import "./Tooltip.css";
import "./IconButton.css";

/**
 * A press without words: an act every program draws the same way, or a tool that stays in place.
 * Its name is read out and shown beside it (hover, focus, long press). A count stands beside the
 * icon, never on it. Closed, it stays in reach and its reason takes the place of its name.
 */
export function IconButton(props: IconButtonProps) {
  const { icon, label, keys, why, count, tone, pressed, expanded, busy = false, onPress, className, style, ref } = props;
  useTips();
  const id = useId();
  const closed = Boolean(why);
  const figure = count ? new Intl.NumberFormat(pageLocale()).format(count) : "";
  const press = (event: MouseEvent) => {
    if (!busy && !closed) return onPress?.();
    event.preventDefault();
    event.stopPropagation();
  };
  const classes = ["ct-icon-button", tone && `ct-icon-button-${tone}`, figure && "ct-icon-button-counted", closed && "ct-icon-button-closed", busy && "ct-icon-button-busy", className];
  return (
    <button
      ref={ref}
      type="button"
      className={classes.filter(Boolean).join(" ")}
      style={style}
      aria-label={figure ? `${label}, ${figure}` : label}
      aria-pressed={pressed}
      aria-expanded={expanded}
      aria-keyshortcuts={keys ? ariaKeys(keys) : undefined}
      aria-disabled={closed || busy ? true : undefined}
      aria-busy={busy || undefined}
      aria-describedby={closed ? id : undefined}
      data-ct-tip={why || label}
      data-ct-tip-keys={closed ? undefined : keys}
      data-testid={props["data-testid"]}
      onClick={press}
    >
      {busy ? <Pixels /> : <Icon name={icon} size="l" />}
      {figure && <span className="ct-icon-button-count" aria-hidden="true">{figure}</span>}
      {closed && <span className="unseen" id={id}>{why}</span>}
    </button>
  );
}
