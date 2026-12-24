import type { StepsProps } from "./props.js";
import { useKitWords } from "./words.js";
import { kitContentWords } from "./words/content.js";
import { Icon } from "./Icon.js";
import { Pixels } from "./Pixels.js";
import { cx } from "./cx.js";
import "./content.css";
import "./Steps.css";

type Step = StepsProps["items"][number];

function Sign({ status }: { status: Step["status"] }) {
  return (
    <span className="ct-steps-sign" data-status={status} aria-hidden="true">
      {status === "done" ? <Icon name="check" />
        : status === "failed" ? <Icon name="warning" />
        : status === "running" ? <Pixels />
        : <i />}
    </span>
  );
}

/** The one step that is told: what runs, else what failed, else the last one done. */
function present(items: Step[]): number {
  const running = items.findIndex((item) => item.status === "running");
  if (running >= 0) return running;
  const failed = items.findIndex((item) => item.status === "failed");
  if (failed >= 0) return failed;
  const waiting = items.findIndex((item) => item.status === "waiting");
  return waiting < 0 ? items.length - 1 : Math.max(0, waiting - 1);
}

/** What was done, in order; each step says its state to a reader, and so does the change of it. */
export function Steps({ label, items, className, style }: StepsProps) {
  const t = useKitWords(kitContentWords);
  const at = present(items);
  const now = items[at];
  const allDone = items.length > 0 && items.every((item) => item.status === "done");
  const told = !now ? "" : allDone
    ? t("allDone", { of: items.length })
    : `${t("step", { n: at + 1, of: items.length, label: now.label })}. ${t(now.status)}`;
  return (
    <div className={cx("ct-steps", className)} style={style}>
      <ol className="ct-steps-list" aria-label={label}>
        {items.map((item) => (
          <li key={item.id} data-status={item.status} aria-current={item.status === "running" ? "step" : undefined}>
            <Sign status={item.status} />
            <span className="ct-steps-words">
              {item.label}
              <span className="ct-unseen">{` (${t(item.status)})`}</span>
              {item.detail ? <small>{item.detail}</small> : null}
            </span>
          </li>
        ))}
      </ol>
      <span className="ct-unseen" role="status">{told}</span>
    </div>
  );
}
