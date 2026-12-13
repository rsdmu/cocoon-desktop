import React, { useEffect } from "react";
import type { ConnectorStatus, LocaleCode } from "@cocoon/shared";
import type { TranslationDictionary } from "../i18n";

interface ConnectionsModalProps {
  t: TranslationDictionary;
  locale: LocaleCode;
  connectors: ConnectorStatus[];
  onToggle: (connectorId: ConnectorStatus["id"], enabled: boolean) => void;
  onClose: () => void;
}

export const ConnectionsModal: React.FC<ConnectionsModalProps> = ({
  t,
  locale,
  connectors,
  onToggle,
  onClose,
}) => {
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
      aria-labelledby="connections-modal-title"
    >
      <div className="modal-card modal-card-md">
        <div className="modal-header">
          <h2 id="connections-modal-title">{t.connectionsTitle}</h2>
          <p className="offline-callout">{t.connectionsOfflineBanner}</p>
          <p className="modal-subtitle">{t.connectionsReadOnlyNote}</p>
        </div>

        <ul className="connector-list">
          {connectors.map((connector) => {
            const name = locale === "fr" ? connector.nameFr : connector.nameEn;
            const desc =
              locale === "fr"
                ? connector.descriptionFr
                : connector.descriptionEn;
            return (
              <li key={connector.id} className="connector-item">
                <div className="connector-info">
                  <div className="connector-title-row">
                    <strong>{name}</strong>
                    <span
                      className={`status-pill ${connector.connected ? "pill-active" : "pill-neutral"}`}
                    >
                      {connector.connected
                        ? t.connectionsStatusConnected
                        : t.connectionsStatusDisconnected}
                    </span>
                  </div>
                  <p className="connector-desc">{desc}</p>
                </div>
                <button
                  type="button"
                  className={
                    connector.connected
                      ? "btn btn-secondary btn-sm"
                      : "btn btn-primary btn-sm"
                  }
                  onClick={() => onToggle(connector.id, !connector.connected)}
                >
                  {connector.connected
                    ? t.connectionsDisconnect
                    : t.connectionsConnect}
                </button>
              </li>
            );
          })}
        </ul>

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
