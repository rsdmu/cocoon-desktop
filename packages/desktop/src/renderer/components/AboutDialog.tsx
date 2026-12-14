import React, { useEffect } from "react";
import type {
  DiagnosticsInfo,
  LocaleCode,
  ModelReadinessStatus,
  ModelSetupProgressEvent,
} from "@cocoon/shared";
import type { TranslationDictionary } from "../i18n";

interface AboutDialogProps {
  t: TranslationDictionary;
  locale: LocaleCode;
  diagnostics: DiagnosticsInfo | null;
  licensesText: string;
  onClose: () => void;
  modelStatus?: ModelReadinessStatus | null;
  modelProgress?: ModelSetupProgressEvent | null;
  onUpgradeModel?: () => void;
  onRollbackModel?: () => void;
  onCancelModelSetup?: () => void;
}

const ACTIVE_PROGRESS_PHASES = new Set<ModelSetupProgressEvent["phase"]>([
  "checking",
  "downloading",
  "verifying",
  "activating",
]);

function formatTierName(tier: DiagnosticsInfo["tier"], locale: LocaleCode): string {
  if (locale === "fr") {
    if (tier === "small") return "Petit (8 Go RAM)";
    if (tier === "medium") return "Moyen (16 Go RAM)";
    return "Grand (32 Go RAM)";
  }
  if (tier === "small") return "Small (8 GB RAM)";
  if (tier === "medium") return "Medium (16 GB RAM)";
  return "Large (32 GB RAM)";
}

/**
 * Only surface in Cocoon displaying local runtime engine, bundled model filename/licence,
 * hardware diagnostics, offline/telemetry guarantees, and full third-party notices.
 */
export const AboutDialog: React.FC<AboutDialogProps> = ({
  t,
  locale,
  diagnostics,
  licensesText,
  onClose,
  modelStatus = null,
  modelProgress = null,
  onUpgradeModel,
  onRollbackModel,
  onCancelModelSetup,
}) => {
  const isMaintenanceBusy = Boolean(
    modelProgress && ACTIVE_PROGRESS_PHASES.has(modelProgress.phase),
  );
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="about-dialog-title"
    >
      <div className="modal-card modal-card-lg">
        <div className="modal-header">
          <h2 id="about-dialog-title">{t.aboutTitle}</h2>
          <p className="modal-subtitle">{t.aboutSubtitle}</p>
        </div>

        {diagnostics ? (
          <dl className="diagnostics-grid">
            <div>
              <dt>{t.aboutVersion}</dt>
              <dd>{diagnostics.appVersion}</dd>
            </div>
            <div>
              <dt>{t.aboutTier}</dt>
              <dd>{formatTierName(diagnostics.tier, locale)}</dd>
            </div>
            <div>
              <dt>{t.aboutRuntime}</dt>
              <dd>
                {diagnostics.runtimeEngine} ({diagnostics.runtimeVersion})
              </dd>
            </div>
            <div>
              <dt>{t.aboutModelFile}</dt>
              <dd>
                {diagnostics.modelFilename} ({diagnostics.modelLicense}) —{" "}
                {diagnostics.modelLoaded
                  ? t.aboutModelStatusLoaded
                  : t.aboutModelStatusMissing}
              </dd>
            </div>
            <div>
              <dt>{t.aboutExecutionMode}</dt>
              <dd>
                {diagnostics.executionMode === "auto_gpu"
                  ? "Auto GPU / CPU"
                  : "CPU"}
              </dd>
            </div>
            <div>
              <dt>{t.aboutHardware}</dt>
              <dd>
                {diagnostics.platform}/{diagnostics.arch} ·{" "}
                {diagnostics.totalRamGb} GB RAM · {diagnostics.cpuCores} cores
              </dd>
            </div>
            <div>
              <dt>{t.aboutOfflineStatus}</dt>
              <dd>
                {diagnostics.offlineMode
                  ? t.aboutOfflineYes
                  : t.aboutOfflineOptionalActive}
              </dd>
            </div>
            <div>
              <dt>{t.aboutTelemetry}</dt>
              <dd>{t.aboutTelemetryDisabled}</dd>
            </div>
            <div>
              <dt>{t.aboutApprovedFolders}</dt>
              <dd>{diagnostics.approvedFolderCount}</dd>
            </div>
          </dl>
        ) : null}

        {modelStatus ? (
          <section className="model-maintenance-section" aria-label={t.aboutModelMaintenanceHeading}>
            <h3 className="subsection-heading">{t.aboutModelMaintenanceHeading}</h3>
            <dl className="diagnostics-grid">
              <div>
                <dt>{t.aboutActivePrecision}</dt>
                <dd>{modelStatus.activeQuantization ?? "—"}</dd>
              </div>
              <div>
                <dt>{t.aboutStorageType}</dt>
                <dd>
                  {modelStatus.storageIsSsd ? t.aboutStorageSsdYes : t.aboutStorageSsdNo} ·{" "}
                  {modelStatus.freeDiskGb.toFixed(1)} {locale === "fr" ? "Go" : "GB"}
                </dd>
              </div>
              <div>
                <dt>{t.aboutRollbackCount}</dt>
                <dd>{modelStatus.rollbackCount}</dd>
              </div>
            </dl>

            {isMaintenanceBusy && modelProgress ? (
              <div className="banner banner-info" style={{ marginTop: "8px" }} aria-live="polite">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                  <span>
                    {locale === "fr" ? modelProgress.messageFr : modelProgress.messageEn} ·{" "}
                    {Math.max(0, Math.min(100, Math.round(modelProgress.percent)))}%
                  </span>
                  {onCancelModelSetup ? (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={onCancelModelSetup}
                      disabled={modelProgress.phase === "activating"}
                    >
                      {t.modelSetupCancel}
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}

            {modelStatus.canUpgradePrecision || modelStatus.canRollback ? (
              <div
                className="maintenance-actions"
                style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginTop: "10px" }}
              >
                {modelStatus.canUpgradePrecision && onUpgradeModel ? (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={onUpgradeModel}
                    disabled={isMaintenanceBusy}
                  >
                    {t.aboutUpgradePrecisionButton}
                    {modelStatus.upgradeTargetQuantization
                      ? ` (${modelStatus.upgradeTargetQuantization})`
                      : ""}
                  </button>
                ) : null}
                {modelStatus.canRollback && onRollbackModel ? (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={onRollbackModel}
                    disabled={isMaintenanceBusy}
                  >
                    {t.aboutRollbackButton}
                  </button>
                ) : null}
              </div>
            ) : null}
          </section>
        ) : null}

        <div className="licenses-section">
          <h3 className="subsection-heading">{t.aboutLicensesHeading}</h3>
          <pre className="licenses-box">{licensesText}</pre>
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onClose}
          >
            {t.closeButton}
          </button>
        </div>
      </div>
    </div>
  );
};
