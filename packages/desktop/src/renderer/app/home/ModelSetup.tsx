import { useEffect, useState } from "react";
import { LEAST_GB, MODEL_TIERS, type LocaleCode, type ModelReadinessStatus, type ModelSetupProgressEvent } from "@cocoon/shared";
import { isWeak } from "../../client/assistant.js";
import { toastError } from "../../client/say.js";
import { client, useLocale, useStore } from "../../client/store.js";
import { homeWords } from "../../i18n/home.js";
import { useT } from "../../i18n/index.js";
import { Button, Progress, tagOf } from "@cocoon/kit";
import "./ModelSetup.css";

const GIGA = 1e9;
/** The free room is counted in powers of two. */
const GIB = 1024 ** 3;
/** What the gateway leaves free on the disk, or it refuses. */
const ROOM = 0.5 * GIB;

export function gigabytes(locale: LocaleCode, bytes: number): string {
  const digits = bytes >= 10 * GIGA ? 0 : 1;
  return new Intl.NumberFormat(tagOf(locale), { style: "unit", unit: "gigabyte", maximumFractionDigits: digits }).format(bytes / GIGA);
}

/** What the download takes: the size it announced, else that of the version for this computer. */
export function sizeOf(model: ModelReadinessStatus, progress: ModelSetupProgressEvent | null): number {
  if (progress && progress.totalBytes > 0) return progress.totalBytes;
  const tier = MODEL_TIERS[model.recommendedTier];
  return tier ? tier.modelSizeBytes : 0;
}

export type Say = (key: keyof typeof homeWords.en, values?: Record<string, string | number>) => string;

/** One line says what goes on; the amount stands under it while it grows. */
export function phaseWords(t: Say, { phase, totalBytes }: ModelSetupProgressEvent): string {
  if (phase === "verifying") return t("modelVerifying");
  if (phase === "activating") return t("modelActivating");
  return phase === "downloading" && totalBytes > 0 ? t("modelProgress") : t("modelChecking");
}

const AT_WORK = new Set<ModelSetupProgressEvent["phase"]>(["checking", "downloading", "verifying", "activating"]);
export const isAtWork = (progress: ModelSetupProgressEvent | null): boolean => progress !== null && AT_WORK.has(progress.phase);

/** What is still to come: what an earlier download left on the disk is not taken twice. */
export const leftOf = (model: ModelReadinessStatus, size: number) => Math.max(0, size - model.keptBytes);

/** What is still to come does not fit in the room that is left. A disk that could not be read says 0: it is tried. */
export const isTight = (model: ModelReadinessStatus, size: number) => {
  const left = leftOf(model, size);
  return left > 0 && model.freeDiskGb > 0 && model.freeDiskGb * GIB < left + ROOM;
};

/** One sentence for each reason, with what to do. Without a reason, what to look at first. */
const FAILED = { network: "modelNetwork", space: "modelFull", damaged: "modelDamaged", other: "modelOther" } as const;
export const failedWords = (t: Say, { why }: ModelSetupProgressEvent): string => t(why ? FAILED[why] : "modelFailedLine");

/** What is asked of the computer again while its disk is full: the person makes room elsewhere, then comes back. */
const LOOK_MS = 15_000;
function useRoom(tight: boolean): void {
  useEffect(() => {
    if (!tight) return;
    const look = () => void client().model().catch(() => undefined);
    const timer = setInterval(look, LOOK_MS);
    window.addEventListener("focus", look);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", look);
    };
  }, [tight]);
}

/** What answers is not there, though its files are: only the installer of Cocoon brings it back, no download does. */
export const isBroken = ({ installedModelPresent, runtimePresent }: ModelReadinessStatus) => installedModelPresent && !runtimePresent;

export function weakWords(t: Say, model: ModelReadinessStatus, locale: LocaleCode): string {
  if (model.otherChip) return t("modelChip");
  const has = gigabytes(locale, Math.round(model.totalRamGb) * GIGA);
  return t("modelWeak", { has, needs: gigabytes(locale, LEAST_GB * GIGA) });
}

/** Why no download would help. Nothing when one would. */
function dead(t: Say, model: ModelReadinessStatus, locale: LocaleCode): { title: string; why: string } | null {
  if (isWeak(model)) return { title: t("modelNever"), why: weakWords(t, model, locale) };
  return isBroken(model) ? { title: t("modelTitle"), why: t("modelBroken") } : null;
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

  const size = model ? sizeOf(model, progress) : 0;
  const tight = model !== null && !model.ready && isTight(model, size);
  useRoom(tight);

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

  const failed = progress?.phase === "error" ? progress : null;
  const left = leftOf(model, size);
  const amount = gigabytes(locale, left);
  const noRoom = tight ? t("modelSpace", { size: gigabytes(locale, left + ROOM), free: gigabytes(locale, model.freeDiskGb * GIB) }) : undefined;
  const takes = left > 0 ? t(left < size ? "getRest" : "getSize", { size: amount }) : t("getOnce");
  return (
    <div className="hm-model" data-testid="model-missing">
      <div role={failed ? "alert" : undefined}>
        <h2>{failed ? t("modelFailed") : t("modelTitle")}</h2>
        <p id="hm-model-why">{noRoom ?? (failed ? failedWords(t, failed) : takes)}</p>
        {model.slow && !noRoom && !failed && <p id="hm-model-slow">{t("getSlow")}</p>}
      </div>
      <Button kind="solid" busy={asked} why={noRoom} aria-describedby="hm-model-why hm-model-slow" onPress={() => run(() => client().prepareModel())}>
        {failed ? t("retry") : t("modelGet")}
      </Button>
    </div>
  );
}
