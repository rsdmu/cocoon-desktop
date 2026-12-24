import type { IconName, NoticeProps } from "./props.js";
import { Icon } from "./Icon.js";
import { cx } from "./cx.js";
import "./Notice.css";

const ICON: Record<NonNullable<NoticeProps["tone"]>, IconName | null> = {
  plain: null, info: "info", success: "check", warning: "warning", danger: "warning",
};

/** What must be told where it is acted on: one sentence, then what cures it. Never cut, never a hover. */
export function Notice({ tone = "plain", title, children, acts, onClose, closeLabel, className, style, ...rest }: NoticeProps) {
  const icon = ICON[tone];
  return (
    <div
      className={cx("ct-notice", Boolean(acts) && "has-acts", className)}
      style={style}
      data-tone={tone}
      role={tone === "danger" ? "alert" : "status"}
      data-testid={rest["data-testid"]}
    >
      {icon ? <span className="ct-notice-icon"><Icon name={icon} /></span> : null}
      <div className="ct-notice-told">
        {title ? <p className="ct-notice-title">{title}</p> : null}
        {children ? <div className="ct-notice-text">{children}</div> : null}
      </div>
      {acts ? <div className="ct-notice-acts">{acts}</div> : null}
      {onClose ? (
        <button type="button" className="ct-notice-close" aria-label={closeLabel ?? title} onClick={onClose}>
          <Icon name="close" />
        </button>
      ) : null}
    </div>
  );
}
