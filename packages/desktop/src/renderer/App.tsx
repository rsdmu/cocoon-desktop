import React, { useCallback, useEffect, useState } from "react";
import type {
  ConnectorStatus,
  DiagnosticsInfo,
  EditReceipt,
  FileGrant,
  InitialAppState,
  LocaleCode,
  ModelReadinessStatus,
  ModelSetupProgressEvent,
  PendingApprovalRequest,
  PreviewArtifact,
  TaskShortcut,
  TaskStreamPhase,
} from "@cocoon/shared";
import { AboutDialog } from "./components/AboutDialog";
import { ApprovalDialog } from "./components/ApprovalDialog";
import { ConnectionsModal } from "./components/ConnectionsModal";
import { FileStrip } from "./components/FileStrip";
import { ModelStatusBanner } from "./components/ModelStatusBanner";
import { OnboardingBanner } from "./components/OnboardingBanner";
import { PreviewPane } from "./components/PreviewPane";
import { TaskBar } from "./components/TaskBar";
import { getTranslations } from "./i18n";

export const App: React.FC = () => {
  const [locale, setLocale] = useState<LocaleCode>("en");
  const [showOnboarding, setShowOnboarding] = useState<boolean>(false);
  const [grants, setGrants] = useState<FileGrant[]>([]);
  const [connectors, setConnectors] = useState<ConnectorStatus[]>([]);
  const [examples, setExamples] = useState<InitialAppState["examples"]>([]);

  const [prompt, setPrompt] = useState<string>("");
  const [shortcut, setShortcut] = useState<TaskShortcut | undefined>(undefined);
  const [selectedFiles, setSelectedFiles] = useState<string[]>([]);

  const [activeRequestId, setActiveRequestId] = useState<string | null>(null);
  const [lastPreviewRequestId, setLastPreviewRequestId] = useState<string | null>(
    null,
  );
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [isApplying, setIsApplying] = useState<boolean>(false);
  const [isRestoring, setIsRestoring] = useState<boolean>(false);
  const [isDecidingApproval, setIsDecidingApproval] = useState<boolean>(false);

  const [preview, setPreview] = useState<PreviewArtifact | null>(null);
  const [lastReceipt, setLastReceipt] = useState<EditReceipt | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [approvalModalRequest, setApprovalModalRequest] =
    useState<PendingApprovalRequest | null>(null);
  const [showConnections, setShowConnections] = useState<boolean>(false);
  const [showAbout, setShowAbout] = useState<boolean>(false);
  const [diagnostics, setDiagnostics] = useState<DiagnosticsInfo | null>(null);
  const [licensesText, setLicensesText] = useState<string>("");
  const [modelStatus, setModelStatus] = useState<ModelReadinessStatus | null>(null);
  const [modelProgress, setModelProgress] = useState<ModelSetupProgressEvent | null>(null);
  const [streamingPhase, setStreamingPhase] = useState<TaskStreamPhase | null>(null);
  const [streamingText, setStreamingText] = useState<string>("");
  const [activeToolStep, setActiveToolStep] = useState<string | null>(null);

  const t = getTranslations(locale);
  const hasConnectedOptional = connectors.some((c) => c.connected);

  const refreshState = useCallback(async () => {
    if (!window.cocoon) return;
    const state = await window.cocoon.getState();
    setLocale(state.locale);
    document.documentElement.lang = state.locale;
    setGrants(state.grants);
    setConnectors(state.connectors);
    setExamples(state.examples);
    setShowOnboarding(state.firstRun);
    if (state.modelStatus) {
      setModelStatus(state.modelStatus);
    }
    if (state.recentReceipts.length > 0 && !lastReceipt) {
      setLastReceipt(state.recentReceipts[0]);
    }
  }, [lastReceipt]);

  useEffect(() => {
    void refreshState();
  }, [refreshState]);

  useEffect(() => {
    if (!window.cocoon?.onTaskStream) return;
    return window.cocoon.onTaskStream((event) => {
      setStreamingPhase(event.phase);
      if (event.accumulatedText !== undefined) {
        setStreamingText(event.accumulatedText);
      } else if (event.tokenDelta) {
        setStreamingText((prev) => `${prev}${event.tokenDelta}`);
      }
      if (event.phase === "tool_call" || event.phase === "tool_result") {
        setActiveToolStep(event.toolSummary ?? event.toolName ?? null);
      } else if (event.phase === "streaming" || event.phase === "finalizing") {
        setActiveToolStep(null);
      }
    });
  }, []);

  useEffect(() => {
    if (!window.cocoon?.onModelProgress) return;
    return window.cocoon.onModelProgress((event) => {
      setModelProgress(event);
    });
  }, []);

  const handleChangeLocale = async (nextLocale: LocaleCode) => {
    setLocale(nextLocale);
    document.documentElement.lang = nextLocale;
    if (!window.cocoon) return;
    await window.cocoon.setLocale(nextLocale);
    const updated = await window.cocoon.getState();
    setExamples(updated.examples);
  };

  const handlePickFiles = async () => {
    if (!window.cocoon) return;
    const picked = await window.cocoon.pickFiles();
    if (picked.length > 0) {
      setSelectedFiles((prev) => Array.from(new Set([...prev, ...picked])));
      setShowOnboarding(false);
      const updated = await window.cocoon.getState();
      setGrants(updated.grants);
    }
  };

  const handleGrantFolder = async () => {
    if (!window.cocoon) return;
    const grant = await window.cocoon.grantFolder();
    if (grant) {
      setGrants((prev) => {
        const filtered = prev.filter((g) => g.id !== grant.id);
        return [...filtered, grant];
      });
      setShowOnboarding(false);
    }
  };

  const handleRevokeGrant = async (grantId: string) => {
    if (!window.cocoon) return;
    await window.cocoon.revokeGrant(grantId);
    setGrants((prev) => prev.filter((g) => g.id !== grantId));
  };

  const handleSelectExample = async (exampleId: string) => {
    if (!window.cocoon) return;
    try {
      setErrorMessage(null);
      const loaded = await window.cocoon.loadExample(exampleId);
      const found = examples.find((e) => e.id === exampleId);
      setSelectedFiles(loaded.files);
      setPrompt(loaded.prompt);
      setShortcut(found?.shortcut);
      setShowOnboarding(false);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    }
  };

  const handleTryFirstExample = async () => {
    if (examples.length > 0) {
      await handleSelectExample(examples[0].id);
    }
  };

  const handleRunTask = async () => {
    if (!window.cocoon || !prompt.trim()) return;
    const requestId = `task-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setActiveRequestId(requestId);
    setIsRunning(true);
    setStreamingPhase("starting");
    setStreamingText("");
    setActiveToolStep(null);
    setErrorMessage(null);
    setStatusMessage(null);
    setShowOnboarding(false);

    try {
      const result = await window.cocoon.runTask({
        id: requestId,
        prompt: prompt.trim(),
        shortcut,
        locale,
        selectedFiles,
      });

      if (result.status === "cancelled") {
        setStatusMessage(t.taskCancelledNotice);
        return;
      }
      if (result.status === "error") {
        setErrorMessage(result.errorMessage ?? "Unable to complete this task.");
        return;
      }
      if (result.preview) {
        setPreview(result.preview);
        setLastPreviewRequestId(result.requestId);
        if (result.status === "needs_approval" && result.preview.pendingAction) {
          setApprovalModalRequest(result.preview.pendingAction);
        }
      }
      if (result.receipt) {
        setLastReceipt(result.receipt);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setIsRunning(false);
      setActiveRequestId(null);
      setStreamingPhase(null);
      setStreamingText("");
      setActiveToolStep(null);
    }
  };

  const handleCancelTask = async () => {
    if (!window.cocoon || !activeRequestId) return;
    await window.cocoon.cancelTask(activeRequestId);
  };

  const handleApplyPreview = async () => {
    if (!window.cocoon || !lastPreviewRequestId) return;
    setIsApplying(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const receipt = await window.cocoon.applyPreview(lastPreviewRequestId);
      setLastReceipt(receipt);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setIsApplying(false);
    }
  };

  const handleUndoRevision = async (revisionId: string) => {
    if (!window.cocoon) return;
    setIsRestoring(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const restored = await window.cocoon.restoreRevision(revisionId);
      setLastReceipt(restored);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setIsRestoring(false);
    }
  };

  const handleApprovalDecision = async (approved: boolean) => {
    if (!window.cocoon || !approvalModalRequest) return;
    setIsDecidingApproval(true);
    setErrorMessage(null);
    try {
      const result = await window.cocoon.decideApproval({
        requestId: approvalModalRequest.id,
        approved,
        decidedAt: new Date().toISOString(),
      });
      setApprovalModalRequest(null);
      if (result.status === "cancelled") {
        setStatusMessage(t.taskCancelledNotice);
      } else if (result.status === "error") {
        setErrorMessage(result.errorMessage ?? "Action could not be completed.");
      } else {
        if (result.preview) setPreview(result.preview);
        if (result.receipt) setLastReceipt(result.receipt);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
      setApprovalModalRequest(null);
    } finally {
      setIsDecidingApproval(false);
    }
  };

  const handleToggleConnector = async (
    connectorId: ConnectorStatus["id"],
    enabled: boolean,
  ) => {
    if (!window.cocoon) return;
    const updated = await window.cocoon.toggleConnector(connectorId, enabled);
    setConnectors((prev) =>
      prev.map((c) => (c.id === updated.id ? updated : c)),
    );
  };

  const handleOpenAbout = async () => {
    setShowAbout(true);
    if (!window.cocoon) return;
    const [diag, lic, mStatus] = await Promise.all([
      window.cocoon.getDiagnostics(),
      window.cocoon.getLicenses(),
      window.cocoon.getModelStatus ? window.cocoon.getModelStatus() : Promise.resolve(null),
    ]);
    setDiagnostics(diag);
    setLicensesText(lic);
    if (mStatus) setModelStatus(mStatus);
  };

  const handlePrepareModel = async (upgrade = false) => {
    if (!window.cocoon?.prepareLocalModel) return;
    try {
      const updated = await window.cocoon.prepareLocalModel({ upgrade });
      setModelStatus(updated);
      if (showAbout) {
        setDiagnostics(await window.cocoon.getDiagnostics());
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    }
  };

  const handleCancelModelSetup = async () => {
    if (!window.cocoon?.cancelModelPrepare) return;
    await window.cocoon.cancelModelPrepare();
  };

  const handleRollbackModel = async () => {
    if (!window.cocoon?.rollbackLocalModel) return;
    try {
      const updated = await window.cocoon.rollbackLocalModel();
      setModelStatus(updated);
      if (showAbout) {
        setDiagnostics(await window.cocoon.getDiagnostics());
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    }
  };

  const handleOpenPath = async (filePath: string) => {
    if (!window.cocoon) return;
    try {
      await window.cocoon.openPath(filePath);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand-group">
          <span className="brand-mark" aria-hidden="true">
            C
          </span>
          <h1 className="brand-title">{t.appName}</h1>
          <span
            className={`privacy-badge ${hasConnectedOptional ? "badge-optional" : "badge-offline"}`}
          >
            {hasConnectedOptional ? t.connectedBadge : t.offlineBadge}
          </span>
        </div>

        <nav className="header-actions" aria-label="Application">
          <div
            className="segmented-control"
            role="group"
            aria-label={t.languageLabel}
          >
            <button
              type="button"
              className={`seg-btn ${locale === "en" ? "active" : ""}`}
              onClick={() => void handleChangeLocale("en")}
              aria-pressed={locale === "en"}
            >
              EN
            </button>
            <button
              type="button"
              className={`seg-btn ${locale === "fr" ? "active" : ""}`}
              onClick={() => void handleChangeLocale("fr")}
              aria-pressed={locale === "fr"}
            >
              FR
            </button>
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setShowConnections(true)}
          >
            {t.connectionsButton}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => void handleOpenAbout()}
          >
            {t.aboutButton}
          </button>
        </nav>
      </header>

      <main className="app-main">
        {showOnboarding ? (
          <OnboardingBanner
            t={t}
            locale={locale}
            onChangeLocale={(loc) => void handleChangeLocale(loc)}
            onPickFiles={() => void handlePickFiles()}
            onTryFirstExample={() => void handleTryFirstExample()}
            onDismiss={() => setShowOnboarding(false)}
          />
        ) : null}

        <ModelStatusBanner
          t={t}
          locale={locale}
          modelStatus={modelStatus}
          modelProgress={modelProgress}
          onStartSetup={() => void handlePrepareModel(false)}
          onCancelSetup={() => void handleCancelModelSetup()}
        />

        <TaskBar
          t={t}
          prompt={prompt}
          shortcut={shortcut}
          isRunning={isRunning}
          onPromptChange={setPrompt}
          onShortcutToggle={(next) =>
            setShortcut((prev) => (prev === next ? undefined : next))
          }
          onRun={() => void handleRunTask()}
          onCancel={() => void handleCancelTask()}
        />

        <FileStrip
          t={t}
          locale={locale}
          selectedFiles={selectedFiles}
          grants={grants}
          examples={examples}
          disabled={isRunning}
          onPickFiles={() => void handlePickFiles()}
          onRemoveFile={(filePath) =>
            setSelectedFiles((prev) => prev.filter((f) => f !== filePath))
          }
          onGrantFolder={() => void handleGrantFolder()}
          onRevokeGrant={(id) => void handleRevokeGrant(id)}
          onSelectExample={(id) => void handleSelectExample(id)}
        />

        <PreviewPane
          t={t}
          preview={preview}
          lastReceipt={lastReceipt}
          statusMessage={statusMessage}
          errorMessage={errorMessage}
          isRunning={isRunning}
          streamingPhase={streamingPhase}
          streamingText={streamingText}
          activeToolStep={activeToolStep}
          isApplying={isApplying}
          isRestoring={isRestoring}
          onApplyPreview={() => void handleApplyPreview()}
          onOpenApproval={() => {
            if (preview?.pendingAction) {
              setApprovalModalRequest(preview.pendingAction);
            }
          }}
          onUndoRevision={(revId) => void handleUndoRevision(revId)}
          onOpenPath={(filePath) => void handleOpenPath(filePath)}
        />
      </main>

      {approvalModalRequest ? (
        <ApprovalDialog
          t={t}
          request={approvalModalRequest}
          isSubmitting={isDecidingApproval}
          onApprove={() => void handleApprovalDecision(true)}
          onCancel={() => void handleApprovalDecision(false)}
        />
      ) : null}

      {showConnections ? (
        <ConnectionsModal
          t={t}
          locale={locale}
          connectors={connectors}
          onToggle={(id, enabled) => void handleToggleConnector(id, enabled)}
          onClose={() => setShowConnections(false)}
        />
      ) : null}

      {showAbout ? (
        <AboutDialog
          t={t}
          locale={locale}
          diagnostics={diagnostics}
          licensesText={licensesText}
          modelStatus={modelStatus}
          modelProgress={modelProgress}
          onUpgradeModel={() => void handlePrepareModel(true)}
          onRollbackModel={() => void handleRollbackModel()}
          onCancelModelSetup={() => void handleCancelModelSetup()}
          onClose={() => setShowAbout(false)}
        />
      ) : null}
    </div>
  );
};
