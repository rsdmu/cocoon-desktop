import type { FormField } from "@cocoon/shared";
import { fold } from "../language.js";
import { dayIn, MONTHS } from "./dates.js";
import { askedBy } from "./labels.js";
import { piecesOf } from "./pieces.js";
import { evened, withoutRole } from "./whom.js";

/** One answer in several boxes of one line: « Month / Day / Year », « 000 – 00 – 0000 ». */

const UNITS = { year: /^(?:year|annee|yyyy|aaaa|yy|aa)$/, month: /^(?:month|mois|mm)$/, day: /^(?:day|jour|dd|jj)$/ } as const;
export type Unit = keyof typeof UNITS;
const BIRTH = /\bbirth ?(?:date|day)?\b|\bdob\b|\bnaissance\b/;
export const saysBirth = (label: string): boolean => BIRTH.test(evened(label));
const IN_DIGITS = /\benter (?:the )?(?:[^.]{1,20}['’]s )?(?:two|four|[24])[ -]digits? (?:birth )?(month|day|year)\b/gi;
/** « Month », « Enter 2 digit month », « chiffres du mois de naissance »: the one thing that a field takes of a date. */
export function unitOf(label: string): Unit | undefined {
  const words = withoutRole(piecesOf(label.replace(IN_DIGITS, (_all, unit: string) => unit[0]!.toUpperCase() + unit.slice(1))).own.split("; ").at(-1)!).replace(/^(?:the |le |l')?(?:(?:digits?|chiffres?) (?:of the |du |de l'))?|(?: of| de)? (?:birth|naissance)$/g, "");
  return (Object.keys(UNITS) as Unit[]).find((unit) => UNITS[unit].test(words));
}

/** What a field takes of the answer: a part of a date, or some digits of a number. */
export interface Share {
  first: FormField;
  unit?: Unit;
  digits?: readonly [from: number, to: number, of: number];
}
const beside = (one: FormField, next: FormField): boolean => next.part === one.part && next.page === one.page && Math.abs(next.box[1] - one.box[1]) < 0.01;

/** A date of birth, in two or three fields. */
function dateFrom(all: readonly FormField[], i: number): Array<[FormField, Unit]> {
  const run: Array<[FormField, Unit]> = [];
  for (const field of all.slice(i, i + 3)) {
    const unit = field.type === "text" || field.type === "choice" ? unitOf(field.label) : undefined;
    if (!unit || run.some(([, had]) => had === unit) || (run[0] && !beside(run[0][0], field))) break;
    run.push([field, unit]);
  }
  return ["month", "day"].every((unit) => run.some(([, had]) => had === unit)) && run.some(([{ label }]) => saysBirth(label)) ? run : [];
}

/** A phone of ten digits, or a social number of nine, in boxes that hold exactly as many. */
function numberFrom(all: readonly FormField[], i: number): FormField[] {
  const key = askedBy(all[i]!.label)?.key ?? "";
  const of = /phone|cell/.test(key) ? 10 : /^social /.test(key) ? 9 : 0;
  const run: FormField[] = [];
  let held = 0;
  for (const field of all.slice(i, i + 4)) {
    const asked = askedBy(field.label);
    const last = run.at(-1);
    if (field.type !== "text" || !field.most || field.most > 4 || (asked?.known && asked.key !== key) || (last && (!beside(last, field) || field.box[0] - last.box[0] - last.box[2] > 0.06))) break;
    run.push(field);
    held += field.most;
    if (held >= of) break;
  }
  return run.length > 1 ? run : [];
}

/** The fields that share one answer with those beside them. */
export function shares(all: readonly FormField[]): Map<FormField, Share> {
  const out = new Map<FormField, Share>();
  all.forEach((first, i) => {
    if (out.has(first)) return;
    for (const [field, unit] of dateFrom(all, i)) out.set(field, { first, unit });
    const run = out.has(first) ? [] : numberFrom(all, i);
    const of = run.reduce((sum, { most }) => sum + most!, 0);
    run.reduce((from, field) => {
      out.set(field, { first, digits: [from, from + field.most!, of] });
      return from + field.most!;
    }, 0);
  });
  return out;
}

/** « 05 », of « 3 May 2016 ». Nothing when the date can be read in two ways. */
export function unitIn(value: string, unit: Unit): string | null {
  const day = dayIn(value);
  return day && String(day[(Object.keys(UNITS) as Unit[]).indexOf(unit)]).padStart(2, "0");
}
/** « 0142 », of « 819 555-0142 ». Nothing when the number has another length. */
export function digitsIn(value: string, [from, to, of]: NonNullable<Share["digits"]>): string | null {
  const digits = value.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return digits.length === of ? digits.slice(from, to) : null;
}
/** « 5 », « May » or « mai », in a list of months. */
export const isMonth = (option: string, month: string): boolean => Number(option) === Number(month) || !!MONTHS[Number(month) - 1]?.test(fold(option).trim());
