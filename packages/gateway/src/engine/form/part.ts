import type { FormField } from "@cocoon/shared";
import { alsoYours, askedBy, isAddress, isCopy, isDate, isElsewhere, isForOffice, isOtherName, isOwn, isParticipant, isWhom, OF_A_PLACE, ofBirth, withoutSelf } from "./labels.js";
import { dayForm } from "./pieces.js";
import { saysBirth, unitOf } from "./split.js";
import { evened, ownerIn, roleOf } from "./whom.js";

const IF_DIFFERENT = /\b(?:if|si)\b.{0,60}\b(?:differente?|other than|autre que)\b/;
/** « Mailing address (if different) »: the form asks for it only when it is another one. */
export const onlyIfDifferent = (part: string): boolean => IF_DIFFERENT.test(evened(part));

/** A piece of a name that is longer explains, and names nobody. */
const MAX_TITLE = 90;
const YOU = /\b(?:you|yourself|me|vous|votre|moi)\b/;
/** « About you » ends the part on the mother; « Contact details », under « Mother », is hers. */
const isAboutYou = (line: string): boolean => isOwn(line) && YOU.test(evened(line));

/** « Enter an email address to hear about the program »: says what to write, and not of whom. */
const isOrder = (line: string): boolean => /^(?:please|enter|write|give|indicate|veuillez|inscri\w+|indique[rz]|entrez)\b/.test(evened(line)) && roleOf(line) === "event";

/** « Information about you (to be completed by …) »: what stands in brackets is for later. */
const shortened = (piece: string): string => (IF_DIFFERENT.test(evened(piece)) ? piece : piece.replace(/\s*\((?:[^()]|\([^()]*\))*\)?/g, ""));

/** What a street and a town share a heading with: « Email », on the line after them, is under the heading of the part. */
const maybePlace = (label: string): boolean => {
  const asked = askedBy(label);
  return !asked?.known || /address|city|province|postal code|country|town line/.test(asked.key);
};

/** Whom a field of a page is about: the closest line over it that says so, else its heading. `near`: the closest first. `over`: the heading over that one. */
function partOf(near: readonly string[], title: string, over: string, label: string): string {
  const says = (line: string): boolean => (isWhom(line) && !isOrder(line)) || isAboutYou(line) || isParticipant(line) || isForOffice(line);
  // « Section 2. The club », over « 2.1 Address »
  const heading = over && !says(title) && !roleOf(title) && says(over) ? `${over}. ${title}` : title;
  const whom = near.find((line) => says(line) || (isOtherName(line) && /name/.test(askedBy(label)?.key ?? ""))) ?? heading;
  // « Mother. Place of birth », « Mother. Mailing address »
  // The second line over it, when the first says little: « Place of last landing », then « (month and year) ».
  const where = near.slice(0, 2).find((line) => ofBirth(line) || ((isAddress(line) || isElsewhere(line)) && maybePlace(label)));
  const part = where && whom !== where ? [isWhom(whom) ? whom : "", where].filter(Boolean).join(". ") : whom;
  const said = near.find((line) => IF_DIFFERENT.test(evened(line)));
  return said && part && !onlyIfDifferent(part) ? `${part} (${/\bsi\b/i.test(said) ? "si différente" : "if different"})` : part;
}

/** « List each place where you lived in the last three years, excluding your current address »: too long for a title, but for its end. */
const BUT_NOW = /\b(?:excluding|except(?: for)?|other than|sauf|à l['’]exception de) (?:your |the |votre |l['’]|la |le )?(?:current|present|(?:adresse|résidence|domicile) actuel).*$/i;

/** Of whom, or of where, the other name of a field says that it is: « Clinic's address. Postal code », « Place of last arrival ». The closest to its end. */
function contextOf(other: string, title: string, key: string): string {
  // « Mother's name. 12. First name »
  const pieces = other.split(/[.?] (?=\p{Lu})/u).map((piece) => piece.replace(/\. \(?\d{1,2}\)?$/, "").trim());
  const you = pieces.find(isAboutYou) ?? "";
  // « Information about you (sponsor). Sponsor's address »
  const alsoYou = alsoYours(`${title}. ${other}`);
  // « Your spouse. If you are a child, your stepparent »: the spouse, unless nothing else says whom.
  const sure = pieces.filter((piece) => !/^(?:if|si) /i.test(piece)).reverse();
  for (const piece of [...sure, ...pieces.filter((one) => !sure.includes(one))]) {
    const words = evened(piece.replace(/\([^)]*\)/g, " "));
    const said = withoutSelf(words);
    const role = roleOf(said) || ownerIn(said);
    if (piece === you || (role && role === alsoYou)) return isAboutYou(title) ? "" : shortened(you);
    if (!role && said !== words) return "";
    const but = words.length > MAX_TITLE ? BUT_NOW.exec(piece)?.[0] : "";
    if (but) return shortened(but);
    if (words.length > MAX_TITLE || /^(?:do not|ne) |\($/i.test(piece)) continue;
    // « Child 3. Province », under « Mailing address »: copied from another field.
    if (!/^(?:event|billing)?$/.test(role)) return isAddress(title) && !/address|adresse|residen/i.test(other) ? "" : shortened(piece);
    if ((OF_A_PLACE.test(key) && isElsewhere(said)) || (/name$/.test(key) && isOtherName(piece))) return shortened(piece);
  }
  return "";
}

/** Of the two names that a field may have, the one that says what it asks; and how it wants a date, when only the other says it. */
function labelOf(label: string, also: string, title: string): string {
  const known = (name: string): boolean => askedBy(name)?.known ?? false;
  // « Birth date » is printed before the three fields « Month », « Day » and « Year ».
  if (unitOf(label) && saysBirth(also) && !dayForm(also)) return `${also.replace(/[\s.:]+$/, "")}. ${label}`;
  // « Translator's address » says more than « Address ».
  // « Child Town Text Field » is a name for the maker of the form.
  const made = /\b(?:text )?(?:field|box)$|\bchamp (?:de )?texte\b/i.test(label.trim());
  const more = !made && evened(label).includes(evened(also));
  const [short, other] = !more && !known(label) && !isDate(label) && known(also) ? [also, label] : [label, also];
  const said = askedBy(short);
  // « Clinic's address. Postal code, first three signs », printed « Postal code »: of the clinic all the same.
  const whose = said?.role || said?.yours || said?.self || made || isCopy(short) ? "" : contextOf(other, title, said?.key ?? "");
  const same = askedBy(whose);
  // « Employer name », printed « Name of employer »
  const name = whose && !(same && same.key === said?.key && same.role === said.role) ? `${whose}. ${short}` : short;
  // « Owner's name (first, last) », of which the other name says « Enter the first name »
  const half = askedBy(name)?.key === "name" ? other.split(/(?<=[.:;]) /).slice(-2).find((piece) => /^(?:first|last) name$/.test(askedBy(piece)?.key ?? "")) : "";
  if (half) return `${name.replace(/[.:;\s]+$/, "")}. ${half}`;
  // « Employee name », in three boxes, of which the maker says « Employee name first »
  const side = askedBy(name)?.key === "name" ? /\bname (first|middle|last)$/.exec(evened(other))?.[1] : "";
  if (side) return `${name.replace(/[.:;\s]+$/, "")}. ${side[0]!.toUpperCase()}${side.slice(1)} name`;
  const day = askedBy(name)?.key === "birth date" && !dayForm(name) ? dayForm(other) : "";
  return day ? `${name} (${day})` : name;
}

/** A field as it was read on the page. `also`: its other name. `over`: the heading over its title. `near`: the lines over it, up to its heading, the closest first. */
export interface ReadField extends Omit<FormField, "part" | "was"> {
  also?: string;
  title?: string;
  over?: string;
  near?: string[];
}

export function asField({ also = "", title = "", over = "", near = [], ...read }: ReadField): FormField {
  // « Brother 1_First name »
  const field = { ...read, label: read.label.replace(/(?<=[\p{L}\d])_+(?=[\p{L}\d])/gu, " ") };
  const part = partOf(near, title, over, field.label);
  return { ...field, label: labelOf(field.label, also, part), ...(part ? { part } : {}) };
}
