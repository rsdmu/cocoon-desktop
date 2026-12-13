import React from "react";
import type { LocaleCode } from "@cocoon/shared";
import type { TranslationDictionary } from "../i18n";

interface OnboardingBannerProps {
  t: TranslationDictionary;
  locale: LocaleCode;
  onChangeLocale: (locale: LocaleCode) => void;
  onPickFiles: () => void;
  onTryFirstExample: () => void;
  onDismiss: () => void;
}

export const OnboardingBanner: React.FC<OnboardingBannerProps> = ({
  t,
  locale,
  onChangeLocale,
  onPickFiles,
  onTryFirstExample,
  onDismiss,
}) => {
  return (
    <section
      className="onboarding-banner"
      aria-label={t.onboardingTitle}
    >
      <div className="onboarding-copy">
        <h2 className="onboarding-title">{t.onboardingTitle}</h2>
        <p className="onboarding-subtitle">{t.onboardingSubtitle}</p>
      </div>
      <div className="onboarding-actions">
        <div
          className="segmented-control"
          role="group"
          aria-label={t.languageLabel}
        >
          <button
            type="button"
            className={`seg-btn ${locale === "en" ? "active" : ""}`}
            onClick={() => onChangeLocale("en")}
            aria-pressed={locale === "en"}
          >
            English
          </button>
          <button
            type="button"
            className={`seg-btn ${locale === "fr" ? "active" : ""}`}
            onClick={() => onChangeLocale("fr")}
            aria-pressed={locale === "fr"}
          >
            Français
          </button>
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={onPickFiles}
        >
          {t.onboardingPickFile}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={onTryFirstExample}
        >
          {t.onboardingTryExample}
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={onDismiss}
          aria-label={t.onboardingDismiss}
        >
          {t.onboardingDismiss}
        </button>
      </div>
    </section>
  );
};
