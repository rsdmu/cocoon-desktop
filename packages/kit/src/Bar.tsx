import type { BarProps } from "./props.js";
import { cx } from "./cx.js";
import "./Bar.css";

/**
 * The band of a page: what it is on the left, a choice in the middle, what one does on the right.
 * In a Mac window it is also the title bar: it moves the window and leaves room for its lights.
 */
export function Bar({ label, start, title, middle, end, place = "top", className, style }: BarProps) {
  const Tag = place === "top" ? "header" : "footer";
  return (
    <Tag className={cx("ct-bar", className)} style={style} data-place={place} data-middle={middle ? "" : undefined} aria-label={label}>
      <div className="ct-bar-start">
        {start}
        {title ? <div className="ct-bar-title">{title}</div> : null}
      </div>
      {middle ? <div className="ct-bar-middle">{middle}</div> : null}
      {end ? <div className="ct-bar-end">{end}</div> : null}
    </Tag>
  );
}
