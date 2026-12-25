import { useState } from "react";
import { MODEL_TIERS, type LocaleCode, type ModelReadinessStatus, type ModelSetupProgressEvent } from "@cocoon/shared";
import { toastError } from "../../client/say.js";
import { client, useLocale, useStore } from "../../client/store.js";
import { homeWords } from "../../i18n/home.js";
import { useT } from "../../i18n/index.js";
import { Button, Progress } from "@cocoon/kit";
import "./ModelSetup.css";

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

export type Say = (key: keyof typeof homeWords.en, values?: Record<string, string | number>) => string;

/** One line says what goes on; the amount stands under it while it grows. */
function phaseWords(t: Say, { phase, totalBytes }: ModelSetupProgressEvent): string {
  if (phase === "verifying") return t("modelVerifying");
  if (phase === "activating") return t("modelActivating");
  return phase === "downloading" && totalBytes > 0 ? t("modelProgress") : t("modelChecking");
}

const AT_WORK = new Set<ModelSetupProgressEvent["phase"]>(["checking", "downloading", "verifying", "activating"]);
export const isAtWork = (progress: ModelSetupProgressEvent | null): boolean => progress !== null && AT_WORK.has(progress.phase);

/** The download does not fit in the room that is left. */
export const isTight = (model: ModelReadinessStatus, size: number) => size > 0 && model.freeDiskGb * GIGA < size;

/** What answers is not there, though its files are: only the installer of Cocoon brings it back, no download does. */
export const isBroken = ({ installedModelPresent, runtimePresent }: ModelReadinessStatus) => installedModelPresent && !runtimePresent;

/** Under it the engine refuses to start. A computer sold with 8 GB says a little less: its own parts keep some. */
const LEAST_GB = MODEL_TIERS.small.targetRamGb;
export const isWeak = ({ totalRamGb }: ModelReadinessStatus) => totalRamGb > 0 && totalRamGb < LEAST_GB - 0.5;
/** The files are there, and the engine asks for a little room to start. */
const START_GB = 0.5;
const isFull = ({ installedModelPresent, freeDiskGb }: ModelReadinessStatus) => installedModelPresent && freeDiskGb < START_GB;

/** Why no download would help. Nothing when one would. */
function dead(t: Say, model: ModelReadinessStatus, locale: LocaleCode): { title: string; why: string } | null {
  if (isWeak(model)) {
    const has = gigabytes(locale, Math.round(model.totalRamGb) * GIGA);
    return { title: t("modelNever"), why: t("modelWeak", { has, needs: gigabytes(locale, LEAST_GB * GIGA) }) };
  }
  if (isBroken(model)) return { title: t("modelTitle"), why: t("modelBroken") };
  return isFull(model) ? { title: t("modelFull"), why: t("modelFullLine") } : null;
}

/** Says what is missing and its size, and downloads it when the person asks. Nothing when it is ready and nothing comes. */
export function ModelSetup() {
  const t = useT(homeWords);
  const locale = useLocale();
  const model = useStore((s) => s.app?.model ?? null);
  const progress = useStore((s) => s.modelProgress);
  const [asked, setAsked] = useState(false);

  const run = (act: () => Promise<unknown>) => {
    setAsked(true);
    act().catch(toastError).finally(() => setAsked(false));
  };

  if (!model) return null;
  if (progress && isAtWork(progress)) {
    const known = progress.phase === "downloading" && progress.totalBytes > 0;
    return (
      <div className="hm-model" data-testid="model-progress">
        <Progress
          label={phaseWords(t, progress)}
          value={known ? progress.bytesDownloaded / progress.totalBytes : null}
          line={known ? t("modelAmount", { done: gigabytes(locale, progress.bytesDownloaded), total: gigabytes(locale, progress.totalBytes) }) : undefined}
        />
        <Button kind="plain" busy={asked} onPress={() => run(() => client().cancelModel())}>{t("modelCancel")}</Button>
      </div>
    );
  }

  if (model.ready) return null;
  const end = dead(t, model, locale);
  if (end) {
    return (
      <div className="hm-model" data-testid="model-missing">
        <div>
          <h2>{end.title}</h2>
          <p>{end.why}</p>
        </div>
      </div>
    );
  }

  const failed = progress?.phase === "error";
  const size = sizeOf(model, progress);
  const amount = gigabytes(locale, size);
  const noRoom = isTight(model, size) ? t("modelSpace", { size: amount, free: gigabytes(locale, model.freeDiskGb * GIGA) }) : undefined;
  return (
    <div className="hm-model" data-testid="model-missing">
      <div role={failed ? "alert" : undefined}>
        <h2>{failed ? t("modelFailed") : t("modelTitle")}</h2>
        <p id="hm-model-why">{noRoom ?? (failed ? t("modelFailedLine") : size > 0 ? t("getSize", { size: amount }) : t("getOnce"))}</p>
      </div>
      <Button kind="solid" busy={asked} why={noRoom} aria-describedby="hm-model-why" onPress={() => run(() => client().prepareModel())}>
        {failed ? t("retry") : t("modelGet")}
      </Button>
    </div>
  );
}
