import { useState } from "react";
import { MODEL_TIERS, type ModelReadinessStatus, type ModelSetupProgressEvent } from "@cocoon/shared";
import { client, useLocale, useModel } from "../../client/store.js";
import { useT } from "../../i18n/index.js";
import { settingsWords } from "../../i18n/settings.js";
import { Button, Notice, Progress, Skeleton, Status } from "@cocoon/kit";
import { gigabytes, size } from "./format.js";
import { Facts, Line, More, Section } from "./Section.js";
import { useAttempt } from "./saving.js";

const OVER = new Set<ModelSetupProgressEvent["phase"]>(["done", "error", "cancelled"]);

export function Model() {
  const t = useT(settingsWords);
  const { status, progress } = useModel();
  return (
    <Section title={t("model")}>
      {status ? <ModelBody status={status} progress={progress} /> : <Skeleton shape="row" lines={4} label={t("waiting")} />}
    </Section>
  );
}

function ModelBody({ status, progress }: { status: ModelReadinessStatus; progress: ModelSetupProgressEvent | null }) {
  const t = useT(settingsWords);
  const locale = useLocale();
  const attempt = useAttempt();
  const [asked, setAsked] = useState<"prepare" | "stop" | "back" | null>(null);
  const working = progress !== null && !OVER.has(progress.phase);
  const failed = progress?.phase === "error" ? progress : null;
  const warnings = locale === "fr" ? status.warningsFr : status.warningsEn;
  const tier = MODEL_TIERS[status.activeTier ?? status.recommendedTier];
  // The size is known for the version Cocoon proposes first; for another one nothing is claimed.
  const known = !status.installedModelPresent || sameName(status.activeQuantization, tier.quantization ?? "");

  const run = async (what: NonNullable<typeof asked>, act: () => Promise<unknown>) => {
    setAsked(what);
    await attempt(act);
    setAsked(null);
  };

  return (
    <>
      <div className="st-model" role="status">
        <Status tone={working ? "work" : status.ready ? "success" : "warning"} label={working ? t("working") : status.ready ? t("ready") : t("notReady")} />
        <p>{status.ready ? t("readyLine") : status.installedModelPresent ? t("engineMissing") : t("notInstalled")}</p>
      </div>
      {working ? (
        <div className="st-progress">
          <Progress
            label={locale === "fr" ? progress.messageFr : progress.messageEn}
            value={progress.phase === "downloading" && progress.totalBytes > 0 ? progress.bytesDownloaded / progress.totalBytes : null}
            line={progress.totalBytes > 0 ? t("progressOf", { done: size(locale, progress.bytesDownloaded), total: size(locale, progress.totalBytes) }) : undefined}
          />
          <Button busy={asked === "stop"} onPress={() => void run("stop", () => client().cancelModel())}>{t("stop")}</Button>
        </div>
      ) : null}
      {failed ? <Notice tone="danger" title={t("installFailed")}>{locale === "fr" ? failed.messageFr : failed.messageEn}</Notice> : null}
      {!working && !status.installedModelPresent ? (
        <div className="st-acts">
          <Button kind="solid" busy={asked === "prepare"} onPress={() => void run("prepare", () => client().prepareModel())}>
            {t("install", { size: size(locale, tier.modelSizeBytes) })}
          </Button>
        </div>
      ) : null}
      {/* The first warnings of an assistant that is not installed repeat what stands above. */}
      {status.installedModelPresent && !status.ready ? null : warnings.filter((text) => !repeats(text)).map((text) => (
        <Notice key={text} tone="warning">{text}</Notice>
      ))}
      {!working && (status.canUpgradePrecision || status.canRollback) ? (
        <div className="st-lines">
          {status.canUpgradePrecision ? (
            <Line name={t("upgradeLine")}>
              <Button busy={asked === "prepare"} onPress={() => void run("prepare", () => client().prepareModel(true))}>{t("upgrade")}</Button>
            </Line>
          ) : null}
          {status.canRollback ? (
            <Line name={t("previous")}>
              <Button busy={asked === "back"} hold={{ how: t("holdBack"), again: t("holdBackAgain") }} onPress={() => void run("back", () => client().rollbackModel())}>{t("goBack")}</Button>
            </Line>
          ) : null}
        </div>
      ) : null}
      <More label={t("technical")}>
        <Facts
          items={[
            [status.activeTier ? t("current") : t("recommended"), t(`tier_${status.activeTier ?? status.recommendedTier}`)],
            ...(known && status.installedModelPresent ? [[t("onDisk"), size(locale, tier.modelSizeBytes)] as [string, string]] : []),
            [t("freeDisk"), gigabytes(locale, status.freeDiskGb)],
            [t("precision"), status.activeQuantization ?? "—"],
            [t("engine"), status.runtimePresent ? t("present") : t("missing")],
            [t("memory"), gigabytes(locale, status.totalRamGb)],
            [t("disk"), status.storageIsSsd ? t("diskSsd") : t("diskHard")],
            [t("versionsKept"), String(status.rollbackCount)],
          ]}
        />
      </More>
    </>
  );
}

const sameName = (a: string | null, b: string) => a?.toLowerCase().replace(/[^a-z0-9]/g, "") === b.toLowerCase().replace(/[^a-z0-9]/g, "");
const repeats = (text: string) => /not installed yet|pas encore installé/.test(text);
