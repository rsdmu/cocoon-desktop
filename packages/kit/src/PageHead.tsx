import type { PageHeadProps } from "./props.js";
import { cx } from "./cx.js";
import { IconButton } from "./IconButton.js";
import "./PageHead.css";

/** The name of a page: the way back at its left, always there; its one act at its right. */
export function PageHead({ title, back, end, id, className, style }: PageHeadProps) {
  return (
    <header className={cx("ct-page-head", className)} style={style}>
      <IconButton icon="back" label={back.label} onPress={back.onPress} />
      <h1 id={id} tabIndex={-1}>{title}</h1>
      {end ? <div className="ct-page-head-end">{end}</div> : null}
    </header>
  );
}
