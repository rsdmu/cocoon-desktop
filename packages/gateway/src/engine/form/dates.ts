import { fold } from "../language.js";
import { dayForm } from "./pieces.js";

export const MONTHS: ReadonlyArray<RegExp> = [/^jan/, /^fe[bv]/, /^mar/, /^a[pv]r/, /^ma[iy]/, /^ju(?:ne?|in)$/, /^juil|^jul/, /^a(?:ug|out)/, /^sep/, /^oct/, /^nov/, /^dec/];

/** The day a text says, when it can be read in one way only: « 3 May 2012 », « le 3 mai 2012 », « 2012-05-03 », « 05/31/2012 ». Never « 03/05/2012 ». */
export function dayIn(text: string): [year: number, month: number, day: number] | null {
  const words = fold(text).trim();
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(words);
  const day = /^(?:le )?(\d{1,2})(?:st|nd|rd|th|er)? ([a-z]{3,9})\.?,? (\d{4})$/.exec(words);
  const month = /^([a-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})$/.exec(words);
  const [, a, b, year] = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(words) ?? [];
  const digits = !year ? null : Number(a) > 12 || a === b ? [year, b, a] : Number(b) > 12 ? [year, a, b] : null;
  const found = digits ?? (iso ? [iso[1], iso[2], iso[3]] : day ? [day[3], day[2], day[1]] : month ? [month[3], month[1], month[2]] : null);
  if (!found) return null;
  const at = /^\d/.test(found[1]!) ? Number(found[1]) : MONTHS.findIndex((form) => form.test(found[1]!)) + 1;
  const date = new Date(Date.UTC(Number(found[0]), at - 1, Number(found[2])));
  return at >= 1 && at <= 12 && date.getUTCDate() === Number(found[2]) ? [Number(found[0]), at, Number(found[2])] : null;
}

/** « 1988-03-14 » for « March 14, 1988 », where a field has no room for it. Empty when the day is not sure. */
export function shortDate(value: string): string {
  const day = dayIn(value);
  return day ? day.map((part) => String(part).padStart(2, "0")).join("-") : "";
}

/** The form says how it wants its dates: « (YYYY-MM-DD) », « (jj/mm/aaaa) ». Else the date stays as it was written. */
export function dateLike(value: string, label: string): string {
  const wanted = /^(yyyy|aaaa|yy|aa|dd|jj|mm)([ ./-]?)(yyyy|aaaa|dd|jj|mm)\2(yyyy|aaaa|yy|aa|dd|jj|mm)$/i.exec(dayForm(label));
  const day = wanted && dayIn(value);
  if (!wanted || !day) return value;
  const said = [wanted[1]!, wanted[3]!, wanted[4]!].map((part) => {
    const which = part[0]!.toLowerCase();
    const number = which === "y" || which === "a" ? day[0] : which === "m" ? day[1] : day[2];
    return String(number).padStart(4, "0").slice(-part.length);
  });
  return said.join(wanted[2]);
}
