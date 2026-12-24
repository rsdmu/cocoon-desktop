import { useState } from "react";
import type { DiagnosticsInfo, LocaleCode, Settings } from "@cocoon/shared";
import { Button, Skeleton, State, toast, type T } from "@cocoon/kit";
import { client, useLocale, useStore } from "../../client/store.js";
import { useT } from "../../i18n/index.js";
import { settingsWords } from "../../i18n/settings.js";
import { count, gigabytes } from "./format.js";
import { Legal } from "./Legal.js";
import { SITE } from "./links.js";
import { useLoaded } from "./loading.js";
import { Facts, Go, Line, More, Section } from "./Section.js";
import { useSaver } from "./saving.js";
import { Updates } from "./Updates.js";

type Words = T<keyof (typeof settingsWords)["en"]>;

/** The version, its updates, the legal texts. The names of the model and of its engine are folded. */
export function About({ settings }: { settings: Settings }) {
  const t = useT(settingsWords);
  const saver = useSaver();
  const version = useStore((s) => s.app?.version ?? "");
  return (
    <Section title={t("about")} saver={saver}>
      <p>{t("aboutLine")}</p>
      <div className="st-lines">
        <Line name={t("version")}><span className="st-value">{version}</span></Line>
        <Updates allowed={settings.updatesOptIn} busy={saver.state === "saving"} onAllow={(updatesOptIn) => void saver.save({ updatesOptIn })} />
        <Go name={t("source")} to={SITE} />
        <Go name={t("help")} to={`${SITE}/discussions`} />
      </div>
      <Diagnostics />
      <Legal />
    </Section>
  );
}

function Diagnostics() {
  const t = useT(settingsWords);
  const locale = useLocale();
  const [loaded, { again }] = useLoaded(() => client().diagnostics());
  const [copied, setCopied] = useState(false);
  const rows = loaded.state === "ready" ? rowsOf(loaded.value, t, locale) : [];

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(rows.map(([name, value]) => `${name}\t${value}`).join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      toast({ text: t("copyFailed"), tone: "danger" });
    }
  };

  return (
    <More label={t("technical")}>
      {loaded.state === "wait" ? <Skeleton shape="row" lines={6} label={t("waiting")} /> : null}
      {loaded.state === "failed" ? (
        <State kind="failed" scene="none" title={t("diagnosticsFailed")} acts={<Button onPress={again}>{t("retry")}</Button>} />
      ) : null}
      {rows.length > 0 ? (
        <>
          <Facts items={rows} />
          <div className="st-acts"><Button done={copied} past={t("copied")} onPress={() => void copy()}>{t("copy")}</Button></div>
        </>
      ) : null}
    </More>
  );
}

function rowsOf(info: DiagnosticsInfo, t: Words, locale: LocaleCode): Array<[string, string]> {
  const yes = (value: boolean) => (value ? t("yes") : t("no"));
  return [
    [t("version"), info.appVersion],
    [t("d_system"), `${info.platform} ${info.arch}`],
    [t("memory"), gigabytes(locale, info.totalRamGb)],
    [t("d_cores"), String(info.cpuCores)],
    [t("d_model"), info.modelFilename || "—"],
    [t("d_modelLicense"), info.modelLicense || "—"],
    [t("d_loaded"), yes(info.modelLoaded)],
    [t("d_engine"), `${info.runtimeEngine} ${info.runtimeVersion}`.trim()],
    [t("d_mode"), info.executionMode === "cpu" ? t("d_cpu") : t("d_gpu")],
    [t("d_context"), t("d_tokens", { n: count(locale, info.contextTokens) })],
    [t("d_offline"), yes(info.offlineMode)],
    [t("d_telemetry"), yes(info.telemetryEnabled)],
    [t("allowed"), String(info.approvedFolderCount)],
  ];
}
