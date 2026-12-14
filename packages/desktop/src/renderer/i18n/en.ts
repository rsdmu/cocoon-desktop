export interface TranslationDictionary {
  appName: string;
  offlineBadge: string;
  connectedBadge: string;
  connectionsButton: string;
  aboutButton: string;
  languageLabel: string;

  onboardingTitle: string;
  onboardingSubtitle: string;
  onboardingPickFile: string;
  onboardingTryExample: string;
  onboardingDismiss: string;

  promptLabel: string;
  promptPlaceholder: string;
  runButton: string;
  runningButton: string;
  cancelButton: string;
  shortcutsLabel: string;
  shortcutEmail: string;
  shortcutWord: string;
  shortcutExcel: string;
  shortcutPowerPoint: string;
  shortcutDocuments: string;

  filesSectionTitle: string;
  chooseFilesButton: string;
  allowFolderButton: string;
  tryExampleLabel: string;
  tryExamplePlaceholder: string;
  noFilesSelected: string;
  removeFileLabel: string;
  approvedFoldersTitle: string;
  noApprovedFolders: string;
  revokeButton: string;
  readOnlyTag: string;

  previewEmptyTitle: string;
  previewEmptyBody: string;
  previewHeading: string;
  previewTabContent: string;
  previewTabDiff: string;
  previewEmailTo: string;
  previewEmailSubject: string;
  previewOutputLabel: string;
  citationsHeading: string;
  openLocationButton: string;
  warningsHeading: string;
  saveApplyButton: string;
  savingButton: string;
  reviewSendButton: string;
  undoRestoreButton: string;
  restoringButton: string;
  savedBannerPrefix: string;
  restoredBannerPrefix: string;
  openSavedFile: string;
  taskCancelledNotice: string;

  streamingStarting: string;
  streamingThinking: string;
  streamingWriting: string;
  streamingToolPrefix: string;
  streamingFinalizing: string;
  streamingLiveBadge: string;

  modelSetupTitle: string;
  modelSetupBody: string;
  modelSetupButton: string;
  modelSetupCancel: string;
  modelNoticeDismiss: string;
  modelProgressDownloading: string;
  modelProgressVerifying: string;
  modelProgressDone: string;

  approvalTitle: string;
  approvalSubtitle: string;
  approvalActionLabel: string;
  approvalDestinationLabel: string;
  approvalPreviewLabel: string;
  approvalApproveButton: string;
  approvalCancelButton: string;
  actionSendEmail: string;
  actionUploadFile: string;
  actionShareFile: string;
  actionDeleteFile: string;
  actionBrowserSubmit: string;

  connectionsTitle: string;
  connectionsOfflineBanner: string;
  connectionsReadOnlyNote: string;
  connectionsStatusConnected: string;
  connectionsStatusDisconnected: string;
  connectionsConnect: string;
  connectionsDisconnect: string;
  closeButton: string;

  aboutTitle: string;
  aboutSubtitle: string;
  aboutVersion: string;
  aboutTier: string;
  aboutHardware: string;
  aboutRuntime: string;
  aboutModelFile: string;
  aboutModelStatusLoaded: string;
  aboutModelStatusMissing: string;
  aboutExecutionMode: string;
  aboutOfflineStatus: string;
  aboutOfflineYes: string;
  aboutOfflineOptionalActive: string;
  aboutTelemetry: string;
  aboutTelemetryDisabled: string;
  aboutApprovedFolders: string;
  aboutLicensesHeading: string;
  aboutModelMaintenanceHeading: string;
  aboutActivePrecision: string;
  aboutStorageType: string;
  aboutUpgradePrecisionButton: string;
  aboutRollbackButton: string;
  aboutRollbackCount: string;
  aboutStorageSsdYes: string;
  aboutStorageSsdNo: string;
}

export const en: TranslationDictionary = {
  appName: "Cocoon",
  offlineBadge: "Private & Offline",
  connectedBadge: "Optional Connection On",
  connectionsButton: "Connections",
  aboutButton: "About",
  languageLabel: "Language",

  onboardingTitle: "Welcome to Cocoon — private help for everyday documents.",
  onboardingSubtitle:
    "Everything runs on your computer with no account needed. Choose your language, pick a file, or try a ready-made example.",
  onboardingPickFile: "Choose a file",
  onboardingTryExample: "Try an example",
  onboardingDismiss: "Dismiss",

  promptLabel: "What would you like done?",
  promptPlaceholder: "Describe what you need done...",
  runButton: "Create preview",
  runningButton: "Working locally...",
  cancelButton: "Cancel",
  shortcutsLabel: "Task type (optional)",
  shortcutEmail: "Email",
  shortcutWord: "Word",
  shortcutExcel: "Excel",
  shortcutPowerPoint: "PowerPoint",
  shortcutDocuments: "Documents",

  filesSectionTitle: "Files & permissions",
  chooseFilesButton: "Choose files",
  allowFolderButton: "Allow folder",
  tryExampleLabel: "Try an example",
  tryExamplePlaceholder: "Try an example...",
  noFilesSelected: "No files selected yet — type a request directly or attach files.",
  removeFileLabel: "Remove file",
  approvedFoldersTitle: "Approved folders",
  noApprovedFolders: "No folders shared yet. Cocoon only reads files you pick or allow.",
  revokeButton: "Revoke",
  readOnlyTag: "Read-only",

  previewEmptyTitle: "Your preview will appear here",
  previewEmptyBody:
    "Cocoon always shows a preview before changing any file or taking an external step. Every saved change keeps a recoverable backup.",
  previewHeading: "Preview",
  previewTabContent: "Result",
  previewTabDiff: "Proposed changes",
  previewEmailTo: "To",
  previewEmailSubject: "Subject",
  previewOutputLabel: "Save location",
  citationsHeading: "Sources & citations",
  openLocationButton: "Show in folder",
  warningsHeading: "Notes & unsupported features",
  saveApplyButton: "Save / Apply",
  savingButton: "Saving...",
  reviewSendButton: "Review & Send",
  undoRestoreButton: "Undo (Restore previous version)",
  restoringButton: "Restoring...",
  savedBannerPrefix: "Saved safely:",
  restoredBannerPrefix: "Restored previous version:",
  openSavedFile: "Reveal file",
  taskCancelledNotice: "Task cancelled. No files were changed.",

  streamingStarting: "Preparing local response...",
  streamingThinking: "Thinking locally...",
  streamingWriting: "Writing preview...",
  streamingToolPrefix: "Working with your files:",
  streamingFinalizing: "Finalizing preview...",
  streamingLiveBadge: "Live",

  modelSetupTitle: "Local assistant setup",
  modelSetupBody:
    "Download the offline assistant files once so Cocoon can work privately on this computer without an internet connection.",
  modelSetupButton: "Set up local assistant",
  modelSetupCancel: "Cancel setup",
  modelNoticeDismiss: "Dismiss",
  modelProgressDownloading: "Downloading local assistant files...",
  modelProgressVerifying: "Verifying downloaded files...",
  modelProgressDone: "Local assistant is ready.",

  approvalTitle: "Confirm external action",
  approvalSubtitle:
    "Nothing is sent, uploaded, shared, or deleted until you explicitly approve it below.",
  approvalActionLabel: "Action",
  approvalDestinationLabel: "Destination",
  approvalPreviewLabel: "Exact content preview",
  approvalApproveButton: "Approve and proceed",
  approvalCancelButton: "Cancel",
  actionSendEmail: "Send email",
  actionUploadFile: "Upload file",
  actionShareFile: "Share file",
  actionDeleteFile: "Delete file",
  actionBrowserSubmit: "Submit web form",

  connectionsTitle: "Optional connections",
  connectionsOfflineBanner:
    "Optional — Cocoon works completely offline without accounts.",
  connectionsReadOnlyNote:
    "Connections start disconnected and read-only. Sending emails, uploading, sharing, or submitting forms always requires your confirmation.",
  connectionsStatusConnected: "Connected (read-only default)",
  connectionsStatusDisconnected: "Disconnected",
  connectionsConnect: "Connect",
  connectionsDisconnect: "Disconnect",
  closeButton: "Close",

  aboutTitle: "About Cocoon",
  aboutSubtitle:
    "Free, open-source local assistant for Mac and Windows. Technical details and third-party licences are shown here for transparency.",
  aboutVersion: "Version",
  aboutTier: "Package size",
  aboutHardware: "This computer",
  aboutRuntime: "Local engine",
  aboutModelFile: "Bundled package asset",
  aboutModelStatusLoaded: "Installed locally",
  aboutModelStatusMissing: "Not staged in this dev workspace",
  aboutExecutionMode: "Acceleration",
  aboutOfflineStatus: "Network privacy",
  aboutOfflineYes: "Strictly offline (all optional connections off)",
  aboutOfflineOptionalActive: "Optional connection enabled by user",
  aboutTelemetry: "Telemetry & analytics",
  aboutTelemetryDisabled: "Disabled (zero tracking)",
  aboutApprovedFolders: "Approved folders",
  aboutLicensesHeading: "Licences & third-party notices",
  aboutModelMaintenanceHeading: "Local Assistant Maintenance",
  aboutActivePrecision: "Active precision",
  aboutStorageType: "Storage",
  aboutUpgradePrecisionButton: "Upgrade precision",
  aboutRollbackButton: "Roll back to previous version",
  aboutRollbackCount: "Saved rollback versions",
  aboutStorageSsdYes: "SSD detected",
  aboutStorageSsdNo: "Standard hard drive (non-SSD)",
};
