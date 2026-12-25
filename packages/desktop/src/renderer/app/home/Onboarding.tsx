import { useEffect } from "react";
import type { LocaleCode } from "@cocoon/shared";
import { toastError } from "../../client/say.js";
import { actions, client, useLocale, useStore } from "../../client/store.js";
import { homeWords } from "../../i18n/home.js";
import { ownLocale, useT } from "../../i18n/index.js";
import { Button, Segment } from "@cocoon/kit";
import { gigabytes, isAtWork, isBroken, isTight, isWeak, sizeOf, weakWords } from "./ModelSetup.js";

const LANGUAGES = [{ id: "en", label: "English" }, { id: "fr", label: "Français" }];

/** The store already told the person when a setting was refused. */
const finish = () => void actions.patchSettings({ onboarded: true }).catch(() => undefined);

const speak = (locale: LocaleCode) => void actions.patchSettings({ locale }).catch(() => undefined);

const GREETED = "cocoon.greeted";
/** Once a window: this page can come back, read again or after a refused save, and the choice made since then stays. */
function greet(now: LocaleCode): void {
  if (sessionStorage.getItem(GREETED)) return;
  sessionStorage.setItem(GREETED, "1");
  if (ownLocale() !== now) speak(ownLocale());
}

/** The first run is one screen: the language, what Cocoon promises, and the download it asks for. */
export function Onboarding() {
  const t = useT(homeWords);
  const locale = useLocale();
  const model = useStore((s) => s.app?.model ?? null);
  const working = useStore((s) => isAtWork(s.modelProgress));
  // It speaks the language of the computer from the first word; the choice stays below.
  useEffect(() => greet(locale), []); // eslint-disable-line react-hooks/exhaustive-deps -- before any choice
  const size = model ? sizeOf(model, null) : 0;
  // Home says how it goes, and what to do when the disk is too full for it.
  const missing = model !== null && !model.ready && !working && !isBroken(model) && !isTight(model, size);
  const getAndFinish = () => {
    client().prepareModel().catch(toastError);
    finish();
  };
  return (
    <div className="hm-first" data-testid="onboarding">
      <header>
        <h1>{t("welcome")}</h1>
        <p>{t("promise")}</p>
      </header>
      <Segment
        label={t("language")}
        value={locale}
        items={LANGUAGES}
        onChange={(id) => speak(id as LocaleCode)}
      />
      {missing ? (
        <div className="hm-first-acts">
          <Button kind="solid" size="l" full aria-describedby="hm-first-size" onPress={getAndFinish}>{t("getAndStart")}</Button>
          <div id="hm-first-size">
            <p>{size > 0 ? t("getSize", { size: gigabytes(locale, size) }) : t("getOnce")}</p>
            {isWeak(model) && <p>{weakWords(t, model, locale)}</p>}
          </div>
          <Button kind="plain" size="l" full onPress={finish}>{t("later")}</Button>
        </div>
      ) : (
        <Button kind="solid" size="l" full onPress={finish}>{t("begin")}</Button>
      )}
    </div>
  );
}
