import type { LocaleCode } from "@cocoon/shared";
import { en, type TranslationDictionary } from "./en";
import { fr } from "./fr";

export type { TranslationDictionary };

const DICTIONARIES: Record<LocaleCode, TranslationDictionary> = {
  en,
  fr,
};

export function getTranslations(locale: LocaleCode): TranslationDictionary {
  return DICTIONARIES[locale] ?? en;
}
