import type { Bilingual, LocaleCode } from "@cocoon/shared";
import { toast } from "@cocoon/kit";
import { getState } from "./state.js";
import { ClientError } from "./types.js";

/** Words the store and the link say by themselves. No `words()` here: `i18n` reads the store. */
export const clientWords = {
  offline: {
    en: "Cocoon does not answer. Your work is kept here.",
    fr: "Cocoon ne répond pas. Votre travail est gardé ici.",
  },
  internal: { en: "Not done. Try again.", fr: "Échec. Réessayez." },
  signedOut: { en: "Open this page again from Cocoon.", fr: "Rouvrez cette page à partir de Cocoon." },
  tooLarge: { en: "This file is too large.", fr: "Ce fichier est trop volumineux." },
  conflict: { en: "This was changed elsewhere at the same time.", fr: "Ce passage a été modifié ailleurs en même temps." },
  restore: { en: "Restore my text", fr: "Rétablir mon texte" },
} satisfies Record<string, Bilingual>;

export function localeNow(): LocaleCode {
  const settings = getState().app?.settings;
  if (settings) return settings.locale;
  const lang = document.documentElement.lang || navigator.language || "en";
  return lang.toLowerCase().startsWith("fr") ? "fr" : "en";
}

export function asClientError(error: unknown): ClientError {
  if (error instanceof ClientError) return error;
  // The person reads plain words; whoever looks into it still finds what happened.
  return Object.assign(new ClientError("internal", clientWords.internal), { cause: error });
}

export function toastError(error: unknown): void {
  toast({ text: asClientError(error).words[localeNow()], tone: "danger" });
}
