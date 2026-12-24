import type { KeyboardEvent, ReactNode } from "react";
import type { ConnectorItem } from "@cocoon/shared";
import { Button, Icon, Notice, Skeleton } from "@cocoon/kit";
import { useLocale } from "../../client/store.js";
import { useSay, useT, when } from "../../i18n/index.js";
import { connectorWords, countOf } from "../../i18n/connectors.js";
import { itemIcon, itemKind, troubleOf } from "./state.js";
import type { Found } from "./useConnector.js";

/** A date to come (a meeting) is written whole; one that has passed is told as people say it. */
function dateOf(locale: "en" | "fr", iso: string, now = Date.now()): string {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return "";
  if (at <= now) return when(locale, iso, now);
  return new Intl.DateTimeFormat(locale === "fr" ? "fr-CA" : "en-CA", { dateStyle: "medium", timeStyle: "short" }).format(at);
}

export function ItemWords({ item }: { item: ConnectorItem }) {
  const t = useT(connectorWords);
  const locale = useLocale();
  const date = item.date ? dateOf(locale, item.date) : "";
  return (
    <span className="cx-item">
      <span className="cx-item-icon"><Icon name={itemIcon[item.kind]} /></span>
      <span className="cx-item-words">
        <span className="cx-item-title"><span className="ex-heard">{t(itemKind[item.kind])}: </span>{item.title}</span>
        <span className="cx-item-line">
          <span className="cx-item-from">{item.subtitle}</span>
          {date && <time dateTime={item.date}>{date}</time>}
        </span>
      </span>
    </span>
  );
}

/** What was found, or why nothing is there, with the next act. */
export function Items({ found, page, again, idle, children }: {
  found: Found;
  /** Looking for one web page instead of searching an account. */
  page?: boolean;
  again: () => void;
  idle?: ReactNode;
  children: (items: ConnectorItem[]) => ReactNode;
}) {
  const t = useT(connectorWords);
  const locale = useLocale();
  const waiting = found.phase === "searching" || found.phase === "slow";
  const heard = waiting ? "" : found.phase === "done" ? countOf("found", locale, found.items.length) : "";
  return (
    <>
      <p className="ex-heard" role="status">{heard}</p>
      {found.phase === "idle" && idle}
      {found.phase === "slow" && <p className="ex-quiet" role="status">{t("slow")}</p>}
      {waiting && (found.before.length > 0 && !page
        ? <div className="cx-stale" aria-busy="true">{children(found.before)}</div>
        : <Skeleton shape="row" lines={page ? 1 : 3} label={t("searching")} />)}
      {found.phase === "failed" && <Failed error={found.error} again={again} />}
      {found.phase === "done" && found.items.length === 0 && (
        <div className="cx-none">
          <p>{t(page ? "noPage" : "nothing")}</p>
          <p className="ex-quiet">{t(page ? "noPageLine" : "nothingLine")}</p>
        </div>
      )}
      {found.phase === "done" && found.items.length > 0 && children(found.items)}
    </>
  );
}

function Failed({ error, again }: { error: unknown; again: () => void }) {
  const t = useT(connectorWords);
  const trouble = troubleOf(error, t, useSay());
  return <Notice tone="danger" title={trouble.title} acts={<Button icon="retry" onPress={again}>{t("tryAgain")}</Button>}>{trouble.line}</Notice>;
}

/** Up and down go through the rows, from the field to the last one and back. */
export function walkRows(event: KeyboardEvent<HTMLElement>): void {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  const field = event.currentTarget.querySelector<HTMLElement>("input[type=search], input[type=text], input[type=url], [role=searchbox]");
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>(".cx-rows input, .cx-rows [role=checkbox]")];
  const here = rows.indexOf(document.activeElement as HTMLElement);
  if (rows.length === 0 || (here < 0 && document.activeElement !== field)) return;
  const next = here + (event.key === "ArrowDown" ? 1 : -1);
  if (here < 0 && event.key === "ArrowUp") return;
  event.preventDefault();
  (next < 0 ? field : rows[Math.min(next, rows.length - 1)])?.focus();
}
