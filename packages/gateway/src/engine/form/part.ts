import type { FormField } from "@cocoon/shared";
import { askedBy, isForOffice, isOwn, isParticipant, isWhom, ofBirth } from "./labels.js";
import { dayForm } from "./pieces.js";
import { evened, roleOf } from "./whom.js";

const IF_DIFFERENT = /\b(?:if|si)\b.{0,60}\b(different)e?\b/;
/** « Mailing address (if different) »: the form asks for it only when it is another one. */
export const onlyIfDifferent = (part: string): boolean => IF_DIFFERENT.test(evened(part));

const YOU = /\b(?:you|yourself|me|vous|votre|moi)\b/;
/** « About you » ends the part on the mother; « Contact details », under « Mother », is hers. */
const isAboutYou = (line: string): boolean => isOwn(line) && YOU.test(evened(line));

/** « Enter an email address to hear about the program »: says what to write, and not of whom. */
const isOrder = (line: string): boolean => /^(?:please|enter|write|give|indicate|veuillez|inscri\w+|indique[rz]|entrez)\b/.test(evened(line)) && roleOf(line) === "event";

/** Whom a field of a page is about: the closest line over it that says so, else its heading. `near`: the closest first. */
function partOf(near: readonly string[], heading: string): string {
  const whom = near.find((line) => (isWhom(line) && !isOrder(line)) || isAboutYou(line) || isParticipant(line) || isForOffice(line)) ?? heading;
  // « Mother. Place of birth »
  const part = near[0] && ofBirth(near[0]) ? [isWhom(whom) ? whom : "", near[0]].filter(Boolean).join(". ") : whom;
  const said = near.find((line) => IF_DIFFERENT.test(evened(line)));
  return said && part && !onlyIfDifferent(part) ? `${part} (${/\bsi\b/i.test(said) ? "si différente" : "if different"})` : part;
}

/** Of the two names that a field may have, the one that says what it asks; and how it wants a date, when only the other says it. */
function labelOf(label: string, also: string): string {
  const known = (name: string): boolean => askedBy(name)?.known ?? false;
  // « Translator's address » says more than « Address ».
  const more = evened(label).includes(evened(also));
  const [name, other] = !more && !known(label) && known(also) ? [also, label] : [label, also];
  const day = askedBy(name)?.key === "birth date" && !dayForm(name) ? dayForm(other) : "";
  return day ? `${name} (${day})` : name;
}

/** A field as it was read on the page. `also`: its other name. `near`: the lines over it, up to its heading, the closest first. */
export interface ReadField extends Omit<FormField, "part" | "was"> {
  also?: string;
  title?: string;
  near?: string[];
}

export function asField({ also = "", title = "", near = [], ...field }: ReadField): FormField {
  const part = partOf(near, title);
  return { ...field, label: labelOf(field.label, also), ...(part ? { part } : {}) };
}
