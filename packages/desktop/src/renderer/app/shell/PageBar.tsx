import type { ReactNode } from "react";
import { useModel, useStore } from "../../client/store.js";
import { useT } from "../../i18n/index.js";
import { shellWords } from "../../i18n/shell.js";
import { Bar, Button, Status, useNarrow, Wordmark } from "@cocoon/kit";
import { hrefOf, type Route } from "../areas.js";

/** Nothing while all is well. */
function ModelState({ narrow }: { narrow: boolean }) {
  const t = useT(shellWords);
  const { status, progress } = useModel();
  if (!status || status.ready) return null;
  const working = progress && !["done", "error", "cancelled"].includes(progress.phase);
  const words = (short: boolean) =>
    working
      ? t(short ? "preparingShort" : "preparing", { n: Math.round(progress.percent) })
      : t(short ? "notReadyShort" : "notReady");
  return (
    <a className="sh-model" href={hrefOf({ page: "settings", section: "model" })} aria-label={words(false)}>
      <Status tone={working ? "work" : "warning"} label={words(narrow)} />
    </a>
  );
}

export function PageBar({ route }: { route: Route }): ReactNode {
  const t = useT(shellWords);
  const narrow = useNarrow();
  // The first run asks one thing: the other pages come after it. Home says itself how the assistant is.
  const first = useStore((s) => route.page === "home" && s.app?.settings.onboarded === false);
  const start = (
    <a className="sh-home" href={hrefOf({ page: "home" })} aria-label={`Cocoon, ${t("home")}`}>
      <Wordmark />
    </a>
  );
  const end = first ? null : (
    <>
      {route.page !== "home" && <ModelState narrow={narrow} />}
      {route.page !== "settings" && <Button kind="plain" href={hrefOf({ page: "settings" })}>{t("settings")}</Button>}
    </>
  );
  return <Bar className="sh-bar" label="Cocoon" start={start} end={end} />;
}
