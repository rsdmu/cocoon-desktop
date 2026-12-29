import type { FormField } from "@cocoon/shared";
import { alsoYours, asked, askedBy, isAddress, isCopy, isDate, isElsewhere, isForOffice, isNotTheWriter, isOfAnotherTime, isOtherName, isOwn, isParticipant, isSelf, isWhom, NEVER_ASKS, OF_A_PLACE, ofBirth, ofTheWriter, titledAs, wasAPlace, whoAsks, withoutSelf } from "./labels.js";
import { dayForm, isRow, numbered } from "./pieces.js";
import { landAsked } from "./places.js";
import { saysBirth, unitOf } from "./split.js";
import { evened, ownerIn, roleOf, strangerIn } from "./whom.js";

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

/** « Renseignements sur le représentant de l'organisme »: the one who fills in the form of an organization. */
const SPEAKS_FOR_IT = /\brepresentative of (?:the|your) (?:company|business|organi[sz]ation|association|club|applicant)|\brepresentante? (?:de l'|du |de la |de votre )(?:entreprise|organisme|organisation|association|club|compagnie|demandeur|regroupement)/;
/** « Educational institution information », « Other material advisors »: a heading of a few lines, and not a sentence. */
const namesAStranger = (line: string): boolean => /^(?:information|details|renseignements|informations|coordonnees|identification) (?:about|of|on|sur|de|du|des|concernant)\b|\b(?:information|details|identification)$|^(?:other|additional|autres) /.test(titledAs(line)) && strangerIn(titledAs(line)) !== "" && !SPEAKS_FOR_IT.test(titledAs(line));

/** « Information about you (to be completed by …) »: what stands in brackets is for later. */
const shortened = (piece: string): string => (IF_DIFFERENT.test(evened(piece)) ? piece : piece.replace(/\s*\((?:[^()]|\([^()]*\))*\)?/g, ""));

const shortest = (line: string): string => line.replace(/\s*\([^)]*\)?/g, "");

/** What a street and a town share a heading with: « Email », on the line after them, is under the heading of the part. */
const maybePlace = (label: string): boolean => {
  const asked = askedBy(label);
  return !asked?.known || /address|city|province|postal code|country|town line/.test(asked.key);
};

/** « 8. Residence in the United States »: a heading, and not the end of a sentence. */
const isAbroad = (line: string): boolean => line.length < MAX_TITLE && /^\W?(?:\d|\p{Lu})/u.test(line) && landAsked(line) !== null;

/** `alone`: it is over the next one, for nothing is asked under it. */
interface Heading {
  title: string;
  alone: boolean;
}

/** « Mailing address », « Identification », « Date et lieu de naissance »: what is asked, and of nobody that it names. */
const OF_NOBODY = /^(?:(?:mailing|home|postal|current|contact|residential|street) (?:address|information|details|info)|address|contact|identification|identity|residence|(?:date|place|country)(?: (?:and|et) (?:place|lieu))? (?:of|de) (?:birth|naissance)|adresse|coordonnees|identite|domicile|(?:lieu|pays) de naissance)\b/;
const namesNobody = (line: string): boolean => OF_NOBODY.test(titledAs(line)) && !roleOf(line) && strangerIn(titledAs(line)) === "" && !ofTheWriter(line);

/** « Spouse », « Emergency contact », « Order »: after their name, « Mailing address » in the same letters may be the writer's. After any other, « The builder », it is more likely theirs. */
const MAY_BE_HERE = /^(?:mother|father|guardian|parent|adult|child|student|patient|brother|sibling|sister|grandmother|grandfather|grandparent|spouse|co-applicant|roommate|relative|family|heir|beneficiary|deceased|tenant|listed|pet|emergency|contact|second contact|customer|donor|company|event|place|venue|billing|delivery|before|new|studies|assets)$/;
const livesApart = (line: string): boolean => !roleOf(line).split("+").some((role) => MAY_BE_HERE.test(role));

/** « Applicant's declaration », in « Part 4. Spouse » */
const DECLARES = /\b(?:declaration|signature|certification|statement|attestation|consent(?:ement)?)\b/;
const namesTheWriter = (line: string): boolean => withoutSelf(line) !== evened(line);

/** Whom a field of a page is about: the closest line over it that says so, else its heading. `near`: the closest first. `over`: the heading over that one. `within`: the part they stand in. `follows`: the headings before it. */
function partOf(near: readonly string[], title: string, over: string, within: string, follows: Heading[], label: string): string {
  const says = (line: string): boolean => (isWhom(line) && !isOrder(line)) || namesAStranger(line) || isAboutYou(line) || isSelf(line) || isParticipant(line) || isForOffice(line);
  const isAnother = (line: string): boolean => (says(line) && !isAboutYou(line) && !isSelf(line)) || strangerIn(titledAs(line)) !== "";
  // « Section 2. The club », over « 2.1 Address »; « Part 4. The investor », and farther down « Mailing address »
  // « The investor », with nothing asked under it, then « Mailing address » in the same letters
  const before = (title ? namesNobody(title) : !near.length || near.some(namesNobody)) ? follows.find((one) => !namesNobody(one.title)) : undefined;
  const theirs = before && (before.alone || livesApart(before.title)) ? before.title : "";
  const whose = says(title) || roleOf(title) ? "" : says(over) ? over : [over, theirs, namesTheWriter(title) ? "" : within].find(isAnother);
  const heading = [whose, title].filter(Boolean).join(". ");
  const closest = near.find((line) => says(line) || (line.length < 60 && DECLARES.test(evened(line)) && namesTheWriter(line)) || (isOtherName(line) && /name/.test(askedBy(label)?.key ?? ""))) ?? heading;
  // « Applicant (if different from the owner) »: the owner is somebody else, and « if different » is said below.
  const whom = isSelf(closest) ? shortest(closest) : closest;
  // « Mother. Place of birth », « Mother. Mailing address »
  // The second line over it, when the first says little: « Place of last landing », then « (month and year) ».
  const where = near.find((line, i) => (i < 2 && ofBirth(line)) || ((isAddress(line) || isOfAnotherTime(line) || (i < 2 && (isElsewhere(line) || wasAPlace(line))) || isAbroad(line)) && maybePlace(label)));
  const part = where && whom !== where ? [isWhom(whom) || strangerIn(titledAs(whom)) ? whom : "", where].filter(Boolean).join(". ") : whom;
  const another = near.find((line) => line.length < MAX_TITLE && isNotTheWriter(line));
  if (another && !roleOf(part)) return [part, another].filter(Boolean).join(". ");
  const said = near.find((line) => IF_DIFFERENT.test(evened(line)));
  return said && part && !onlyIfDifferent(part) ? `${part} (${/\bsi\b/i.test(said) ? "si différente" : "if different"})` : part;
}

/** « List each place where you lived in the last three years, excluding your current address »: too long for a title, but for its end. */
const BUT_NOW = /\b(?:excluding|except(?: for)?|other than|sauf|à l['’]exception de) (?:your |the |votre |l['’]|la |le )?(?:current|present|(?:adresse|résidence|domicile) actuel).*$|\b(?:last|previous|prior|former|past|derni[èe]re|ancienne) (?:known |home |mailing )?(?:address|residence|adresse|r[ée]sidence)(?:es|s)?\b.*$/i;

/** « Ex. 01/01/2023 », « Enter the date as 2 digits … »: how to write it, and of nobody. */
const EXAMPLE = /(?:^|(?<=[.:;,] ))(?:ex|e\.g|example|(?:par )?exemple)\b[.:]*(?: ?\d[\d/.-]*)/gi;
/** « Information about family members who live with you »: a heading that is printed over the field, and names others. */
const isAboutOthers = (title: string): boolean => /^\W?(?:\d|\p{Lu})/u.test(title) && /^(?:informations?|info|details|renseignements|coordonnees|identification|identity|identite) (?:about|on|of|for|concerning|regarding|sur|de|du|des|concernant)\b/.test(titledAs(title)) && !isAboutYou(title) && (roleOf(withoutSelf(title)) || strangerIn(titledAs(title))) !== "";

/** Of whom, or of where, the other name of a field says that it is: « Clinic's address. Postal code », « Place of last arrival ». The closest to its end. */
function contextOf(other: string, title: string, key: string): string {
  // « Mother's name. 12. First name »
  const pieces = other.replace(EXAMPLE, "").split(/(?<!\bU(?:\.? ?S)?)[.?] (?=\p{Lu})/u).map((piece) => piece.replace(/\. \(?\d{1,2}\)?$/, "").trim());
  // « Section 2: Claimant (if other than the veteran). 10. Claimant's name »
  const another = pieces.find((piece) => piece.length < MAX_TITLE && isNotTheWriter(piece));
  if (another && !OF_A_PLACE.test(key) && askedBy(other)?.key === key) return another;
  const you = pieces.find(isAboutYou) ?? "";
  // « Information about you (sponsor). Sponsor's address »
  const alsoYou = alsoYours(`${title}. ${other}`);
  // « Your spouse. If you are a child, your stepparent »: the spouse, unless nothing else says whom.
  const sure = pieces.filter((piece) => !/^(?:if|si) /i.test(piece)).reverse();
  for (const piece of [...sure, ...pieces.filter((one) => !sure.includes(one))]) {
    const words = evened(piece.replace(/\([^)]*\)/g, " "));
    const said = withoutSelf(words);
    const role = roleOf(said) || ownerIn(said) || strangerIn(said);
    if (piece === you || (role && role === alsoYou)) return isAboutYou(title) || isAboutOthers(title) ? "" : shortened(you);
    if (!role && said !== words) return whoAsks(words) && askedBy(piece)?.key === key && !isSelf(title) ? whoAsks(words).replace(/^./, (first) => first.toUpperCase()) : "";
    const but = words.length > MAX_TITLE ? BUT_NOW.exec(piece)?.[0] : "";
    if (but) return shortened(but);
    // « Location of the consulate or of the office that you want us to notify »
    if (!role && OF_A_PLACE.test(key) && words.length > MAX_TITLE && isElsewhere(said)) return `${shortened(piece).slice(0, MAX_TITLE)}…`;
    if (words.length > MAX_TITLE || /^(?:do not|ne) |\($/i.test(piece)) continue;
    // « Child 3. Province », under « Mailing address »: copied from another field.
    if (!/^(?:event|billing)?$/.test(role)) return isAddress(title) && !/address|adresse|residen/i.test(other) ? "" : shortened(piece);
    if ((OF_A_PLACE.test(key) && isElsewhere(said)) || (/name$/.test(key) && isOtherName(piece))) return shortened(piece);
  }
  return "";
}

/** « Row: 2. Column: Name. », « Row: Taxpayer. Column: Date of birth »: as a page would write it. */
const inATable = (name: string): string => name.replace(/\bRow: ?([^.:]{1,60})\. Column: ?(.*?)\.?$/i, (_all, row: string, column: string) => (/^\d+$/.test(row) ? `${column}. Row ${row}` : `${row}. ${column}`));
/** « Z I P code »: written letter by letter, for a voice to spell. */
const spoken = (name: string): string => name.replace(/\b(?:[A-Z] ){2,}[A-Z]\b/g, (letters) => letters.replace(/ /g, ""));
const withoutRow = (name: string): string => (isRow(name) ? numbered(name).plain : name);
const RELATION = /^(?:relationship|relation|lien)\b/;
/** What is printed next to a field, unless its maker says more, and what is printed is the end of a line or the label of the field over it. */
function printed(label: string, also: string, near: readonly string[]): string {
  const [own, more, over] = [withoutRow(label), also, near[0] ?? ""].map(asked) as [string, string, string];
  if (!own || !more || own === more) return label;
  // « Parent 1 », the last line of « Relationship to parent 1 ».
  if (RELATION.test(more) && !RELATION.test(own)) return also;
  // « Prénom, nom », for a box over which « Nom » is printed.
  if (/^(?:noms?|(?:last|family) names?)$/.test(more) && /\b(?:prenoms?|first|given)\b/.test(own) && askedBy(label)?.key === "name") return also;
  // « Child », printed beside a box to tick.
  const said = askedBy(label);
  if (said?.role && said.key === "name" && !/\b(?:name|nom)/.test(own) && /[.:] (?:Enter|Select) [^.]+\.?(?: [^.]{1,20}\.)?$/.test(also) && !/name$/.test(askedBy(also)?.key ?? "")) return also;
  return over === more && !own.includes(more) && askedBy(over)?.key !== said?.key ? more[0]!.toUpperCase() + more.slice(1) : label;
}

/** Of the two names that a field may have, the one that says what it asks; and how it wants a date, when only the other says it. */
function labelOf(label: string, also: string, title: string): string {
  const known = (name: string): boolean => askedBy(withoutRow(name))?.known ?? false;
  if (unitOf(label) && saysBirth(label)) return label;
  // « Birth date » is printed before the three fields « Month », « Day » and « Year ».
  if (unitOf(label) && saysBirth(also) && !dayForm(also)) return `${also.replace(/[\s.:]+$/, "")}. ${label}`;
  // « Translator's address » says more than « Address ».
  // « Child Town Text Field » is a name for the maker of the form.
  const made = /\b(?:text )?(?:field|box)$|\bchamp (?:de )?texte\b/i.test(label.trim());
  const more = !made && evened(label).includes(evened(also));
  // « Applicant's email », of another column, beside « I am fluent in English and ____ » in the part of the interpreter.
  const theirs = roleOf(title);
  if (NEVER_ASKS.test(theirs) && askedBy(label)?.self && /[.:] (?:Enter|Select|Provide) /.test(also) && roleOf(also).split("+").includes(theirs) && askedBy(also)?.key !== askedBy(label)?.key) return also;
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

/** A field as it was read on the page. `also`: its other name. `over`: the heading over its title. `within`: the part that the two stand in, when it starts farther up. `follows`: the headings before its title that look like it, the closest first, then the part that was open at the end of the page before. `near`: the lines over it, up to its heading, the closest first. */
export interface ReadField extends Omit<FormField, "part" | "was"> {
  also?: string;
  title?: string;
  over?: string;
  within?: string;
  follows?: Heading[];
  near?: string[];
}

export function asField({ also = "", title = "", over = "", within = "", follows = [], near = [], ...read }: ReadField): FormField {
  // « Brother 1_First name »
  const field = { ...read, label: spoken(inATable(read.label).replace(/(?<=[\p{L}\d])_+(?=[\p{L}\d])/gu, " ")) };
  const part = partOf(near, title, over, within, follows, field.label);
  return { ...field, label: labelOf(printed(field.label, spoken(also), near), spoken(inATable(also)), part), ...(part ? { part } : {}) };
}
