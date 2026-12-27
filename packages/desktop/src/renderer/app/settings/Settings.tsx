import { useEffect, useRef, type ComponentType } from "react";
import type { Settings } from "@cocoon/shared";
import { Button, Skeleton, State } from "@cocoon/kit";
import { useMe, useSettings, useStore } from "../../client/store.js";
import { useT } from "../../i18n/index.js";
import { settingsWords } from "../../i18n/settings.js";
import { hrefOf, type SettingsSection } from "../areas.js";
import { About } from "./About.js";
import { Files } from "./Files.js";
import { Main } from "./Main.js";
import { Memory } from "./Memory.js";
import { Model } from "./Model.js";
import { Shortcuts } from "./Shortcuts.js";
import { Writing } from "./Writing.js";
import "./Settings.css";

/** What is one press deeper than the page. A new one is a line here and a `Go` in `Main`. */
const DEEPER: Partial<Record<SettingsSection, ComponentType<{ settings: Settings }>>> = {
  writing: Writing,
  memory: Memory,
  files: Files,
  shortcuts: Shortcuts,
  model: Model,
  updates: About,
  about: About,
};

/** The settings: one page, and a few places behind it. */
export function SettingsPage({ section }: { section?: SettingsSection }) {
  const t = useT(settingsWords);
  const me = useMe();
  const settings = useSettings();
  const loaded = useStore((s) => s.app !== null);
  const page = useRef<HTMLDivElement>(null);
  const shown = useRef(section);

  // Another place was chosen: its title takes the focus, so that it is read out.
  useEffect(() => {
    if (shown.current === section) return;
    shown.current = section;
    page.current?.querySelector<HTMLElement>("#st-title")?.focus();
  }, [section]);

  if (!loaded) return <div className="st-page"><Skeleton shape="page" label={t("waiting")} /></div>;
  if (me?.kind === "phone") {
    return (
      <div className="st-page">
        <State kind="empty" scene="none" title={t("phoneTitle")} acts={<Button href={hrefOf({ page: "home" })}>{t("backHome")}</Button>} />
      </div>
    );
  }
  const Shown = (section && DEEPER[section]) || Main;
  return <div className="st-page" ref={page}><Shown settings={settings} /></div>;
}
