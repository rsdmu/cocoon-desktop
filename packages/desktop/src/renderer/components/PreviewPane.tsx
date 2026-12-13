import React, { useState } from "react";
import type { EditReceipt, PreviewArtifact } from "@cocoon/shared";
import type { TranslationDictionary } from "../i18n";

interface PreviewPaneProps {
  t: TranslationDictionary;
  preview: PreviewArtifact | null;
  lastReceipt: EditReceipt | null;
  statusMessage: string | null;
  errorMessage: string | null;
  isApplying: boolean;
  isRestoring: boolean;
  onApplyPreview: () => void;
  onOpenApproval: () => void;
  onUndoRevision: (revisionId: string) => void;
  onOpenPath: (filePath: string) => void;
}

export const PreviewPane: React.FC<PreviewPaneProps> = ({
  t,
  preview,
  lastReceipt,
  statusMessage,
  errorMessage,
  isApplying,
  isRestoring,
  onApplyPreview,
  onOpenApproval,
  onUndoRevision,
  onOpenPath,
}) => {
  const [viewMode, setViewMode] = useState<"content" | "diff">("content");

  const hasDiff = Boolean(preview?.diffText);
  const effectiveView = hasDiff && viewMode === "diff" ? "diff" : "content";

  return (
    <section
      className="card preview-pane"
      aria-label={t.previewHeading}
      aria-live="polite"
    >
      {errorMessage ? (
        <div className="banner banner-error" role="alert">
          {errorMessage}
        </div>
      ) : null}

      {statusMessage ? (
        <div className="banner banner-info">{statusMessage}</div>
      ) : null}

      {lastReceipt ? (
        <div className="banner banner-success">
          <div className="receipt-summary">
            <strong>
              {lastReceipt.revisionId.startsWith("restore-")
                ? t.restoredBannerPrefix
                : t.savedBannerPrefix}
            </strong>{" "}
            <span>{lastReceipt.summary}</span>
          </div>
          <div className="receipt-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onOpenPath(lastReceipt.targetPath)}
            >
              {t.openSavedFile}
            </button>
            {lastReceipt.backupPath ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onUndoRevision(lastReceipt.revisionId)}
                disabled={isRestoring}
              >
                {isRestoring ? t.restoringButton : t.undoRestoreButton}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {!preview ? (
        <div className="preview-empty">
          <h3>{t.previewEmptyTitle}</h3>
          <p>{t.previewEmptyBody}</p>
        </div>
      ) : (
        <div className="preview-body">
          <div className="preview-top-bar">
            <div>
              <h2 className="preview-title">{preview.title}</h2>
              <p className="preview-summary">{preview.summary}</p>
            </div>

            {hasDiff ? (
              <div className="segmented-control" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={effectiveView === "content"}
                  className={`seg-btn ${effectiveView === "content" ? "active" : ""}`}
                  onClick={() => setViewMode("content")}
                >
                  {t.previewTabContent}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={effectiveView === "diff"}
                  className={`seg-btn ${effectiveView === "diff" ? "active" : ""}`}
                  onClick={() => setViewMode("diff")}
                >
                  {t.previewTabDiff}
                </button>
              </div>
            ) : null}
          </div>

          {preview.unsupportedWarnings.length > 0 ? (
            <div className="banner banner-warning" role="status">
              <strong>{t.warningsHeading}</strong>
              <ul className="warning-list">
                {preview.unsupportedWarnings.map((warning, idx) => (
                  <li key={idx}>{warning}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {preview.emailDraft ? (
            <div className="email-meta-card">
              <div>
                <span className="meta-label">{t.previewEmailTo}:</span>{" "}
                <span>{preview.emailDraft.to.join(", ") || "—"}</span>
              </div>
              <div>
                <span className="meta-label">{t.previewEmailSubject}:</span>{" "}
                <span>{preview.emailDraft.subject}</span>
              </div>
            </div>
          ) : null}

          <div className="preview-document-box">
            {effectiveView === "diff" && preview.diffText ? (
              <pre className="diff-view">
                {preview.diffText.split("\n").map((line, i) => {
                  const cls = line.startsWith("+")
                    ? "diff-add"
                    : line.startsWith("-")
                      ? "diff-del"
                      : "diff-ctx";
                  return (
                    <div key={i} className={cls}>
                      {line}
                    </div>
                  );
                })}
              </pre>
            ) : (
              <pre className="content-view">{preview.contentText}</pre>
            )}
          </div>

          {preview.citations.length > 0 ? (
            <div className="citations-block">
              <h3 className="subsection-heading">{t.citationsHeading}</h3>
              <ul className="citations-list">
                {preview.citations.map((cit, idx) => (
                  <li key={`${cit.sourcePath}-${idx}`} className="citation-item">
                    <div className="citation-header">
                      <span className="citation-source">
                        {cit.fileName} — {cit.location}
                      </span>
                      <button
                        type="button"
                        className="btn-link"
                        onClick={() => onOpenPath(cit.sourcePath)}
                      >
                        {t.openLocationButton}
                      </button>
                    </div>
                    <p className="citation-excerpt">{cit.excerpt}</p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="preview-footer-actions">
            {preview.proposedOutputPath ? (
              <span
                className="output-path-hint"
                title={preview.proposedOutputPath}
              >
                {t.previewOutputLabel}:{" "}
                <code>{preview.proposedOutputPath}</code>
              </span>
            ) : (
              <span />
            )}

            <div className="action-buttons-group">
              {preview.pendingAction ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={onOpenApproval}
                >
                  {t.reviewSendButton}
                </button>
              ) : null}
              <button
                type="button"
                className="btn btn-primary"
                onClick={onApplyPreview}
                disabled={isApplying}
              >
                {isApplying ? t.savingButton : t.saveApplyButton}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
