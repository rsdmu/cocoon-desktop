import { useState } from "react";
import { MODEL_TIERS, type LocaleCode, type ModelReadinessStatus, type ModelSetupProgressEvent } from "@cocoon/shared";
import { toastError } from "../../client/say.js";
import { client, useLocale, useStore } from "../../client/store.js";
import { homeWords } from "../../i18n/home.js";
import { useT } from "../../i18n/index.js";
import { Button, Notice, Progress } from "@cocoon/kit";

const GIGA = 1e9;

export function gigabytes(locale: LocaleCode, bytes: number): string {
  const digits = bytes >= 10 * GIGA ? 0 : 1;
  const tag = locale === "fr" ? "fr-CA" : "en-CA";
  return new Intl.NumberFormat(tag, { style: "unit", unit: "gigabyte", maximumFractionDigits: digits }).format(bytes / GIGA);
}

/** What the download takes: the size it announced, else that of the version for this computer. */
export function sizeOf(model: ModelReadinessStatus, progress: ModelSetupProgressEvent | null): number {
  if (progress && progress.totalBytes > 0) return progress.totalBytes;
  const tier = MODEL_TIERS[model.recommendedTier];
  return tier ? tier.modelSizeBytes + (tier.pleSizeBytes ?? 0) : 0;
}

type Say = (key: keyof typeof homeWords.en, values?: Record<string, string | number>) => string;

function phaseWords(t: Say, progress: ModelSetupProgressEvent, locale: LocaleCode): string {
  switch (progress.phase) {
    case "checking":
      return t("modelChecking");
    case "verifying":
      return t("modelVerifying");
    case "activating":
      return t("modelActivating");
    default:
      return progress.totalBytes > 0
        ? t("modelAmount", { done: gigabytes(locale, progress.bytesDownloaded), total: gigabytes(locale, progress.totalBytes) })
        : t("modelChecking");
  }
}

const AT_WORK = new Set<ModelSetupProgressEvent["phase"]>(["checking", "downloading", "verifying", "activating"]);
export const isAtWork = (progress: ModelSetupProgressEvent | null): boolean => progress !== null && AT_WORK.has(progress.phase);

/** The download does not fit in the room that is left. */
export const isTight = (model: ModelReadinessStatus, size: number) => size > 0 && model.freeDiskGb * GIGA < size;

/** Says what is missing and its size, and downloads it when the person asks. Nothing when it is ready. */
export function ModelSetup() {
  const t = useT(homeWords);
  const locale = useLocale();
  const model = useStore((s) => s.app?.model ?? null);
  const progress = useStore((s) => s.modelProgress);
  const [asked, setAsked] = useState(false);
  if (!model || model.ready) return null;

  const run = (act: () => Promise<unknown>) => {
    setAsked(true);
    act().catch(toastError).finally(() => setAsked(false));
  };

  if (progress && isAtWork(progress)) {
    const known = progress.phase === "downloading" && progress.totalBytes > 0;
    return (
      <div className="hm-model" data-testid="model-progress">
        <Progress label={t("modelProgress")} value={known ? progress.bytesDownloaded / progress.totalBytes : null} line={phaseWords(t, progress, locale)} />
        <Button kind="plain" busy={asked} onPress={() => run(() => client().cancelModel())}>{t("modelCancel")}</Button>
      </div>
    );
  }

  const failed = progress?.phase === "error";
  const size = sizeOf(model, progress);
  const tight = isTight(model, size);
  return (
    <Notice
      tone={failed ? "danger" : "plain"}
      title={failed ? t("modelFailed") : t("modelTitle")}
      data-testid="model-missing"
      acts={
        <Button
          icon={failed ? "retry" : "download"}
          busy={asked}
          why={tight ? t("modelSpace", { free: gigabytes(locale, model.freeDiskGb * GIGA) }) : undefined}
          aria-describedby={tight ? "hm-model-why" : undefined}
          onPress={() => run(() => client().prepareModel())}
        >
          {failed ? t("retry") : t("modelGet")}
        </Button>
      }
    >
      {failed ? t("modelFailedLine") : size > 0 ? t("getSize", { size: gigabytes(locale, size) }) : t("getOnce")}
      {tight && <>{" "}<span id="hm-model-why">{t("modelSpace", { free: gigabytes(locale, model.freeDiskGb * GIGA) })}</span></>}
    </Notice>
  );
}
