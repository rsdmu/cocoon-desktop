import type { FormField } from "@cocoon/shared";
import { askedBy, isAddress, isForOffice, isOtherName, isOwn, isParticipant, isPlaceOf, isWhom, ofBirth } from "./labels.js";
import { dayForm } from "./pieces.js";
import { evened, roleOf } from "./whom.js";

const IF_DIFFERENT = /\b(?:if|si)\b.{0,60}\b(?:differente?|other than|autre que)\b/;
/** « Mailing address (if different) »: the form asks for it only when it is another one. */
export const onlyIfDifferent = (part: string): boolean => IF_DIFFERENT.test(evened(part));

const YOU = /\b(?:you|yourself|me|vous|votre|moi)\b/;
/** « About you » ends the part on the mother; « Contact details », under « Mother », is hers. */
const isAboutYou = (line: string): boolean => isOwn(line) && YOU.test(evened(line));

/** « Enter an email address to hear about the program »: says what to write, and not of whom. */
const isOrder = (line: string): boolean => /^(?:please|enter|write|give|indicate|veuillez|inscri\w+|indique[rz]|entrez)\b/.test(evened(line)) && roleOf(line) === "event";

/** What a street and a town share a heading with: « Email », on the line after them, is under the heading of the part. */
const maybePlace = (label: string): boolean => {
  const asked = askedBy(label);
  return !asked?.known || /address|city|province|postal code|country|town line/.test(asked.key);
};

/** Whom a field of a page is about: the closest line over it that says so, else its heading. `near`: the closest first. */
function partOf(near: readonly string[], heading: string, label: string): string {
  const whom = near.find((line) => (isWhom(line) && !isOrder(line)) || isAboutYou(line) || isParticipant(line) || isForOffice(line) || (isOtherName(line) && /name/.test(askedBy(label)?.key ?? ""))) ?? heading;
  // « Mother. Place of birth », « Mother. Mailing address »
  const part = near[0] && whom !== near[0] && (ofBirth(near[0]) || ((isAddress(near[0]) || isPlaceOf(near[0])) && maybePlace(label))) ? [isWhom(whom) ? whom : "", near[0]].filter(Boolean).join(". ") : whom;
  const said = near.find((line) => IF_DIFFERENT.test(evened(line)));
  return said && part && !onlyIfDifferent(part) ? `${part} (${/\bsi\b/i.test(said) ? "si différente" : "if different"})` : part;
}

/** Of the two names that a field may have, the one that says what it asks; and how it wants a date, when only the other says it. */
function labelOf(label: string, also: string): string {
  const known = (name: string): boolean => askedBy(name)?.known ?? false;
  // « Translator's address » says more than « Address ».
  // « Child Town Text Field » is a name for the maker of the form.
  const made = /\b(?:text )?(?:field|box)$|\bchamp (?:de )?texte\b/i.test(label.trim());
  const more = !made && evened(label).includes(evened(also));
  const [name, other] = !more && !known(label) && known(also) ? [also, label] : [label, also];
  // « Clinic's address. Postal code, first three signs », printed « Postal code »: of the clinic all the same.
  const whose = name === also && !roleOf(also) && !made ? label.split(/\. (?=\p{Lu})/u).find((piece) => !/^(?:event|billing)?$/.test(roleOf(piece))) : "";
  if (whose) return `${whose}. ${also}`;
  // « Owner's name (first, last) », of which the other name says « Enter the first name »
  const half = askedBy(name)?.key === "name" ? other.split(/(?<=[.:;]) /).slice(-2).find((piece) => /^(?:first|last) name$/.test(askedBy(piece)?.key ?? "")) : "";
  if (half) return `${name.replace(/[.:;\s]+$/, "")}. ${half}`;
  const day = askedBy(name)?.key === "birth date" && !dayForm(name) ? dayForm(other) : "";
  return day ? `${name} (${day})` : name;
}

/** A field as it was read on the page. `also`: its other name. `near`: the lines over it, up to its heading, the closest first. */
export interface ReadField extends Omit<FormField, "part" | "was"> {
  also?: string;
  title?: string;
  near?: string[];
}

export function asField({ also = "", title = "", near = [], ...read }: ReadField): FormField {
  // « Brother 1_First name »
  const field = { ...read, label: read.label.replace(/(?<=[\p{L}\d])_+(?=[\p{L}\d])/gu, " ") };
  const part = partOf(near, title, field.label);
  return { ...field, label: labelOf(field.label, also), ...(part ? { part } : {}) };
}
