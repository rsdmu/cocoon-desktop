import type { NoticeProps } from "./props.js";
import { cx } from "./cx.js";
import "./Notice.css";

/** What must be told where it is acted on: one sentence, then what cures it. Never cut, never a hover. */
export function Notice({ tone = "plain", title, children, acts, className, style, ...rest }: NoticeProps) {
  return (
    <div
      className={cx("ct-notice", Boolean(acts) && "has-acts", className)}
      style={style}
      data-tone={tone}
      role={tone === "danger" ? "alert" : "status"}
      data-testid={rest["data-testid"]}
    >
      <div className="ct-notice-told">
        {title ? <p className="ct-notice-title">{title}</p> : null}
        {children ? <div className="ct-notice-text">{children}</div> : null}
      </div>
      {acts ? <div className="ct-notice-acts">{acts}</div> : null}
    </div>
  );
}
