import React from "react";
import type { FileGrant, InitialAppState, LocaleCode } from "@cocoon/shared";
import type { TranslationDictionary } from "../i18n";

interface FileStripProps {
  t: TranslationDictionary;
  locale: LocaleCode;
  selectedFiles: string[];
  grants: FileGrant[];
  examples: InitialAppState["examples"];
  disabled: boolean;
  onPickFiles: () => void;
  onRemoveFile: (filePath: string) => void;
  onGrantFolder: () => void;
  onRevokeGrant: (grantId: string) => void;
  onSelectExample: (exampleId: string) => void;
}

function getBaseName(filePath: string): string {
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1] || filePath;
}

export const FileStrip: React.FC<FileStripProps> = ({
  t,
  locale,
  selectedFiles,
  grants,
  examples,
  disabled,
  onPickFiles,
  onRemoveFile,
  onGrantFolder,
  onRevokeGrant,
  onSelectExample,
}) => {
  const folderGrants = grants.filter((g) => g.kind === "directory");

  return (
    <section className="card file-strip" aria-label={t.filesSectionTitle}>
      <div className="file-strip-header">
        <div className="file-strip-buttons">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onPickFiles}
            disabled={disabled}
          >
            {t.chooseFilesButton}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onGrantFolder}
            disabled={disabled}
          >
            {t.allowFolderButton}
          </button>
        </div>

        <div className="example-picker">
          <label htmlFor="cocoon-example-select" className="sr-only">
            {t.tryExampleLabel}
          </label>
          <select
            id="cocoon-example-select"
            className="select-input"
            value=""
            disabled={disabled}
            onChange={(e) => {
              if (e.target.value) {
                onSelectExample(e.target.value);
              }
            }}
          >
            <option value="">{t.tryExamplePlaceholder}</option>
            {examples.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {locale === "fr" ? ex.titleFr : ex.titleEn}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="selected-files-list">
        {selectedFiles.length === 0 ? (
          <p className="muted-inline">{t.noFilesSelected}</p>
        ) : (
          selectedFiles.map((filePath) => (
            <span key={filePath} className="file-chip" title={filePath}>
              <span className="file-chip-name">{getBaseName(filePath)}</span>
              <button
                type="button"
                className="file-chip-remove"
                onClick={() => onRemoveFile(filePath)}
                disabled={disabled}
                aria-label={`${t.removeFileLabel} ${getBaseName(filePath)}`}
              >
                ×
              </button>
            </span>
          ))
        )}
      </div>

      <div className="approved-folders-row">
        <span className="approved-folders-label">{t.approvedFoldersTitle}:</span>
        {folderGrants.length === 0 ? (
          <span className="muted-inline">{t.noApprovedFolders}</span>
        ) : (
          <div className="folder-grant-list">
            {folderGrants.map((grant) => (
              <span key={grant.id} className="grant-pill" title={grant.path}>
                <span className="grant-path">{getBaseName(grant.path)}</span>
                {grant.readOnly ? (
                  <span className="grant-tag">{t.readOnlyTag}</span>
                ) : null}
                <button
                  type="button"
                  className="grant-revoke"
                  onClick={() => onRevokeGrant(grant.id)}
                  disabled={disabled}
                >
                  {t.revokeButton}
                </button>
              </span>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
