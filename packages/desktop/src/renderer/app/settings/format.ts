import type { LocaleCode } from "@cocoon/shared";

const tag = (locale: LocaleCode) => (locale === "fr" ? "fr-CA" : "en-CA");
const unit = (locale: LocaleCode, value: number, name: string, digits: number) =>
  new Intl.NumberFormat(tag(locale), { style: "unit", unit: name, maximumFractionDigits: digits }).format(value);

/** « 2.8 GB », « 2,8 Go ». */
export function size(locale: LocaleCode, bytes: number): string {
  if (bytes >= 1e9) return unit(locale, bytes / 1e9, "gigabyte", 1);
  if (bytes >= 1e6) return unit(locale, bytes / 1e6, "megabyte", 0);
  return unit(locale, bytes / 1e3, "kilobyte", 0);
}

export const gigabytes = (locale: LocaleCode, value: number): string => unit(locale, value, "gigabyte", value < 10 ? 1 : 0);
export const count = (locale: LocaleCode, value: number): string => new Intl.NumberFormat(tag(locale)).format(value);
