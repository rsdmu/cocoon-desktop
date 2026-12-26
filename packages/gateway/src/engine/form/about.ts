import { fold } from "../language.js";
import { asked as whatIsAsked, askedBy, isOwn, under, type Asked } from "./labels.js";
import { maySayWho, ofTheSame, roleOf } from "./whom.js";

/** Whom a line is about is often said by the one before it: « Emergency contact: ____ », then « Phone: ____ ». */

const NAMES = /^(?:first |last )?name$/;
const PLACES = /^(?:address|mailing address|city|province|postal code|country|website)$/;
/** « Previous address »: still the same person, at another place. */
const ELSEWHERE = /^(?:before|billing|delivery|studies)$/;

/** Never of a school nor of a shop: « School: ____ », then « Allergies: ____ »; « Employer: ____ », then « Position: ____ ». */
const OF_ONE = /^(?:birth date|birth place|allergies|health card|social insurance number|job)$/;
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
 * Whom the lines after this one are about; null when it does not say. A label of no known kind that does not say
 * something of the same person may name another: « Dog walker: ____ », then « Phone: ____ ».
 */
function namedBy({ key, known, role }: Asked, label: string, value: string | undefined, now: About): About | null {
  const words = label.replace(/\s+/g, " ").trim();
  if (!known || /^event(?:\+studies)?$/.test(role)) {
    if (words.length > 70 || (value !== undefined && NOBODYS.test(value.trim()))) return null;
    if (ofTheSame(whatIsAsked(label), words) && !(value !== undefined && A_NAME.test(value.trim()) && !/\b(?:name|nick|alias|nom|prenom|surnom)/.test(fold(words)))) return null;
    return { role: role || key, label: words };
  }
  if (role) return { role, label: words, ...(ELSEWHERE.test(role) && !NAMES.test(key) ? { places: true } : {}) };
  if (NAMES.test(key)) return NOBODY;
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
}

const KIN = /mother|father|parent|guardian|spouse|co-|brother|sister/;

/** Follows the lines of a form or of a file, one after the other. */
export function follow(): { start(): void; meet(label: string, title: string, part?: string, value?: string): Met } {
  let now = NOBODY;
  /** The last one who is a person. */
  let person = NOBODY;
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
      now = person = NOBODY;
    },
    meet: (label, heading, part = heading, value) => {
      const title = after(heading);
      const asked = askedBy(label);
      if (!asked) {
        if (maySayWho(label) || (value !== undefined && A_NAME.test(value.trim()))) now = { role: fold(label).trim() || "other", label: label.trim() };
        return { asked, about: "", again: false };
      }
      const next = namedBy(asked, label, value, now);
      // « Employer », after « Mother: ____ », is the mother's.
      const theirs = next?.role === "employer" && !asked.role && person.role !== "" && roleOf(person.label) === person.role;
      if (next) now = theirs ? { ...next, role: `${person.role}+employer` } : next;
      if (!PLACE_OF.test(now.role)) person = now;
      else if (!theirs && now.role.includes("+")) person = { role: now.role.replace(PLACE_OF, ""), label: now.label };
      // Words of its own, « Breed », say enough; and what names someone is about nobody else.
      const own = !asked.known || (next !== null && !theirs) || (now.places && !PLACES.test(asked.key));
      const whom = theirs || (PLACE_OF.test(now.role) && OF_ONE.test(asked.key)) ? person : now;
      const whose = under(own ? asked : { ...asked, role: asked.role || (asked.self && whom.role === "employer" ? "" : whom.role) }, title);
      // « Contact (if different) » is still under « Contact ».
      const id = `${whose.key}\n${whose.role}\n${fold(part).replace(/ \((?:if|si) [^)]{0,60}\)$/, "")}`;
      const again = met.has(id);
      met.add(id);
      return { asked: whose, about: own || asked.role ? "" : whom.label, again };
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
