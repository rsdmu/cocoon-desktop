import { useState } from "react";
import { MODEL_TIERS, type ModelReadinessStatus, type ModelSetupProgressEvent } from "@cocoon/shared";
import { isWeak } from "../../client/assistant.js";
import { client, useLocale, useModel } from "../../client/store.js";
import { useT } from "../../i18n/index.js";
import { settingsWords } from "../../i18n/settings.js";
import { Button, Notice, Skeleton, Status } from "@cocoon/kit";
import { ModelSetup } from "../home/ModelSetup.js";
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
  const [asked, setAsked] = useState<"prepare" | "back" | null>(null);
  const working = progress !== null && !OVER.has(progress.phase);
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
      {working || !status.ready ? <ModelSetup /> : (
        <div className="st-model" role="status">
          <Status tone="success" label={t("ready")} />
          <p>{t("readyLine")}</p>
        </div>
      )}
      {status.ready && progress?.phase === "error" && progress.operation === "upgrade" ? <Notice tone="danger">{t("upgradeFailed")}</Notice> : null}
      {/* Without the assistant, what it needs is said above, before the download. */}
      {(status.ready ? warnings : []).map((text) => (
        <Notice key={text} tone="warning">{text}</Notice>
      ))}
      {!working && (status.canUpgradePrecision || status.canRollback) ? (
        <div className="st-lines">
          {status.canUpgradePrecision ? (
            <Line name={t(status.training === "off" ? "trained" : "upgradeLine")}>
              <Button busy={asked === "prepare"} onPress={() => void run("prepare", () => client().prepareModel(true))}>{t("upgrade")}</Button>
            </Line>
          ) : null}
          {status.canRollback ? (
            <Line name={t(status.training === "on" ? "untrained" : "previous")}>
              <Button busy={asked === "back"} hold={{ how: t("holdBack"), again: t("holdBackAgain") }} onPress={() => void run("back", () => client().rollbackModel())}>{t("goBack")}</Button>
            </Line>
          ) : null}
        </div>
      ) : null}
      <More label={t("technical")}>
        <Facts
          items={[
            // Nothing is recommended where nothing can run.
            ...(status.activeTier || !isWeak(status) ? [[status.activeTier ? t("current") : t("recommended"), t(`tier_${status.activeTier ?? status.recommendedTier}`)] as [string, string]] : []),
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
