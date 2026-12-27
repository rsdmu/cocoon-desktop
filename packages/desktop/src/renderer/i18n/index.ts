import type { Bilingual, LocaleCode } from "@cocoon/shared";
import { tagOf, translate, type T, type Words } from "@cocoon/kit";
import { useLocale } from "../client/store.js";

export { translate, words } from "@cocoon/kit";
export type { T } from "@cocoon/kit";

/** The language of the computer: before the settings are there, and on the first run. */
export const ownLocale = (): LocaleCode => (navigator.language.toLowerCase().startsWith("fr") ? "fr" : "en");

/** One dictionary a file: `i18n/<area>.ts`. */
export function useT<K extends string>(area: Words<K>): T<K> {
  return translate(area, useLocale());
}

/** Words that come from the gateway already carry both languages. */
export function useSay(): (both: Bilingual) => string {
  const locale = useLocale();
  return (both) => both[locale];
}

export const number = (locale: LocaleCode, n: number): string => new Intl.NumberFormat(tagOf(locale)).format(n);

/** « 3 changes », « 1 change », « 0 modification » : French counts zero as one. */
export function plural(locale: LocaleCode, n: number, one: string, many: string): string {
  const single = locale === "fr" ? n < 2 : n === 1;
  return (single ? one : many).replace("{n}", number(locale, n));
}

/** Nights between two moments, where the person is: « yesterday » is a day of the calendar, not 24 hours. */
export function nights(from: number, to: number): number {
  const day = (at: number) => new Date(at).setHours(12, 0, 0, 0);
  return Math.round((day(to) - day(from)) / 86_400_000);
}

/** « December 27 », with its year when it is another one. */
export function dayOf(locale: LocaleCode, iso: string, now = Date.now()): string {
  const then = new Date(iso);
  const other = then.getFullYear() !== new Date(now).getFullYear();
  return new Intl.DateTimeFormat(tagOf(locale), { day: "numeric", month: "long", ...(other ? { year: "numeric" } : {}) }).format(then);
}

export function when(locale: LocaleCode, iso: string, now = Date.now()): string {
  const tag = tagOf(locale);
  const then = new Date(iso);
  const minutes = Math.round((now - then.getTime()) / 60000);
  if (minutes < 1) return locale === "fr" ? "à l’instant" : "just now";
  const relative = new Intl.RelativeTimeFormat(tag, { numeric: "auto" });
  if (minutes < 60) return relative.format(-minutes, "minute");
  if (minutes < 60 * 24) return relative.format(-Math.round(minutes / 60), "hour");
  if (minutes < 60 * 24 * 7) return relative.format(-nights(then.getTime(), now), "day");
  return new Intl.DateTimeFormat(tag, { dateStyle: "medium" }).format(then);
}
