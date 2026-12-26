import type { FormField } from "@cocoon/shared";
import { fold } from "../language.js";
import { follow } from "./about.js";
import { settled, type Field } from "./fields.js";
import { isPersonal } from "./labels.js";

/** The fields of a PDF that are still to be filled, in the order one fills them. A box to tick and a signature are the person's. */
export function fieldsOfPdf(all: readonly FormField[]): Field[] {
  const { meet, start } = follow();
  let title = "";
  return settled(all.flatMap((one): Field[] => {
    const { id, label, part = "", type, boxes, locked } = one;
    if (part !== title) {
      title = part;
      start();
    }
    const value = one.value.trim();
    const base = { blockId: id, from: 0, to: 0, label, part, pdf: one };
    if (type === "check" || type === "signature" || boxes) return locked || value ? [] : [{ ...base, asked: null, about: "", again: false, personal: true }];
    const met = meet(label, part, part, value || undefined);
    return locked || value ? [] : [{ ...base, ...met, ...(isPersonal(label) ? { personal: true } : {}) }];
  }));
}

const PROVINCES = [
  ["qc", "quebec"], ["on", "ontario"], ["bc", "british columbia", "colombie-britannique"], ["ab", "alberta"], ["mb", "manitoba"], ["sk", "saskatchewan"],
  ["nb", "new brunswick", "nouveau-brunswick"], ["ns", "nova scotia", "nouvelle-ecosse"], ["pe", "prince edward island", "ile-du-prince-edouard"],
  ["nl", "newfoundland and labrador", "terre-neuve-et-labrador"], ["yt", "yukon"], ["nt", "northwest territories", "territoires du nord-ouest"], ["nu", "nunavut"],
];
const evened = (text: string): string => fold(text).replace(/\s+/g, " ").trim();
/** « QC », « Québec », « QC - Québec »: one place. */
const provinceOf = (text: string): string[] | undefined => {
  const said = evened(text).split(/ [-–] | ?[()] ?/).filter(Boolean);
  return PROVINCES.find((names) => said.length > 0 && said.every((one) => names.includes(one)));
};
/** What is written with or without its spaces and its dashes. */
const NUMBERS = /phone|cell|postal code|health card|social insurance/;

/** The answer as this field takes it: one of its options, or no more letters than it holds. Null when it does not fit. */
export function fitting({ type, options = [], most }: FormField, key: string, value: string): string | null {
  const province = key === "province" ? provinceOf(value) : undefined;
  if (type === "choice") return options.find((one) => evened(one) === evened(value)) ?? options.find((one) => province && provinceOf(one) === province) ?? null;
  if (!most || value.length <= most) return value;
  const shorter = province ? province[0]!.toUpperCase() : NUMBERS.test(key) ? value.replace(/[\s().-]/g, "") : value;
  return shorter.length <= most ? shorter : null;
}
