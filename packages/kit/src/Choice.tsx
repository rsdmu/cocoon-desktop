import { useId } from "react";
import { Icon } from "./Icon.js";
import type { ChoiceProps } from "./props.js";
import "./Choice.css";

/**
 * A check, one choice of several, or a switch. The native input stands under the drawing: Space,
 * the arrows of a group and forced colours keep working. The whole of it is pressed, words included.
 */
export function Choice(props: ChoiceProps) {
  const { as = "check", label, hint, checked, onChange, name, why, busy, className, style } = props;
  const id = useId();
  const closed = Boolean(why);
  const held = closed || Boolean(busy);
  const under = why || hint;
  return (
    <label
      className={["ct-choice", `is-${as}`, checked && "is-on", closed && "is-closed", className].filter(Boolean).join(" ")}
      style={style}
    >
      <span className="ct-choice-mark">
        <input
          type={as === "radio" ? "radio" : "checkbox"}
          role={as === "switch" ? "switch" : undefined}
          name={name}
          checked={checked}
          aria-labelledby={`${id}-label`}
          aria-describedby={under ? `${id}-hint` : undefined}
          // Not `disabled`: it stays in reach, so that the reason is read out.
          aria-disabled={held || undefined}
          aria-busy={busy || undefined}
          data-testid={props["data-testid"]}
          // Held, the page keeps its value and React puts the box back.
          onChange={(event) => {
            if (!held) onChange(event.target.checked);
          }}
        />
        <span className="ct-choice-drawn" aria-hidden="true">
          {as === "check" ? checked && <Icon name="check" /> : <i />}
        </span>
      </span>
      <span className="ct-choice-words">
        <span className="ct-choice-label" id={`${id}-label`}>{label}</span>
        {under && <span className="ct-choice-hint" id={`${id}-hint`}>{under}</span>}
      </span>
    </label>
  );
}
