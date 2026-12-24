import { Children, isValidElement, useId, type MouseEvent } from "react";
import type { ListProps, RowProps } from "./props.js";
import { cx } from "./cx.js";
import "./Row.css";

/**
 * One row: a name, its second line, what stands before and after it. The whole surface is one
 * press; `acts` and any button of `end` are stops of their own and never open the row.
 */
export function Row({ start, title, line, end, onPress, href, chosen, why, acts, className, style, ...rest }: RowProps) {
  const id = useId();
  const closed = Boolean(why);
  const link = href !== undefined && !closed;
  const pressed = link || href !== undefined || Boolean(onPress);
  const told = [line && `${id}-line`, why && `${id}-why`].filter(Boolean).join(" ") || undefined;
  const press = (event: MouseEvent) => {
    if (closed) event.preventDefault();
    else onPress?.();
  };
  const main = {
    className: "ct-row-main",
    "aria-current": chosen ? ("true" as const) : undefined,
    "aria-describedby": told,
  };
  return (
    <div
      className={cx("ct-row", pressed && "is-pressed", chosen && "is-chosen", closed && "is-closed", className)}
      style={style}
      data-testid={rest["data-testid"]}
    >
      {start ? <span className="ct-row-start">{start}</span> : null}
      <div className="ct-row-words">
        {link ? (
          <a {...main} href={href} onClick={press}>{title}</a>
        ) : pressed ? (
          <button {...main} type="button" aria-disabled={closed || undefined} onClick={press}>{title}</button>
        ) : (
          <span {...main}>{title}</span>
        )}
        {line ? <span className="ct-row-line" id={`${id}-line`}>{line}</span> : null}
        {why ? <span className="ct-row-line" id={`${id}-why`}>{why}</span> : null}
      </div>
      {end ? <span className="ct-row-end">{end}</span> : null}
      {acts ? <span className="ct-row-acts">{acts}</span> : null}
    </div>
  );
}

/** Rows that belong together: read as a list, with the number of its rows. */
export function List({ label, children, lined, className, style }: ListProps) {
  return (
    // Safari forgets that a list without bullets is one: the role says it again.
    <ul className={cx("ct-list", lined && "is-lined", className)} style={style} aria-label={label} role="list">
      {Children.toArray(children).map((child, index) => (
        <li key={isValidElement(child) && child.key !== null ? child.key : index}>{child}</li>
      ))}
    </ul>
  );
}
