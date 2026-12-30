import type { FormField } from "@cocoon/shared";
import { fold } from "../language.js";
import { follow, isName, type Met } from "./about.js";
import { shortDate } from "./dates.js";
import { settled, type Field } from "./fields.js";
import { askedBy, isCopy, isOfASigner, isOwn, isPersonal, ofBirth, TO_YOU } from "./labels.js";
import { provinceOf } from "./places.js";
import { dayForm, numbered, piecesOf } from "./pieces.js";
import { isMonth, shares } from "./split.js";
import { roleOf } from "./whom.js";

/** « Spouse's birth date. Month »: what the three fields ask together. */
const wholeDate = (label: string): string => {
  const { about } = piecesOf(label);
  return askedBy(about)?.key === "birth date" ? about : "Date of birth";
};

/** « Name », on each of four lines or more, one under the other, and nobody named over them: others, or things. An address may take three lines. */
const LINES_OF_A_LIST = 4;
function listsOf(all: readonly FormField[]): (one: FormField) => boolean {
  const columnOf = ({ page, part, label, box }: FormField): string => `${page} ${Math.round(box[0] * 200)} ${part} ${numbered(label).plain}`;
  const lines = new Map<string, number>();
  for (const one of all) lines.set(columnOf(one), (lines.get(columnOf(one)) ?? 0) + 1);
  return (one) => lines.get(columnOf(one))! >= LINES_OF_A_LIST && !roleOf(`${one.part ?? ""}. ${one.label}`) && !isOwn(one.part ?? "") && !TO_YOU.test(fold(one.part ?? ""));
}

/** « Name », at the head of the next pages, over any title: the same as on the first one, of a company maybe. */
const HEAD = 0.1;

/** The fields of a PDF that are still to be filled, in the order one fills them. A box to tick and a signature are the person's. */
export function fieldsOfPdf(all: readonly FormField[]): Field[] {
  const { meet, start } = follow();
  let title = "";
  let before = "";
  let birth = false;
  const shared = shares(all);
  const isListed = listsOf(all);
  let whole: Met | undefined;
  let named: Met["asked"] = null;
  return settled(all.flatMap((one): Field[] => {
    const { id, label, part = "", type, boxes, locked } = one;
    if (part !== title) {
      title = part;
      start();
    }
    const value = one.value.trim();
    const base = { blockId: id, from: 0, to: 0, label, part, pdf: one };
    if (type === "check" || type === "signature" || boxes) return locked || value ? [] : [{ ...base, asked: null, about: "", again: false, personal: true }];
    // « Place of birth » stands over a town, a province and a country, and over nothing after them.
    birth = ofBirth(part) && (part !== before || birth) && /^(?:city|province|country)$/.test(askedBy(label)?.key ?? "");
    before = part;
    const here = isCopy(label) ? "" : ofBirth(part) && !birth ? part.split(". ").slice(0, -1).join(". ") : part;
    const { first, unit, digits } = shared.get(one) ?? {};
    // « Month », « Day » and « Year » are one question, and so are the three boxes of a number.
    if (!first || first === one) whole = meet(unit ? wholeDate(label) : label, here, isCopy(label) ? part : here, value || undefined);
    const met = unit && whole!.asked ? { ...whole!, asked: { ...whole!.asked, key: `birth ${unit}`, role: roleOf(first!.label) || whole!.asked.role } } : whole!;
    const head = !!met.asked && !!named && isName(met.asked) && one.page > 1 && !part && one.box[1] < HEAD && !met.asked.role;
    if (met.asked && isName(met.asked)) named ??= met.asked;
    if (head && !met.asked!.self && !met.asked!.yours) met.asked = { ...met.asked!, role: named!.role };
    return locked || value ? [] : [{ ...base, ...met, ...(isListed(one) ? { again: true } : {}), ...(digits ? { digits } : {}), ...(head ? { head } : {}), ...(isPersonal(label) || isOfASigner(part) ? { personal: true } : {}) }];
  }));
}

const evened = (text: string): string => fold(text).replace(/\s+/g, " ").trim();
/** What is written with or without its spaces and its dashes. */
const NUMBERS = /phone|cell|postal code|health card|social (?:insurance|security)/;

/** Letters across a whole page, at six points: smaller, nobody reads them. */
const ACROSS = 204;
/** « N° », the first of four boxes after « Adresse »: a whole address would be cut at its edge. */
const shows = ({ type, lines, box }: FormField, answer: string): boolean => type !== "text" || !!lines || answer.length <= Math.max(1, box[2] * ACROSS);

/** The answer as this field takes it: one of its options, or no more letters than it holds and shows. Null when it does not fit. */
export function fitting(field: FormField, key: string, value: string): string | null {
  const answer = taken(field, key, value);
  return answer !== null && shows(field, answer) ? answer : null;
}
function taken({ type, label, options = [], most }: FormField, key: string, value: string): string | null {
  const province = key === "province" ? provinceOf(value) : undefined;
  if (type === "choice" && /^birth (?:day|month)$/.test(key)) return options.find((one) => (key === "birth month" ? isMonth(one, value) : Number(one) === Number(value))) ?? null;
  if (type === "choice") return options.find((one) => evened(one) === evened(value)) ?? options.find((one) => province && provinceOf(one) === province) ?? null;
  if (!most || value.length <= most) return value;
  if (key === "birth year" && most === 2) return value.slice(-2);
  const [day] = key === "birth date" ? /^(?:\d{4}([-/. ])\d\d\1\d\d|\d\d([-/. ])\d\d\2\d{4})$/.exec(value) ?? [] : [];
  // « 03/04/1990 », where the year comes first: which one is the month is not known.
  if (day && dayForm(label) && /^[ya]/i.test(dayForm(label)) !== /^\d{4}/.test(day)) return null;
  const iso = shortDate(value);
  if (iso && iso.length <= most) return iso;
  const shorter = day ? day.replace(/\D/g, "") : province ? province[0]!.toUpperCase() : NUMBERS.test(key) ? value.replace(/[\s().-]/g, "") : value;
  return shorter.length <= most ? shorter : null;
}
