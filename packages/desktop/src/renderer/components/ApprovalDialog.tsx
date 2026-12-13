import React, { useEffect } from "react";
import type { PendingApprovalRequest } from "@cocoon/shared";
import type { TranslationDictionary } from "../i18n";

interface ApprovalDialogProps {
  t: TranslationDictionary;
  request: PendingApprovalRequest;
  isSubmitting: boolean;
  onApprove: () => void;
  onCancel: () => void;
}

function getActionLabel(
  t: TranslationDictionary,
  actionType: PendingApprovalRequest["actionType"],
): string {
  switch (actionType) {
    case "send_email":
      return t.actionSendEmail;
    case "upload_file":
      return t.actionUploadFile;
    case "share_file":
      return t.actionShareFile;
    case "delete_file":
      return t.actionDeleteFile;
    case "browser_submit":
      return t.actionBrowserSubmit;
  }
}

export const ApprovalDialog: React.FC<ApprovalDialogProps> = ({
  t,
  request,
  isSubmitting,
  onApprove,
  onCancel,
}) => {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isSubmitting) {
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isSubmitting, onCancel]);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="approval-dialog-title"
    >
      <div className="modal-card modal-card-md">
        <div className="modal-header">
          <h2 id="approval-dialog-title">{t.approvalTitle}</h2>
          <p className="modal-subtitle">{t.approvalSubtitle}</p>
        </div>

        <dl className="approval-details">
          <div>
            <dt>{t.approvalActionLabel}</dt>
            <dd>{getActionLabel(t, request.actionType)}</dd>
          </div>
          <div>
            <dt>{t.approvalDestinationLabel}</dt>
            <dd>{request.targetDescription}</dd>
          </div>
        </dl>

        <div className="approval-preview-section">
          <div className="meta-label">{t.approvalPreviewLabel}</div>
          <pre className="approval-preview-box">{request.payloadPreview}</pre>
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onCancel}
            disabled={isSubmitting}
          >
            {t.approvalCancelButton}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={onApprove}
            disabled={isSubmitting}
          >
            {t.approvalApproveButton}
          </button>
        </div>
      </div>
    </div>
  );
};
