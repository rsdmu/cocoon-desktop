import { useState } from "react";
import type { LocaleCode } from "@cocoon/shared";
import { Button, Dialog, Skeleton, State } from "@cocoon/kit";
import { client, useLocale } from "../../client/store.js";
import { useT } from "../../i18n/index.js";
import { settingsWords } from "../../i18n/settings.js";
import { Markdown } from "../chat/markdown.js";
import { useLoaded } from "./loading.js";

type Text = "licences" | "privacy" | "terms";

/** Part of the app, so that they are read offline; each is fetched only when it is opened. */
const TEXTS: Record<Exclude<Text, "licences">, Record<LocaleCode, () => Promise<{ default: string }>>> = {
  privacy: {
    en: () => import("../../../../../../docs/legal/PRIVACY.en.md?raw"),
    fr: () => import("../../../../../../docs/legal/PRIVACY.fr.md?raw"),
  },
  terms: {
    en: () => import("../../../../../../docs/legal/TERMS.en.md?raw"),
    fr: () => import("../../../../../../docs/legal/TERMS.fr.md?raw"),
  },
};

const read = async (text: Text, locale: LocaleCode) => (text === "licences" ? client().licences() : (await TEXTS[text][locale]()).default);

/** « Licences · Privacy · Terms ». */
export function Legal() {
  const t = useT(settingsWords);
  const [open, setOpen] = useState<Text | null>(null);
  return (
    <footer className="st-legal">
      {(["licences", "privacy", "terms"] as const).map((text) => <button key={text} type="button" onClick={() => setOpen(text)}>{t(text)}</button>)}
      {open ? <Viewer key={open} text={open} onClose={() => setOpen(null)} /> : null}
    </footer>
  );
}

function Viewer({ text, onClose }: { text: Text; onClose: () => void }) {
  const t = useT(settingsWords);
  const locale = useLocale();
  const [loaded, { again }] = useLoaded(() => read(text, locale));
  return (
    <Dialog open onClose={onClose} title={t(text)} size="l">
      {loaded.state === "wait" ? <Skeleton lines={12} label={t("waiting")} /> : null}
      {loaded.state === "failed" ? <State kind="failed" scene="none" title={t("textFailed")} acts={<Button onPress={again}>{t("retry")}</Button>} /> : null}
      {/* It scrolls: the keyboard must reach it. */}
      {loaded.state !== "ready" ? null : text === "licences" ? (
        <pre className="st-licences" tabIndex={0} aria-label={t(text)}>{loaded.value}</pre>
      ) : (
        // The dialog already has the title.
        <div className="st-text" tabIndex={0} role="document" aria-label={t(text)}><Markdown text={loaded.value.replace(/^# .*\n+/, "")} /></div>
      )}
    </Dialog>
  );
}
