import { fold } from "../language.js";
import { asked as whatIsAsked, askedBy, isOnlyThere, isOwn, ofTheWriter, under, type Asked } from "./labels.js";
import { numbered } from "./pieces.js";
import { CARE_OF, mayName, maySayWho, ofTheSame, roleOf } from "./whom.js";

/** Whom a line is about is often said by the one before it: « Emergency contact: ____ », then « Phone: ____ ». */

const NAMES = /^(?:first |last )?name$/;
const PLACES = /^(?:address|mailing address|city|province|postal code|country|website)$/;
/** « Mother's maiden name », asked to know who someone is: the next lines are still theirs. */
const MAIDEN = /\bmaiden\b|\bbirth name\b|\bjeune fille\b|\b(?:at|a la) (?:birth|naissance)\b/;
/** « Mother's last name », then « First name ». */
const PAIR = /^(?:first name last name|last name first name)$/;
/** « Address used on your last return », « Adresse où les travaux auront lieu »: the town after it goes with it. */
const AT_ANOTHER = /^(?:the |l')?(?:address|adresse) (?:used|at|on|during|where|when|before|after|shown|as shown|utilisee|ou|lors|au moment|pendant|avant|apres|indiquee)\b/;
/** « Investor address », « Cottage address »: of a kind that nobody knows, and so is its town. Not « Present physical address ». */
const OF_SOMETHING = /^(?!(?:(?:the|your|my|full|complete|current|present|actual|physical|legal|permanent|primary|main|civic|home|house|residential|residence|street|mailing|postal|same|new) )+address$)(?:[a-z'’-]+ ){1,3}address$/;
/** « Previous address »: still the same person, at another place. */
const ELSEWHERE = /^(?:before|billing|delivery|studies)$/;

/** Never of a school nor of a shop: « School: ____ », then « Allergies: ____ »; « Employer: ____ », then « Position: ____ ». */
const OF_ONE = /^(?:birth date|birth place|allergies|health card|social insurance number|job)$/;
const A_PERSON = /^(?:names? of (?:the |an? )?(?:person|individual)|noms? de (?:la |une )?personne)\b/;
const A_THING = /(?:^|\+)(?:employer|company|school|event|place|venue|studies|alias)$/;
const PRIVATE = /^(?:social |birth date$)/;
const PLACE_OF = /(?:^|\+)(?:employer|company|school)$/;

interface About {
  role: string;
  /** The words that named it. */
  label: string;
  /** Its address and its town are its own; a phone is still the person's. */
  places?: boolean;
}

const NOBODY: About = { role: "", label: "" };

/** « Luc Tremblay »: a name, whatever its label says. */
const A_NAME = /^\p{Lu}[\p{L}'’.-]{0,30}(?: (?:de |du |des |la |le |van |von )?\p{Lu}[\p{L}'’.-]{0,30}){1,3}$/u;
/** « Newsletter: yes », « Badge: 4412 »: this names nobody. */
const NOBODYS = /^(?:yes|no|oui|non|none|aucune?|n\/a|(?=(?:\D*\d){1,6}\D*$)[\d\s.,$%/-]{1,14})$/i;

/**
 * Whom the lines after this one are about; null when it does not say. A label of no known kind may name another:
 * « Dog walker: ____ », then « Phone: ____ ». On a form, only when it can name someone; in a file, when in doubt.
 */
function namedBy({ key, known, role, yours }: Asked, label: string, value: string | undefined, now: About): About | null {
  const words = label.replace(/\s+/g, " ").trim();
  if (MAIDEN.test(fold(words)) || isOnlyThere(label)) return null;
  if (!known || /^event(?:\+studies)?$/.test(role)) {
    if (AT_ANOTHER.test(fold(words))) return { role: "another place", label: words, places: true };
    // « Part 2. Permission given to a neighbour of your choice. Name of the neighbour »
    const said = words.length > 70 ? whatIsAsked(label) : words;
    if (!role && OF_SOMETHING.test(fold(said).trim()) && !mayName(said)) return { role: "another place", label: words, places: true };
    if (said.length > 70 || CARE_OF.test(fold(words)) || (value === undefined ? !role && !mayName(said) : NOBODYS.test(value.trim()))) return null;
    if (ofTheSame(whatIsAsked(label), words) && !(value !== undefined && A_NAME.test(value.trim()) && !/\b(?:name|nick|alias|nom|prenom|surnom)/.test(fold(words)))) return null;
    return { role: role || key, label: words };
  }
  if (role) return { role, label: words, ...(ELSEWHERE.test(role) && !NAMES.test(key) ? { places: true } : {}) };
  if (NAMES.test(key) || (yours && key !== "relationship")) return NOBODY;
  if (key === "organization") return /employ/i.test(label) ? { role: "employer", label: words } : { role: "company", label: words, places: true };
  if (key === "school") return { role: "school", label: words };
  return /address/.test(key) && ELSEWHERE.test(now.role) ? NOBODY : null;
}

export interface Met {
  /** What it asks, or says, and of whom. Null when it says too little. */
  asked: Asked | null;
  /** The line before it that said whom it is about. */
  about: string;
  /** The same was asked before, under the same title: nobody knows whose it is. */
  again: boolean;
  /** « Phone 2 »; `ofPerson`: « Parent 2 – Phone ». */
  nth?: number;
  ofPerson?: true;
}

/** « Name_2 » asks for a name, and the second one. */
function whichOne(label: string): { asked: Asked | null; nth?: number; ofPerson?: true } {
  const { plain, ...which } = numbered(label);
  const asked = plain === label ? null : askedBy(plain);
  return asked?.known ? { asked, ...which } : { asked: askedBy(label) };
}

const KIN = /mother|father|parent|guardian|spouse|co-|brother|sister/;

/** Follows the lines of a form or of a file, one after the other. */
export function follow(): { start(): void; meet(label: string, title: string, part?: string, value?: string): Met } {
  let now = NOBODY;
  /** The last one who is a person. */
  let person = NOBODY;
  /** « Your name » was asked: the form speaks to one person, and names the others. */
  let toYou = false;
  let last: Asked | null = null;
  /** Whose name was asked last under this title, and before it. */
  let named: string | undefined;
  let over = "";
  /** « Builder ____ » came just before: the « Last name » and the « First name » after it are the builder's. */
  let naming = false;
  const met = new Set<string>();
  /** « Current employment » is the person's; after « Mother », it may be hers. */
  let before = "";
  const after = (title: string): string => {
    if (roleOf(title) === "employer" && KIN.test(roleOf(before))) return `${before}: ${title}`;
    // « Address » or « Education », between the two, names nobody.
    if (isOwn(title) || (roleOf(title) && !ELSEWHERE.test(roleOf(title)))) before = title;
    return title;
  };
  return {
    start: () => {
      over = named ?? over;
      named = undefined;
      now = person = NOBODY;
      toYou = false;
      last = null;
      naming = false;
    },
    meet: (label, heading, part = heading, value) => {
      const title = after(heading);
      const { asked, ...which } = whichOne(label);
      if (!asked) {
        if (maySayWho(label) || (value !== undefined && A_NAME.test(value.trim()))) now = { role: fold(label).trim() || "other", label: label.trim() };
        return { asked, about: "", again: false };
      }
      toYou ||= !!asked.yours;
      // « Your job », « Your spouse's job », then « Mailing address »: of the one it speaks to.
      if (toYou && now.role === "spouse" && !asked.role && PLACES.test(asked.key)) now = person = NOBODY;
      const paired = !asked.role && !asked.yours && !!last?.role && PAIR.test(`${last.key} ${asked.key}`);
      const held = naming && NAMES.test(asked.key) && !asked.yours;
      const next = paired || held ? null : namedBy(asked, label, value, now);
      naming = held || (value === undefined && !!next?.role && !/\b(?:name|nom|prenom)/.test(fold(label)) && (!asked.known || asked.key === "name"));
      last = asked;
      const idOf = ({ key, role }: Asked): string => `${key}\n${role}\n${fold(part).replace(/ \((?:(?:if|si) [^)]{0,60}|continued|cont'?d|suite)\)$/, "")}`;
      // « Employer », after « Mother: ____ », is the mother's.
      const theirs = next?.role === "employer" && !asked.role && person.role !== "" && roleOf(person.label) === person.role;
      if (next) now = theirs ? { ...next, role: `${person.role}+employer` } : next;
      if (!PLACE_OF.test(now.role)) person = now;
      else if (!theirs && now.role.includes("+")) person = { role: now.role.replace(PLACE_OF, ""), label: now.label };
      // Words of its own, « Breed », say enough; and what names someone is about nobody else.
      const own = !asked.known || (next !== null && !theirs) || (now.places && !PLACES.test(asked.key));
      const whom = theirs || (PLACE_OF.test(now.role) && OF_ONE.test(asked.key)) ? person : now;
      const whose = under(own ? asked : { ...asked, role: asked.role || (asked.self && whom.role === "employer" ? "" : whom.role) }, title);
      if (NAMES.test(whose.key)) named = A_THING.test(whose.role) ? "" : whose.role;
      else if (next ? !A_THING.test(next.role) && /\b(?:names?|noms?)\b/.test(fold(label)) : A_PERSON.test(whose.key)) named = next?.role || "someone else";
      // « Name of the person whose file you want », then « Social insurance number » under a title of its own: theirs, or nobody knows.
      else if (value === undefined && PRIVATE.test(whose.key) && !whose.role && !whose.self && !whose.yours && !ofTheWriter(title)) whose.role = named === undefined ? over : "";
      // « Contact (if different) » is still under « Contact ».
      const id = `${which.nth ?? 1} ${idOf(whose)}`;
      const again = met.has(id);
      met.add(id);
      return { asked: whose, about: own || asked.role ? "" : whom.label, again, ...which };
    },
  };
}

/** Someone a file is about: « Name: Marie Roy », or « First name » and « Last name ». */
export interface Person {
  full?: string;
  first?: string;
  last?: string;
}

const wordsOf = (name: string): string[] => fold(name).split(/[^\p{L}]+/u).filter(Boolean);
/** « Marie Roy », « ROY, Marie » and « Marie Anne Roy ». */
function sameName(a: string, b: string): boolean {
  const [one, other] = [wordsOf(a), wordsOf(b)].sort((x, y) => x.length - y.length) as [string[], string[]];
  return one.length > 0 && one.every((word) => other.includes(word));
}
export const nameOf = ({ full, first, last }: Person): string => full ?? [first, last].filter(Boolean).join(" ");
export const samePerson = (a: Person, b: Person): boolean => !nameOf(a) || !nameOf(b) || sameName(nameOf(a), nameOf(b));

/** The person that a name is of: the one so far, or someone else. */
export function personNamed(before: Person | null, { key, label, value }: { key: string; label: string; value: string }): Person {
  if (!before) return key === "name" ? { full: value } : key === "first name" ? { first: value } : { last: value };
  const { full, first, last } = before;
  // « Nom : Roy », « Prénom : Marie », in any order.
  if (key === "first name" && full && !first && !/\s/.test(full.trim())) return Object.assign(before, { full: undefined, last: full, first: value });
  const slot = key === "first name" ? "first" : key === "last name" || (first && !full && !last && (/^\s*nom\W*$/i.test(label) || !/\s/.test(value))) ? "last" : "full";
  const other = before[slot] ?? (slot === "full" || full ? nameOf(before) : "");
  if (other && !sameName(other, value)) return personNamed(null, { key, label, value });
  before[slot] ??= value;
  return before;
}

/** What belongs to a person, and not to a letter, a shop or a school that also has a phone. */
export const isTheirs = ({ key, known }: Asked): boolean => known && !/^(?:organization|school|allergies)$/.test(key);
export const isName = ({ key }: Asked): boolean => NAMES.test(key);

const LETTER = /^(?:dear|hello|hi|to whom|cher|chere|chers|cheres|bonjour|madame|monsieur|a qui de droit)\b.{0,60},?$|^(?:yours|sincerely|(?:best |kind )?regards|cordialement|salutations|veuillez agreer)\b/;
const BILL = /\b(?:invoice|receipt|bill to|sold to|ship to|quote|estimate|purchase order|statement|sub-?total|amount due|facture|recu|facturer a|vendu a|livrer a|soumission|devis|bon de commande|releve|sous-total|montant du)\b/;

/** Mostly labels and answers, as one writes one's own details; not a letter nor an invoice, which hold the phone of who sent them. */
export function isCard(lines: readonly string[], pairs: number): boolean {
  const said = lines.map((line) => fold(line).trim()).filter(Boolean);
  return pairs >= 0.6 * said.length && !said.some((line) => LETTER.test(line) || BILL.test(line));
}
