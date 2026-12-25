import type { ReactNode } from "react";
import { isWeak } from "../../client/assistant.js";
import { useModel, useSettings, useStore } from "../../client/store.js";
import { useT } from "../../i18n/index.js";
import { shellWords } from "../../i18n/shell.js";
import { Bar, IconButton, Status, useNarrow, Wordmark } from "@cocoon/kit";
import { go, hrefOf, type Route } from "../areas.js";
import { runCommand } from "./commands.js";

/** Nothing while all is well. */
function ModelState({ narrow }: { narrow: boolean }) {
  const t = useT(shellWords);
  const { status, progress } = useModel();
  if (!status || status.ready) return null;
  const working = progress && !["done", "error", "cancelled"].includes(progress.phase);
  const words = (short: boolean) =>
    working
      ? t(short ? "preparingShort" : "preparing", { n: Math.floor(progress.percent) })
      : isWeak(status)
        ? t(short ? "cannotRunShort" : "cannotRun")
        : t(short ? "notReadyShort" : "notReady");
  return (
    <a className="sh-model" href={hrefOf({ page: "settings", section: "model" })} aria-label={words(false)}>
      <Status tone={working ? "work" : "warning"} label={words(narrow)} />
    </a>
  );
}

/** The name of the app, and two icons. All the rest is behind one of them. */
export function PageBar({ route }: { route: Route }): ReactNode {
  const t = useT(shellWords);
  const narrow = useNarrow();
  // The first run asks one thing: the other pages come after it. Home says itself how the assistant is.
  const first = useStore((s) => route.page === "home" && s.app?.settings.onboarded === false);
  const some = useStore((s) => route.page === "home" && (s.app?.sessions.length ?? 0) > 0);
  const { search } = useSettings().shortcuts;
  const start = (
    <a className="sh-home" href={hrefOf({ page: "home" })} aria-label={`Cocoon, ${t("home")}`}>
      <Wordmark />
    </a>
  );
  const end = first ? null : (
    <>
      {route.page !== "home" && <ModelState narrow={narrow} />}
      {some && <IconButton icon="search" label={t("keySearch")} keys={search} onPress={() => void runCommand("search")} data-testid="home-search" />}
      <IconButton icon="settings" label={t("settings")} pressed={route.page === "settings"} onPress={() => go({ page: "settings" })} />
    </>
  );
  return <Bar className="sh-bar" label="Cocoon" start={start} end={end} />;
}
