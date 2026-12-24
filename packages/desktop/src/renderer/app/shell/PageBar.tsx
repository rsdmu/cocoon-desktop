import type { ReactNode } from "react";
import { useModel, useStore } from "../../client/store.js";
import { useT } from "../../i18n/index.js";
import { shellWords } from "../../i18n/shell.js";
import { Bar, IconButton, Menu, Status, useNarrow, Wordmark, type IconName, type MenuItem } from "@cocoon/kit";
import { go, hrefOf, type Route } from "../areas.js";

const PAGES = ["home", "connections", "plugins", "devices"] as const;
const ICONS: Record<(typeof PAGES)[number], IconName> = { home: "chat", connections: "plug", plugins: "puzzle", devices: "phone" };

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
  const pages: MenuItem[] = PAGES.map((page) => ({
    id: page, label: t(page), icon: ICONS[page], checked: route.page === page, onPress: () => go({ page }),
  }));

  const start = (
    <>
      <a className="sh-home" href={hrefOf({ page: "home" })} aria-label={`Cocoon, ${t("home")}`}>
        <Wordmark />
      </a>
      {!narrow && !first && (
        <nav className="sh-nav" aria-label={t("nav")}>
          {PAGES.map((page) => (
            <a key={page} href={hrefOf({ page })} aria-current={route.page === page ? "page" : undefined}>
              {t(page)}
            </a>
          ))}
        </nav>
      )}
    </>
  );
  const end = first ? null : (
    <>
      {route.page !== "home" && <ModelState narrow={narrow} />}
      {narrow ? (
        <Menu
          label={t("menu")}
          side="bottom-end"
          items={[
            ...pages,
            { id: "settings", label: t("settings"), icon: "settings", checked: route.page === "settings", onPress: () => go({ page: "settings" }) },
          ]}
          trigger={({ ref, onPress, expanded }) => <IconButton ref={ref} icon="menu" label={t("menu")} expanded={expanded} onPress={onPress} />}
        />
      ) : (
        <IconButton icon="settings" label={t("settings")} pressed={route.page === "settings"} onPress={() => go({ page: "settings" })} />
      )}
    </>
  );
  return <Bar className="sh-bar" label="Cocoon" start={start} end={end} />;
}
