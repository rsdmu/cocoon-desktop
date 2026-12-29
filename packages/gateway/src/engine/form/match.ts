import type { Citation } from "@cocoon/shared";
import { fold } from "../language.js";
import { isName, isTheirs, nameOf, personNamed, samePerson, type Person } from "./about.js";
import { dateLike } from "./dates.js";
import type { Fact } from "./facts.js";
import type { Field } from "./fields.js";
import { asked, isAddress, isApplicant, isCopy, isLastName, isOfOneself, isOnlyWhom, isOwn, isSameSelf, isStreet, OF_A_PLACE, sameTitle, takesPart, titledAs, TO_YOU } from "./labels.js";
import { onlyIfDifferent } from "./part.js";
import { fitting } from "./pdf.js";
import { counted, listed, ofPerson, overPreparer, peopleIn, type Wanted } from "./persons.js";
import { isRow, numbered, piecesOf } from "./pieces.js";
import { holdsTown, landAsked, landIn, placeIn, postalIn } from "./places.js";
import { digitsIn, unitIn, type Unit } from "./split.js";
import { evened, isSomeone, namesWhoAsks, roleOf, strangerIn } from "./whom.js";

export interface Found {
  value: string;
  /** What the box asks, when only the one before it says so. */
  label?: string;
  sources: Citation[];
}

export interface Matched {
  found: Map<Field, Found>;
  /** The files say more than one thing. */
  several: Map<Field, string[]>;
  /** The answer is known, and its field does not take it: too long, or not among its choices. */
  unfit: Map<Field, string>;
  missing: Field[];
  /** What was said and read that answers something. */
  used: Set<Fact>;
}

interface Says {
  value: string;
  from: Fact[];
}

/** A mobile is a phone; what is asked as a mobile is not any phone. */
const ALSO: Readonly<Record<string, readonly string[]>> = { phone: ["cell", "home phone"], address: ["mailing address"], "mailing address": ["address"], organization: ["business name"] };
/** « 85, rue des Érables »; not « 12 Elm Street, apt. 4 », of which nobody says where the rest goes. */
const STREET = /^(\d{1,6}[a-z]?(?:-\d{1,6})?),? ((?!.*(?:,|\b(?:apt|app|unit|suite|bureau|no)\b|#|\d))\p{L}.{2,60})$/iu;
const same = (key: string, value: string): string => (/phone|cell/.test(key) ? value.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "") : fold(value).replace(/[^\p{L}\p{N}@]+/gu, " ").trim());

const NUMBER = /^(?:(?:street|civic|house|building) (?:number|no)|(?:numero|no)(?: (?:civique|de (?:porte|rue)))?|number)$/;
const NAME = /^(?:street(?: name)?|(?:nom de (?:la )?)?rue)$/;
const PLACE_OR_PHONE = /^(?:home|work|business|maison|domicile|residence|travail|bureau|bur|affaires)$/;
/** « Secondary household », « Parent's phone (second home) »: where someone else lives. */
const OTHER_HOME = /\b(?:second(?:ary|e|aire)?|2nd|other|deuxieme|autre) (?:home|household|foyer|domicile|menage|maison)\b/;
/** « Number » and « Street », one beside the other, share an address. */
function wantedOf(field: Field, i: number, all: readonly Field[]): Wanted[] {
  // « Name. Row 1 », in a list of nobody knows whom.
  if (OTHER_HOME.test(evened(`${field.part} ${field.label}`)) || (isRow(field.label) && !field.asked?.role)) return [];
  const [before, after] = [all[i - 1], all[i + 1]].map((one) => (one?.part === field.part ? one : undefined));
  const [is, was, next] = [field, before, after].map((one) => (one ? asked(one.label) : ""));
  const street = NUMBER.test(is!) && NAME.test(next!) ? after?.asked : NUMBER.test(was!) && NAME.test(is!) ? field.asked : null;
  if (street) return [{ ...street, key: NUMBER.test(is!) ? "street number" : "street name", field }];
  // « … whom you met at work (owners, managers) »: the end of a sentence.
  if (PLACE_OR_PHONE.test(is!) && /\((?![^)]*\b(?:code|digits|chiffres|ext))[^)]{20,}\)/.test(field.label)) return [];
  // « Home » is a phone beside « Cell », and maybe an address elsewhere.
  if (PLACE_OR_PHONE.test(is!) && !/\b(?:tele)?phones?\b/.test(evened(`${field.part} ${piecesOf(field.label).about}`)) && !all.some((one) => one.part === field.part && /phone|cell/.test(one.asked?.key ?? "") && !PLACE_OR_PHONE.test(asked(one.label)))) return [];
  return field.asked ? [{ ...field.asked, field }] : [];
}

/** « Roy, Marie », « Marie ROY », or the order that the label itself says. Null when nothing says which word is the family name. */
function nameParts({ label, value }: Fact): { first: string; last: string } | null {
  const comma = /^([^,]+), ([^,]+)$/.exec(value);
  if (comma) return { last: comma[1]!, first: comma[2]! };
  const words = value.split(" ");
  if (words.length !== 2) return null;
  const [a, b] = words as [string, string];
  const loud = (word: string): boolean => word.length > 1 && word === word.toUpperCase() && word !== word.toLowerCase();
  if (loud(a) !== loud(b)) return loud(a) ? { last: a, first: b } : { first: a, last: b };
  const said = fold(label);
  if (/^(?:last|family|surname|noms?\b.*prenom)/.test(said)) return { last: a, first: b };
  // « Name: Marie Roy » is written this way in English; « Nom : Roy Marie » is seen in French.
  return /^(?:prenoms?\b.*nom|first|given|(?:\p{L}+'s )?(?:full |legal )?name$|name of)/u.test(said) ? { first: a, last: b } : null;
}

/** « Surname, first name », « Name (Last, First) », « Nom et prénom ». */
const LAST_FIRST = /\b(?:last|family|surname)\b.*\b(?:first|given)\b|\bnom(?:s|\(s\))?(?: de famille)?(?: ?[,/&-] ?| et (?:les? )?| )prenom/;

const AT_WORK = /\b(?:employ|work|job|occupation|travail|emploi|experience)/;
/** What the files say of it, and what follows from that without a guess. */
function saying({ key, role, field, which }: Wanted, facts: readonly Fact[]): Says[] {
  // « Phone 2 » is another phone.
  const about = facts.filter((fact) => fact.role === role && (fact.nth ?? 1) === ((which === undefined ? field.nth : undefined) ?? 1));
  const plain = (keys: readonly string[]): Says[] => about.filter((fact) => keys.includes(fact.key)).map((fact) => ({ value: fact.value, from: [fact] }));
  // « Organization: Lévis Choir » is no employer, and the employer is not the « Company » of « Lending company information ».
  const where = key === "organization" ? evened(`${field.part} ${field.label}`) : "";
  const wanting = AT_WORK.test(where) ? [true] : roleOf(where).split("+").includes("company") ? [false] : [true, false];
  const direct = plain([key]).filter(({ from: [fact] }) => key !== "organization" || wanting.includes(AT_WORK.test(evened(`${fact!.part} ${fact!.label}`))));
  const lastFirst = key === "name" && LAST_FIRST.test(evened(field.label));
  const named = (first: string, last: string): string => (lastFirst ? `${last}${/(?:name|nom|last|family)\w*(?: de famille)?,/i.test(field.label) ? "," : ""} ${first}` : `${first} ${last}`);
  if (direct.length) return !lastFirst ? direct : direct.map((one) => {
    const parts = nameParts(one.from[0]!);
    return parts ? { ...one, value: named(parts.first, parts.last) } : one;
  });
  if (ALSO[key]) return plain(ALSO[key]);
  const names = (): Says[] => about.filter((fact) => fact.key === "name").flatMap((fact) => {
    const parts = nameParts(fact);
    return parts ? [{ value: key === "first name" ? parts.first : parts.last, from: [fact] }] : [];
  });
  if (key === "first name" || key === "last name") return names();
  if (key === "name") {
    const [first, last] = [plain(["first name"]), plain(["last name"])];
    if (!first.length || !last.length) return [];
    return first.flatMap((a) => last.map((z) => ({ value: named(a.value, z.value), from: [...a.from, ...z.from] })));
  }
  if (key === "city" || key === "province" || key === "postal code") return plain(["address", "mailing address"]).flatMap(({ value, from }) => {
    const said = key === "postal code" ? postalIn(value) : placeIn(value)?.[key];
    return said ? [{ value: said, from }] : [];
  });
  if (key === "street number" || key === "street name") return plain(["address", "mailing address"]).flatMap(({ value, from }) => {
    const parts = STREET.exec(placeIn(value)?.address ?? value);
    return parts ? [{ value: parts[key === "street number" ? 1 : 2]!, from }] : [];
  });
  if (key === "business name") return plain(["organization"]).filter(({ from }) => !/employ/i.test(from[0]!.label));
  const unit = /^birth (year|month|day)$/.exec(key)?.[1] as Unit | undefined;
  if (unit) return plain(["birth date"]).flatMap(({ value, from }) => {
    const said = unitIn(value, unit);
    return said ? [{ value: said, from }] : [];
  });
  if (key === "birth city") return plain(["birth place"]).filter(({ value }) => !/[,(]/.test(value));
  if (key === "birth place") return plain(["birth city"]);
  if (key === "town line") {
    const [city, province, code] = ["city", "province", "postal code"].map((one) => {
      // The home and the mailing address may be the same one.
      const all = saying({ key: one, known: true, role, field }, facts);
      return new Set(all.map(({ value }) => same(one, value))).size === 1 ? all[0] : undefined;
    });
    return city && province && code ? [{ value: `${city.value}, ${province.value} ${code.value}`, from: [city, province, code].flatMap(({ from }) => from) }] : [];
  }
  return [];
}

/** « Mailing address » and « Home address »: one person may have both, and often they are one. */
function placeOf({ label, part }: { label: string; part: string }): string {
  const said = evened(`${part} ${piecesOf(label).about} ${label}`);
  return /\b(?:mailing|postal address|(?:adresse )?postale|correspondance)\b/.test(said) ? "mailing" : /\b(?:home|physical|domicile|residen\w+)\b/.test(said) ? "home" : "";
}
/** What the files say of this place: a home and a mailing address that differ are never mixed. */
function ofThePlace({ key, field }: Wanted, facts: readonly Fact[]): readonly Fact[] {
  const place = OF_A_PLACE.test(key) ? placeOf(field) : "";
  const mailing = (fact: Fact): boolean => OF_A_PLACE.test(fact.key) && placeOf(fact) === "mailing";
  const right = !place ? [] : facts.filter((fact) => OF_A_PLACE.test(fact.key) && mailing(fact) === (place === "mailing"));
  return right.length ? right : facts;
}

/** « U.S. mailing address », « Address outside Canada »: is that where the files say that the person lives? */
function isThere({ field, role }: Wanted, files: readonly Fact[]): boolean {
  const asks = landAsked(`${field.part}. ${field.label}`);
  if (!asks) return true;
  const land = landIn(files.filter((fact) => fact.role === role && OF_A_PLACE.test(fact.key)));
  return asks.away ? !!asks.land && !!land && land !== asks.land : !land || land === asks.land;
}

/** « Your mailing address. 8. City », under the title of another column: of that address all the same. */
function titlesOf({ label, part }: Field): string[] {
  const over = piecesOf(label).about.split(". ").at(-1)!;
  return isAddress(over) ? [part, over] : [part];
}
const ofTheSame = (one: Wanted, other: Wanted): boolean => other.role === one.role && other.field.pdf?.page === one.field.pdf?.page && titlesOf(one.field).some((title) => titlesOf(other.field).some((also) => sameTitle(title, also)));
const IN_A_TOWN = /^(?:city|province|postal code|town line)$/;
const A_STREET = /^(?:mailing )?address$/;
/** The street over a town. */
const streetOver = (one: Wanted, all: readonly Wanted[]): Wanted | undefined => all.slice(0, all.indexOf(one)).findLast((other) => A_STREET.test(other.key) && ofTheSame(one, other));

/** « Street address », then « City » on one of the next lines, whatever title stands between them. */
function isOverTown(one: Wanted, all: readonly Wanted[]): boolean {
  const next = all.slice(all.indexOf(one) + 1).slice(0, 4);
  return /\b(?:street|rue)\b/.test(evened(one.field.label)) && next.some((other) => /^(?:city|town line)$/.test(other.key) && other.role === one.role && other.field.pdf?.page === one.field.pdf?.page);
}

/** « Name » and « Address » under « Applicant », then under « Funding »: nobody knows whose name the second one is, nor whose address. */
function isOfNobodyKnown(one: Wanted, all: readonly Wanted[], files: readonly Fact[]): boolean {
  const names = all.filter((other) => isName(other) && other.role === one.role);
  const { part, label } = one.field;
  const here = names.find(({ field }) => field.part === part);
  // « Claimant's mailing address » says whose it is.
  return !!here && names[0]!.field.part !== part && !one.yours && !namesWhoAsks(`${part}. ${label}`) && askedTwice(here, all, files);
}

/** The parts of one address are filled together, or not at all: a town goes with its street, or with the province beside it. */
function isUnsure(one: Wanted, all: readonly Wanted[], files: readonly Fact[]): boolean {
  if (OF_A_PLACE.test(one.key) && isOfNobodyKnown((IN_A_TOWN.test(one.key) && streetOver(one, all)) || one, all, files)) return true;
  if (!IN_A_TOWN.test(one.key)) return askedTwice(one, all, files);
  const street = streetOver(one, all);
  if (street) return askedTwice(street, all, files);
  const here = all.filter((other) => ofTheSame(one, other));
  return askedTwice(one, all, files) || (!here.some(({ key }) => A_STREET.test(key)) && here.some((other) => IN_A_TOWN.test(other.key) && askedTwice(other, all, files)));
}

/** « Street », then « City », « State » and « ZIP Code » beside it or on the next lines, whatever title each was given. */
function piecesOver(all: readonly Wanted[]): Map<Wanted, Wanted[]> {
  const out = new Map<Wanted, Wanted[]>();
  for (const one of all) {
    const [x, y] = one.field.pdf?.box ?? [];
    if (!IN_A_TOWN.test(one.key) || x === undefined || y === undefined) continue;
    const over = all.flatMap((other) => {
      const [left, top, width] = other.field.pdf?.box ?? [];
      if (!A_STREET.test(other.key) || other.field.pdf!.page !== one.field.pdf!.page || left === undefined || top === undefined) return [];
      const down = y - top;
      // On its line, or under it: in the same column, or further along the next line of the same part.
      const along = x < left + width! + 0.05 || (down < 0.06 && other.field.part === one.field.part);
      return (Math.abs(down) < 0.008 && x > left) || (down > 0 && down < 0.12 && x > left - 0.14 && along) ? [{ other, far: Math.max(down, 0) + Math.abs(x - left) / 20 }] : [];
    });
    const street = over.sort((a, b) => a.far - b.far)[0]?.other;
    const about = ({ field }: Wanted): string => piecesOf(field.label).about;
    if (street && (one.role === street.role || (about(one) !== "" && sameTitle(about(one), about(street))))) out.set(street, [...(out.get(street) ?? []), one]);
  }
  return out;
}

function isLineOver(one: Wanted, other: Wanted): boolean {
  const [[left, top] = [], [x, y] = []] = [one.field.pdf?.box, other.field.pdf?.box];
  return A_STREET.test(one.key) && one.role === other.role && one.field.part === other.field.part && one.field.pdf?.page === other.field.pdf?.page
    && left !== undefined && Math.abs(left - x!) < 0.02 && y! > top! && y! - top! < 0.09;
}

/** « VT », « 05401 » */
const abroad = (value: string): boolean => landIn([{ key: "province", value }]) === "us" || /^\d{5}(?:-\d{4})?$/.test(value);
const [OF_THE_US, OF_CANADA] = [/\b(?:state|zip)\b/, /\b(?:province|postal)\b/];
/** What stands beside a street follows it, and each part is written once. */
function inOnePiece(out: Matched, all: readonly Wanted[], files: readonly Fact[], by: ReadonlyMap<Field, readonly Fact[]>, put: (field: Field, key: string, says: Says) => void): void {
  const pieces = piecesOver(all);
  for (const [nearest, others] of pieces) {
    // « Address » on two lines: the first one holds the street. With a town of its own, it is another address.
    const street = out.found.has(nearest.field) ? nearest : all.find((other) => out.found.has(other.field) && !pieces.has(other) && isLineOver(other, nearest));
    if (!street) continue;
    const from = by.get(street.field) ?? [];
    const near = files.filter((fact) => from.some((given) => given === fact || (given.role === fact.role && given.part === fact.part && IN_A_TOWN.test(fact.key))));
    for (const key of new Set(others.map((one) => one.key))) {
      const said = saying({ key, known: true, role: from[0]!.role, field: street.field }, near);
      if (new Set(said.map(({ value }) => same(key, value))).size !== 1) continue;
      // « State » and « ZIP Code », then « Province » and « Postal Code »: one of the two pairs.
      const twins = others.filter((one) => one.key === key);
      const fits = twins.filter(({ field }) => (abroad(said[0]!.value) ? OF_THE_US : OF_CANADA).test(evened(field.label)));
      for (const one of fits.length ? twins : []) if (!fits.includes(one) && out.found.delete(one.field)) out.missing.push(one.field);
      const [right] = [...fits, ...twins];
      if (twins.some(({ field }) => out.found.has(field)) || !out.missing.includes(right!.field)) continue;
      put(right!.field, key, said[0]!);
    }
  }
  // « State » and « ZIP Code », and « Province » and « Postal Code » that were read under another title: of one street, each is written once.
  const parts = all.filter(({ key, field }) => /^(?:postal code|province)$/.test(key) && field.pdf && out.found.has(field));
  const streetOf = (one: Wanted): Wanted | undefined => [...pieces].find(([street, others]) => others.includes(one) && out.found.has(street.field))?.[0];
  for (const one of parts) {
    const { value } = out.found.get(one.field)!;
    const own = abroad(value) ? OF_THE_US : OF_CANADA;
    const isOwn = ({ field }: Wanted): boolean => own.test(evened(field.label));
    const ofOne = (other: Wanted): boolean => {
      const [mine, theirs] = [streetOf(one), streetOf(other)];
      return other.key === one.key && other.role === one.role && other.field.pdf!.page === one.field.pdf!.page && (!mine || !theirs || mine === theirs);
    };
    if (!isOwn(one) && parts.some((other) => isOwn(other) && ofOne(other) && out.found.get(other.field)?.value === value) && out.found.delete(one.field)) out.missing.push(one.field);
  }
}

/** « Address », over a narrow box for the unit and a wide one for the street: the street goes in the wide one. */
function inTheWideBox(out: Matched, fields: readonly Field[], wanted: ReadonlyMap<Field, Wanted>, by: ReadonlyMap<Field, readonly Fact[]>, put: (field: Field, key: string, says: Says) => void): void {
  for (const [field, one] of wanted) {
    const value = out.found.get(field)?.value ?? out.unfit.get(field);
    if (!field.pdf || value === undefined || !A_STREET.test(one.key)) continue;
    const [x, y, width] = field.pdf.box;
    const wide = fields.find(({ pdf, label, asked: asks }) => {
      const apart = pdf?.page === field.pdf!.page && Math.abs(pdf.box[1] - y) < 0.008 ? pdf.box[0] - x - width : -1;
      return apart >= 0 && apart < 0.03 && pdf!.box[2] > 1.6 * width && (!label || (A_STREET.test(asks?.key ?? "") && asks!.role === one.role));
    });
    if (!wide) continue;
    put(wide, one.key, { value, from: [...by.get(field)!] });
    const moved = out.found.get(wide);
    if (!moved) continue;
    if (!wide.label) out.found.set(wide, { ...moved, label: field.label });
    // The narrow one is not « Address », left empty: that was answered.
    out.found.delete(field);
    out.unfit.delete(field);
  }
}

/** « Mother's name », at the head of a form, then « Name » in the row « Mother » of a list: the same one. Not under « Child 2 » nor « Investor », whose mother is another. */
function isTheOnlyOne({ role, field: { part } }: Wanted, first: string): boolean {
  if (!/^(?:mother|father)$/.test(role)) return false;
  if (roleOf(part) === role) return isOnlyWhom(part);
  const other = strangerIn(titledAs(part));
  // « Day camp », over the whole form: whose form it is.
  return /^(?:child|student|patient|daycare|school|event|company)?$/.test(roleOf(part)) && !numbered(part).nth && (!other || (part === first && !isSomeone(other)));
}

/** The same question under two titles is two questions: « Delivery » and « Billing ». */
function askedTwice(one: Wanted, all: readonly Wanted[], files: readonly Fact[]): boolean {
  const again = ({ head, label }: Field): boolean => !!head || isCopy(label);
  if (again(one.field)) return false;
  const place = OF_A_PLACE.test(one.key) ? placeOf(one.field) : "";
  return all.some((other) => {
    if (other.key !== one.key || other.role !== one.role || other.which === null || (other.which ?? 0) !== (one.which ?? 0) || sameTitle(other.field.part, one.field.part) || (place && ofTheSame(one, other)) || again(other.field)) return false;
    // « Your name », whatever else is asked; « Mailing address (if different) », « Phone. Row 1 »: no other question.
    if ((one.yours && (isOfOneself(one.key) || (OF_A_PLACE.test(one.key) && !other.yours))) || (OF_A_PLACE.test(one.key) && (onlyIfDifferent(other.field.part) || !isThere(other, files))) || (!isRow(one.field.label) && isRow(other.field.label))) return false;
    // « Applicant », and further on « Worksheet »
    if (isApplicant(one.field.part) && !isApplicant(other.field.part)) return false;
    // « The child », and further on « Identification of the child ».
    if ((isOnlyWhom(one.field.part) && isOnlyWhom(other.field.part)) || isSameSelf(one.field.part, other.field.part)) return false;
    if (isTheOnlyOne(one, all[0]!.field.part) && isTheOnlyOne(other, all[0]!.field.part)) return false;
    // « About you », and further on « Your identity (continued) »; « Name » under any other title is not theirs.
    if (isOwn(one.field.part) && (isOwn(other.field.part) || TO_YOU.test(evened(one.field.part)))) return false;
    const there = place && placeOf(other.field);
    return !there || there === place;
  });
}

/** Of whom the files may speak when the form says « Allergies » after a part on the child, or « Student ». */
const PERSONS = /parent|mother|father|guardian|child/;
const ONE_CHILD = /^(?:allergies|school|health card|birth (?:date|place|year|month|day))$/;

/** The roles under which an answer may stand, the closest first. */
function rolesFor({ key, known, role, field }: Wanted, all: readonly Wanted[], files: readonly Fact[]): string[] {
  const [ofAdult, ofChild] = ["", "child"].map((who) => files.some((fact) => fact.role === who && isName(fact)));
  const has = (form: RegExp): boolean => all.some((other) => form.test(other.role));
  const youngs = /^(?:school|allergies)$/.test(key) ? [""] : [];
  if (role === "child") return ["child", "student", ...youngs];
  // On a form about a student alone, the student is the one who fills it in.
  if (role === "student") return ["student", "child", ...(has(PERSONS) ? youngs : [""])];
  // The child of a form that asks for a parent; else the one the files are about, when they are about one.
  if (role === "patient") return ["patient", ...(has(PERSONS) || !ofAdult ? ["child"] : []), ...(has(PERSONS) || ofChild ? [] : [""])];
  // « Adult / parent / guardian »: the one who fills it in.
  if (/adult/.test(role) && /^(?:(?:adult|parent|guardian)\+?)+$/.test(role)) return [role, "adult", ""];
  // « Your date of birth » is not the child's, nor the one beside the name of someone else.
  const mine = all.filter((other) => other.role === "" && isName(other));
  const beside = mine.some((other) => other.field.part === field.part);
  if (role === "" && !beside && !TO_YOU.test(evened(`${field.part} ${field.label}`)) && has(/^(?:child|student)$/) && (!known || ONE_CHILD.test(key))) {
    // A form that never asks for the person's own name: when the files are about a child too, nobody knows whose it is.
    return mine.length || !ofAdult || !ofChild ? ["", "child", "student"] : [];
  }
  return [role];
}

const TO_ME = /\b(?:to|with) (?:you|me|(?:the )?applicant)\b|\bavec (?:vous|moi|l[ae] demandeu(?:r|se))\b/;
/** « Name », « Date of birth », « Relationship to you »: of a relative, whom the title may not say. */
function ofRelatives(wanted: Wanted[]): Wanted[] {
  const theirs = new Set<Wanted>();
  wanted.forEach((one, i) => {
    const here = (at: number): Wanted | undefined => (wanted[at]?.field.part === one.field.part && !wanted[at]?.role ? wanted[at] : undefined);
    if (one.key !== "relationship" || !here(i) || !(TO_ME.test(evened(one.field.label)) || /^(?:relationship|lien|lien de parente|parente)$/.test(asked(one.field.label)))) return;
    let from = [i - 1, i - 2, i - 3, i - 4].find((at) => here(at) && isName(here(at)!));
    if (from === undefined || here(from)!.self || here(from)!.yours) return;
    if (/^(?:first|last)/.test(here(from)!.key) && /^(?:first|last)/.test(here(from - 1)?.key ?? "") && here(from)!.key !== here(from - 1)!.key) from--;
    for (let at = from; here(at); at++) theirs.add(here(at)!);
  });
  return wanted.map((one) => (theirs.has(one) ? { ...one, role: "relative" } : one));
}

/** « Participant », on a form that also asks for a parent: the child of the files, unless they are about an adult too. */
function takingPart(wanted: Wanted[], facts: readonly Fact[]): Wanted[] {
  const takes = ({ role, field }: Wanted): boolean => role === "" && takesPart(`${field.part} ${field.label}`);
  const parents = wanted.some(({ role }) => /parent|mother|father|guardian|adult/.test(role));
  const another = wanted.some((one) => one.role === "" && isName(one) && !takes(one));
  if (!(parents || another) || !facts.some(({ role }) => role === "child")) return wanted;
  const adult = facts.some((fact) => !fact.role && isName(fact));
  if (adult && !parents) return wanted;
  return wanted.map((one) => (takes(one) ? { ...one, role: adult ? "participant" : "child" } : one));
}

const once = (sources: readonly Citation[]): Citation[] => sources.filter((one, i) => sources.findIndex((other) => other.sourcePath === one.sourcePath && other.location === one.location && other.excerpt === one.excerpt) === i);

function byNeighbours(wanted: Wanted[]): Wanted[] {
  const near = (one: Wanted, other: Wanted | undefined, key: string): boolean => other?.key === key && other.role === one.role && other.field.part === one.field.part;
  return wanted.map((one, i) => {
    const first = wanted.some((other) => near(one, other, "first name"));
    // « Tenant's name (first, last) » in two boxes, of which only the second says « Last name ».
    if (one.key === "name" && !first && /\bfirst\b.*\blast\b/i.test(one.field.label) && [1, 2].some((after) => near(one, wanted[i + after], "last name"))) return { ...one, key: "first name" };
    // « Name », after « Last name » and « First name », is the whole name once more.
    const last = wanted.some((other) => near(one, other, "last name"));
    return first && !last && !/\b(?:first|pr[ée]nom)/i.test(one.field.label) && isLastName(one.key, one.field.label) ? { ...one, key: "last name" } : one;
  });
}

/**
 * What the files say of one person. When they name several, it is the one that the request names; else nothing but the
 * names is kept, and they are shown as several answers.
 */
function ofOne(facts: readonly Fact[], said: readonly Fact[]): readonly Fact[] {
  const mine = (fact: Fact): boolean => !fact.role && !!fact.who;
  const people = [...new Set(facts.filter(mine).map((fact) => fact.who!))];
  const wanted = said.filter((fact) => !fact.role && isName(fact)).reduce<Person | null>(personNamed, null);
  const fullest = people.reduce<Person>((most, one) => (nameOf(one).length > nameOf(most).length ? one : most), {});
  const right = new Set(people.filter((one) => samePerson(one, wanted ?? fullest)));
  if (right.size === people.length) return facts;
  return facts.filter((fact) => !mine(fact) || (wanted && right.has(fact.who!)) || !isTheirs(fact) || (!wanted && isName(fact)));
}

/**
 * The answers that the files or the request say in so many words. One answer only: when two files disagree, or when it
 * may be about someone else, nothing is written.
 */
export function match(fields: readonly Field[], given: readonly Fact[], said: readonly Fact[]): Matched {
  const files = ofOne(given, said);
  const out: Matched = { found: new Map(), several: new Map(), unfit: new Map(), missing: [], used: new Set() };
  const open = fields.filter((field) => !field.personal);
  const rows = listed(open);
  const wanted = new Map(counted(takingPart(ofRelatives(byNeighbours(overPreparer(open.flatMap((field, i) => (rows.has(field) ? [] : wantedOf(field, i, open))), fields))), files)).map((one) => [one.field, one]));
  const people = peopleIn(files);
  const by = new Map<Field, readonly Fact[]>();
  const put = (field: Field, key: string, { value, from }: Says, street = false): void => {
    const fit = street && holdsTown(value) ? null : field.digits ? digitsIn(value, field.digits) : field.pdf ? fitting(field.pdf, key, value) : value;
    if (fit === null) out.unfit.set(field, value);
    else out.found.set(field, { value: fit, sources: once(from.flatMap(({ source }) => source ?? [])) });
    by.set(field, from);
    for (const fact of from) out.used.add(fact);
  };
  for (const field of open) {
    const asks = field.choice ? undefined : wanted.get(field);
    const one = field.again && asks?.which === undefined ? undefined : asks;
    const theirs = one && ofPerson(one, people, files, [...wanted.values()]);
    const twice = !!one && isUnsure(one, [...wanted.values()], files);
    // Left as the form says, unless the files give another address under this very title, or two of them.
    if (one && OF_A_PLACE.test(one.key) && !isThere(one, files)) continue;
    if (one && !twice && OF_A_PLACE.test(one.key)) {
      if (onlyIfDifferent(field.part) && !files.some((fact) => fact.part && sameTitle(fact.part, field.part))) continue;
      if (onlyIfDifferent(field.label) && new Set(files.filter((fact) => /address$/.test(fact.key) && fact.role === one.role).map(({ value }) => fold(value))).size < 2) continue;
    }
    const about = theirs?.flat() ?? files;
    const here = twice ? about.filter((fact) => sameTitle(fact.part, field.part)) : about;
    const roles = !one ? [] : rolesFor(one, [...wanted.values()], files);
    const found = [twice || one?.which !== undefined ? [] : said, here].flatMap((facts) => roles.map((role) => saying({ ...one!, role }, ofThePlace(one!, facts.filter((fact) => fact.role === role))))).find((some) => some.length) ?? [];
    // « Parent's phone », when the files name two parents and the phone of one: nobody knows whether that one is meant.
    const answers = !theirs || theirs.length < 2 || theirs.every((facts) => found.some(({ from }) => from.some((fact) => facts.includes(fact)))) ? found : [];
    // « Address, City, Postal code »: the town has its own place.
    const beside = (key: string): boolean => [...wanted.values()].some((other) => other.key === key && other.role === one!.role && other.field.part === field.part);
    const street = one && /^(?:mailing )?address$/.test(one.key) && (isStreet(field.label) || beside("city") || beside("town line") || isOverTown(one, [...wanted.values()]));
    const values = new Map<string, Says>();
    for (const answer of answers) {
      const value = one!.key === "birth date" ? dateLike(answer.value, field.label) : (street && placeIn(answer.value)?.address) || answer.value;
      const form = same(one!.key, value);
      const before = values.get(form);
      values.set(form, { value: before?.value ?? value, from: [...(before?.from ?? []), ...answer.from] });
      for (const fact of answer.from) out.used.add(fact);
    }
    if (values.size === 1) {
      put(field, one!.key, [...values.values()][0]!, !!street);
    } else if (values.size > 1) out.several.set(field, [...values.values()].map(({ value }) => value));
    else out.missing.push(field);
  }
  inOnePiece(out, [...wanted.values()], files, by, put);
  inTheWideBox(out, open, wanted, by, put);
  out.missing = out.missing.filter((field) => !out.found.has(field) && !out.unfit.has(field));
  return out;
}
