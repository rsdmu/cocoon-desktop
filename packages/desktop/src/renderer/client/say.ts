import type { Bilingual, LocaleCode } from "@cocoon/shared";
import { toast } from "@cocoon/kit";
import { getState } from "./state.js";
import { ClientError } from "./types.js";

/** Words the store and the link say by themselves. No `words()` here: `i18n` reads the store. */
export const clientWords = {
  offline: {
    en: "Cocoon does not answer for the moment. Your work is kept here; it will try again by itself.",
    fr: "Cocoon ne répond pas pour le moment. Votre travail est gardé ici; un nouvel essai se fera tout seul.",
  },
  internal: { en: "Something did not work. Please try again.", fr: "Quelque chose n’a pas fonctionné. Veuillez réessayer." },
  signedOut: { en: "This page is no longer linked to Cocoon. Open it again from the app.", fr: "Cette page n’est plus liée à Cocoon. Ouvrez-la de nouveau à partir de l’application." },
  tooLarge: { en: "This file is too large.", fr: "Ce fichier est trop volumineux." },
  conflict: { en: "Someone changed this at the same time.", fr: "Quelqu’un a modifié ce passage en même temps." },
  restore: { en: "Restore my text", fr: "Remettre mon texte" },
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
