import type { ReactNode } from "react";
import { Icon, IconButton, SaveMark } from "@cocoon/kit";
import { useT } from "../../i18n/index.js";
import { settingsWords } from "../../i18n/settings.js";
import { go, hrefOf, type Route, type SettingsSection } from "../areas.js";
import type { Saver } from "./saving.js";

/** A page of settings: its name, the quiet « Saved », and the way back when it is one press deeper. */
export function Section({ title, saver, deeper = true, children }: { title: string; saver?: Saver; deeper?: boolean; children: ReactNode }) {
  const t = useT(settingsWords);
  return (
    <section className="st-section" aria-labelledby="st-title">
      <header className="st-head">
        {deeper ? <IconButton icon="back" label={t("title")} onPress={() => go({ page: "settings" })} /> : null}
        <h1 id="st-title" tabIndex={-1}>{title}</h1>
        <span className="st-saved" role="status">
          {saver?.state === "saved" ? (
            <><Icon name="check" />{t("saved")}</>
          ) : saver && saver.state !== "idle" ? (
            <SaveMark state={saver.state} label={saver.state === "saving" ? t("saving") : t("notSaved")} onRetry={saver.retry} />
          ) : null}
        </span>
      </header>
      {children}
    </section>
  );
}

export function Group({ title, line, children }: { title?: string; line?: ReactNode; children: ReactNode }) {
  return (
    <div className="st-group">
      {title ? <h2>{title}</h2> : null}
      {line ? <p className="st-second">{line}</p> : null}
      {children}
    </div>
  );
}

function Name({ name, line }: { name: ReactNode; line?: ReactNode }) {
  return <span className="st-line-name"><span>{name}</span>{line ? <small>{line}</small> : null}</span>;
}

/** A name at the left, its control at the right; the control goes under when there is no room. */
export function Line({ name, line, children }: { name: ReactNode; line?: ReactNode; children?: ReactNode }) {
  return (
    <div className="st-line">
      <Name name={name} line={line} />
      {children ? <div className="st-line-control">{children}</div> : null}
    </div>
  );
}

/** A line that opens a place one press deeper, or a page outside. */
export function Go({ name, line, value, to }: { name: string; line?: string; value?: ReactNode; to: SettingsSection | Route | `https://${string}` }) {
  const outside = typeof to === "string" && to.startsWith("https://");
  const inside = typeof to === "string" ? hrefOf({ page: "settings", section: to as SettingsSection }) : hrefOf(to);
  return (
    <a className="st-line st-go" href={outside ? to : inside} {...(outside ? { target: "_blank", rel: "noreferrer" } : {})}>
      <Name name={name} line={line} />
      <span className="st-line-control">{value}<Icon name={outside ? "external" : "chevron-right"} /></span>
    </a>
  );
}

/** What most people never need, folded. */
export function More({ label, open, onOpen, children }: { label: string; open?: boolean; onOpen?: (open: boolean) => void; children: ReactNode }) {
  return (
    <details className="st-more" open={open} onToggle={(event) => onOpen?.(event.currentTarget.open)}>
      <summary>{label}<Icon name="chevron-down" /></summary>
      {children}
    </details>
  );
}

export function Facts({ items }: { items: Array<[name: string, value: ReactNode]> }) {
  return (
    <dl className="st-facts">
      {items.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
    </dl>
  );
}
