import type { IconProps } from "./props.js";
import { drawing } from "./icons.js";
import "./Icon.css";

/**
 * One icon of the set, in the ink of its text. It is never read out: the button round it, or the
 * word beside it, says it. `draw`: the stroke draws itself as it appears (a check, when done).
 */
export function Icon({ name, size = "m", className, draw = false }: IconProps & { draw?: boolean }) {
  const { line, dots } = drawing(name);
  const classes = ["ct-icon", size === "l" && "ct-icon-l", draw && "ct-icon-draw", className];
  return (
    <svg className={classes.filter(Boolean).join(" ")} viewBox="0 0 20 20" aria-hidden="true" focusable="false" data-icon={name}>
      {line && <path d={line} pathLength={draw ? 1 : undefined} />}
      {dots && <path className="ct-icon-dots" d={dots} />}
    </svg>
  );
}
