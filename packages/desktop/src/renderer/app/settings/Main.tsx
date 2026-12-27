import type { Settings } from "@cocoon/shared";
import { Button, Field, IconButton, Segment } from "@cocoon/kit";
import { isWeak } from "../../client/assistant.js";
import { client, useModel, useStore } from "../../client/store.js";
import { useT } from "../../i18n/index.js";
import { settingsWords } from "../../i18n/settings.js";
import { Advanced } from "./Advanced.js";
import { KeepLine } from "./Keep.js";
import { PathDialog, placeOf, usePicker } from "./Paths.js";
import { Go, Line, Section } from "./Section.js";
import { useAttempt, useSaver } from "./saving.js";

const TONES = [
  ["neutral", "toneNeutral", "toneNeutralEx"],
  ["warm", "toneWarm", "toneWarmEx"],
  ["formal", "toneFormal", "toneFormalEx"],
  ["plain", "tonePlain", "tonePlainEx"],
] as const;

/** Everything a person is likely to change, on one screen. */
export function Main({ settings }: { settings: Settings }) {
  const t = useT(settingsWords);
  const saver = useSaver();
  const attempt = useAttempt();
  const version = useStore((s) => s.app?.version ?? "");
  const reveal = useStore((s) => s.app?.host.reveal);
  const { status, progress } = useModel();
  const picker = usePicker();
  const tone = TONES.find(([id]) => id === settings.tone) ?? TONES[0];
  const working = progress !== null && !["done", "error", "cancelled"].includes(progress.phase);

  return (
    <Section title={t("title")} saver={saver} deeper={false}>
      <div className="st-lines">
        <Line name={t("language")}>
          <Segment
            label={t("language")}
            value={settings.locale}
            items={[{ id: "en", label: "English" }, { id: "fr", label: "Français" }]}
            onChange={(id) => void saver.save({ locale: id as Settings["locale"] })}
          />
        </Line>
        <Line name={t("theme")}>
          <Segment
            label={t("theme")}
            value={settings.theme}
            items={[{ id: "system", label: t("themeSystem") }, { id: "light", label: t("themeLight") }, { id: "dark", label: t("themeDark") }]}
            onChange={(id) => void saver.save({ theme: id as Settings["theme"] })}
          />
        </Line>
        <Line name={t("textSize")}>
          <Segment
            label={t("textSize")}
            value={settings.textSize}
            items={[{ id: "normal", label: t("sizeNormal") }, { id: "large", label: t("sizeLarge") }, { id: "larger", label: t("sizeLarger") }]}
            onChange={(id) => void saver.save({ textSize: id as Settings["textSize"] })}
          />
        </Line>
        <Line name={t("tone")} line={t(tone[2])}>
          <Field
            as="select"
            bare
            label={t("tone")}
            value={tone[0]}
            options={TONES.map(([value, label]) => ({ value, label: t(label) }))}
            onChange={(id) => void saver.save({ tone: id as Settings["tone"] })}
          />
        </Line>
        <KeepLine kept={settings.keepHistoryDays} onSave={saver.save} />
        <Line name={t("saveFolder")} line={settings.saveFolder ? <span className="st-path" title={settings.saveFolder}>{placeOf(settings.saveFolder)}</span> : t("saveFolderNone")}>
          {reveal && settings.saveFolder ? (
            <IconButton icon="folder" label={t("show")} onPress={() => void attempt(() => client().reveal(settings.saveFolder))} />
          ) : null}
          <Button busy={picker.busy === "save"} onPress={() => void picker.choose("save")}>{t("change")}</Button>
        </Line>
        <Go name={t("connections")} to={{ page: "connections" }} />
        <Go name={t("plugins")} to={{ page: "plugins" }} />
        <Go name={t("devices")} to={{ page: "devices" }} />
        <Go name={t("writing")} to="writing" />
        <Go name={t("memoryTitle")} value={settings.useMemory ? null : t("off")} to="memory" />
        <Go name={t("model")} value={status ? t(working ? "working" : status.ready ? "ready" : isWeak(status) ? "cannotRun" : "notReady") : null} to="model" />
        <Go name={t("about")} value={version} to="about" />
      </div>
      <Advanced settings={settings} onSave={saver.save} />
      {picker.asking ? <PathDialog asking={picker.asking} onClose={picker.close} onPath={picker.give} /> : null}
    </Section>
  );
}
