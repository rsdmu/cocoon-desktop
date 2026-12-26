import type { Citation } from "@cocoon/shared";
import { fold } from "../language.js";
import { isName, isTheirs, nameOf, personNamed, samePerson, type Person } from "./about.js";
import { dateLike } from "./dates.js";
import type { Fact } from "./facts.js";
import type { Field } from "./fields.js";
import { isLastName, POSTAL, sameTitle, type Asked } from "./labels.js";
import { fitting } from "./pdf.js";

export interface Found {
  value: string;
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
const ALSO: Readonly<Record<string, readonly string[]>> = { phone: ["cell", "home phone"], address: ["mailing address"], "mailing address": ["address"] };
/** « 12 Elm Street, Gatineau, QC J8X 1A1 », « …, Gatineau (Québec) J8X 1A1 ». */
const PLACE = /^(\S.{2,80}?), ([\p{L}][\p{L} .'’-]{1,40}?),? \(?(QC|ON|NB|NS|PE|NL|MB|SK|AB|BC|YT|NT|NU|Qu[ée]bec|Ontario|Manitoba|Alberta|Saskatchewan|Nouveau-Brunswick|New Brunswick|Nova Scotia|British Columbia)\)?,? ([a-z]\d[a-z][ -]?\d[a-z]\d)$/iu;
const PLACES = ["address", "city", "province", "postal code"];
const same = (key: string, value: string): string => (/phone|cell/.test(key) ? value.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "") : fold(value).replace(/[^\p{L}\p{N}@]+/gu, " ").trim());

interface Wanted extends Asked {
  field: Field;
}

const wantedOf = (field: Field): Wanted | null => field.asked && { ...field.asked, field };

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

/** What the files say of it, and what follows from that without a guess. */
function saying({ key, role, field }: Wanted, facts: readonly Fact[]): Says[] {
  const about = facts.filter((fact) => fact.role === role);
  const plain = (keys: readonly string[]): Says[] => about.filter((fact) => keys.includes(fact.key)).map((fact) => ({ value: fact.value, from: [fact] }));
  const direct = plain([key]);
  if (direct.length) return direct;
  if (ALSO[key]) return plain(ALSO[key]);
  const names = (): Says[] => about.filter((fact) => fact.key === "name").flatMap((fact) => {
    const parts = nameParts(fact);
    return parts ? [{ value: key === "first name" ? parts.first : parts.last, from: [fact] }] : [];
  });
  if (key === "first name" || key === "last name") return names();
  if (key === "name") {
    const [first, last] = [plain(["first name"]), plain(["last name"])];
    if (!first.length || !last.length) return [];
    const turned = /^(?:last|family|surname|noms?\b.*prenom)/.test(fold(field.label));
    return first.flatMap((a) => last.map((z) => ({ value: turned ? `${z.value}${/,/.test(field.label) ? "," : ""} ${a.value}` : `${a.value} ${z.value}`, from: [...a.from, ...z.from] })));
  }
  if (key === "city" || key === "province") return plain(["address", "mailing address"]).flatMap(({ value, from }) => {
    const parts = PLACE.exec(value);
    return parts ? [{ value: parts[PLACES.indexOf(key) + 1]!, from }] : [];
  });
  if (key === "postal code") return plain(["address", "mailing address"]).flatMap(({ value, from }) => {
    const code = POSTAL.exec(value)?.[0];
    return code ? [{ value: code, from }] : [];
  });
  return [];
}

/** Of whom the files may speak when the form says « Allergies » after a part on the child, or « Student ». */
const PERSONS = /parent|mother|father|guardian|child/;
const ONE_CHILD = /^(?:allergies|school|health card|birth date|birth place)$/;

/** The roles under which an answer may stand, the closest first. */
function rolesFor({ key, known, role }: Wanted, all: readonly Wanted[]): string[] {
  const has = (form: RegExp): boolean => all.some((other) => form.test(other.role));
  const youngs = /^(?:school|allergies)$/.test(key) ? [""] : [];
  if (role === "child") return ["child", "student", ...youngs];
  // On a form about a student alone, the student is the one who fills it in.
  if (role === "student") return ["student", "child", ...(has(PERSONS) ? youngs : [""])];
  if (role === "" && has(/^(?:child|student)$/) && (!known || ONE_CHILD.test(key))) return ["", "child", "student"];
  return [role];
}

const once = (sources: readonly Citation[]): Citation[] => sources.filter((one, i) => sources.findIndex((other) => other.sourcePath === one.sourcePath && other.location === one.location && other.excerpt === one.excerpt) === i);

function byNeighbours(wanted: Wanted[]): Wanted[] {
  return wanted.map((one) => {
    const beside = isLastName(one.key, one.field.label) && wanted.some((other) => other.key === "first name" && other.role === one.role && other.field.part === one.field.part);
    return beside ? { ...one, key: "last name" } : one;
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
  const wanted = new Map(byNeighbours(open.flatMap((field) => wantedOf(field) ?? [])).map((one) => [one.field, one]));
  for (const field of open) {
    const one = field.choice || field.again ? undefined : wanted.get(field);
    // The same question under two titles is two questions: « Delivery » and « Billing ».
    const twice = !!one && [...wanted.values()].some((other) => other.key === one.key && other.role === one.role && !sameTitle(other.field.part, field.part));
    const here = twice ? files.filter((fact) => sameTitle(fact.part, field.part)) : files;
    const roles = one ? rolesFor(one, [...wanted.values()]) : [];
    const answers = [twice ? [] : said, here].flatMap((facts) => roles.map((role) => saying({ ...one!, role }, facts))).find((some) => some.length) ?? [];
    // « Address, City, Postal code »: the town has its own place.
    const street = one?.key === "address" && ["city", "postal code"].every((key) => [...wanted.values()].some((other) => other.key === key && other.role === one.role && other.field.part === field.part));
    const values = new Map<string, Says>();
    for (const answer of answers) {
      const value = one!.key === "birth date" ? dateLike(answer.value, field.label) : (street && PLACE.exec(answer.value)?.[1]) || answer.value;
      const form = same(one!.key, value);
      const before = values.get(form);
      values.set(form, { value: before?.value ?? value, from: [...(before?.from ?? []), ...answer.from] });
      for (const fact of answer.from) out.used.add(fact);
    }
    if (values.size === 1) {
      const [{ value, from }] = [...values.values()] as [Says];
      const fit = field.pdf ? fitting(field.pdf, one!.key, value) : value;
      if (fit === null) out.unfit.set(field, value);
      else out.found.set(field, { value: fit, sources: once(from.flatMap(({ source }) => source ?? [])) });
    } else if (values.size > 1) out.several.set(field, [...values.values()].map(({ value }) => value));
    else out.missing.push(field);
  }
  return out;
}
