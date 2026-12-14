import React, { useState } from "react";
import type { LocaleCode, ModelReadinessStatus, ModelSetupProgressEvent } from "@cocoon/shared";
import type { TranslationDictionary } from "../i18n";

export interface ModelStatusBannerProps {
  t: TranslationDictionary;
  locale: LocaleCode;
  modelStatus: ModelReadinessStatus | null;
  modelProgress: ModelSetupProgressEvent | null;
  onStartSetup: () => void;
  onCancelSetup: () => void;
}

const ACTIVE_PHASES = new Set<ModelSetupProgressEvent["phase"]>([
  "checking",
  "downloading",
  "verifying",
  "activating",
]);

function formatSize(bytes: number, locale: LocaleCode): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return locale === "fr" ? "0 Mo" : "0 MB";
  const gb = bytes / 1024 ** 3;
  if (gb >= 1) {
    const label = gb.toFixed(1);
    return locale === "fr" ? `${label.replace(".", ",")} Go` : `${label} GB`;
  }
  const mb = Math.max(0.1, bytes / 1024 ** 2);
  const label = mb >= 10 ? Math.round(mb).toString() : mb.toFixed(1);
  return locale === "fr" ? `${label.replace(".", ",")} Mo` : `${label} MB`;
}

function getProgressCopy(progress: ModelSetupProgressEvent, locale: LocaleCode, t: TranslationDictionary): string {
  const custom = (locale === "fr" ? progress.messageFr : progress.messageEn).trim();
  if (custom.length > 0) return custom;
  if (progress.phase === "verifying") return t.modelProgressVerifying;
  if (progress.phase === "done") return t.modelProgressDone;
  return t.modelProgressDownloading;
}

/**
 * Calm, plain-language setup/progress/storage banner.
 * Returns `null` when ready with no warnings; never shows technical model/quantization jargon.
 */
export const ModelStatusBanner: React.FC<ModelStatusBannerProps> = ({
  t, locale, modelStatus, modelProgress, onStartSetup, onCancelSetup,
}) => {
  const [dismissedNotice, setDismissedNotice] = useState<boolean>(false);

  const isProgressActive = Boolean(modelProgress && ACTIVE_PHASES.has(modelProgress.phase));
  const warnings = locale === "fr" ? (modelStatus?.warningsFr ?? []) : (modelStatus?.warningsEn ?? []);
  const hasWarnings = (modelStatus?.warningsEn.length ?? 0) > 0;

  if (isProgressActive && modelProgress) {
    const percent = Math.max(0, Math.min(100, Math.round(modelProgress.percent)));
    const sizeText = modelProgress.totalBytes > 0
      ? `${formatSize(modelProgress.bytesDownloaded, locale)} / ${formatSize(modelProgress.totalBytes, locale)}`
      : null;

    return (
      <section className="banner banner-info model-status-banner" aria-live="polite">
        <div className="model-status-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px" }}>
          <div>
            <strong>{t.modelSetupTitle}</strong>
            <p className="muted-inline">
              {getProgressCopy(modelProgress, locale, t)} · {percent}%{sizeText ? ` (${sizeText})` : ""}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onCancelSetup}
            disabled={modelProgress.phase === "activating"}
          >
            {t.modelSetupCancel}
          </button>
        </div>
        <div
          className="model-progress-track"
          role="progressbar"
          aria-label={t.modelSetupTitle}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          style={{ marginTop: "8px", height: "6px", borderRadius: "999px", background: "var(--border-subtle)", overflow: "hidden" }}
        >
          <div
            className="model-progress-fill"
            style={{ width: `${percent}%`, height: "100%", background: "var(--accent-primary)", transition: "width 120ms ease-out" }}
          />
        </div>
      </section>
    );
  }

  if (modelProgress?.phase === "error") {
    return (
      <section className="banner banner-error model-status-banner" role="alert">
        <div className="model-status-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px" }}>
          <span>{locale === "fr" ? modelProgress.messageFr : modelProgress.messageEn}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onStartSetup}>
            {t.modelSetupButton}
          </button>
        </div>
      </section>
    );
  }

  if (!modelStatus) return null;

  if (!modelStatus.ready) {
    return (
      <section className="banner banner-info model-status-banner" aria-label={t.modelSetupTitle}>
        <div className="model-status-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
          <div>
            <strong>{t.modelSetupTitle}</strong>
            <p className="muted-inline">{t.modelSetupBody}</p>
            {warnings.length > 0 ? (
              <ul className="warning-list">
                {warnings.map((warning, idx) => <li key={idx}>{warning}</li>)}
              </ul>
            ) : null}
          </div>
          {!modelStatus.installedModelPresent ? (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onStartSetup}>
              {t.modelSetupButton}
            </button>
          ) : null}
        </div>
      </section>
    );
  }

  if (hasWarnings && !dismissedNotice) {
    return (
      <section className="banner banner-warning model-status-banner" aria-live="polite">
        <div className="model-status-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px" }}>
          <div>
            {warnings.map((warning, idx) => (
              <p key={idx} className="muted-inline" style={{ color: "inherit" }}>{warning}</p>
            ))}
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDismissedNotice(true)}>
            {t.modelNoticeDismiss}
          </button>
        </div>
      </section>
    );
  }

  return null;
};
