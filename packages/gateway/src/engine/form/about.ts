import { fold } from "../language.js";
import { askedBy, under, type Asked } from "./labels.js";

/** Whom a line is about is often said by the one before it: « Emergency contact: ____ », then « Phone: ____ ». */

const NAMES = /^(?:first |last )?name$/;
const PLACES = /^(?:address|mailing address|city|province|postal code|country|website)$/;
/** « Previous address »: still the same person, at another place. */
const ELSEWHERE = /^(?:before|billing|delivery|studies)$/;

interface About {
  role: string;
  /** The words that named it. */
  label: string;
  /** Its address and its town are its own; a phone is still the person's. */
  places?: boolean;
}

const NOBODY: About = { role: "", label: "" };

/** « Gender », « T-shirt size », « Reason for the visit »: said of the same person. */
const OF_THE_SAME = /\b(?:numbers?|no|num|numeros?|codes?|id|types?|kind|categor(?:y|ie)|levels?|niveau|grade|class|classe|groupe?|section|departe?ment|dates?|days?|jours?|month|mois|year|annee|time|hours?|heures?|age|duration|duree|start|end|debut|fin|arrival|arrivee|departure|depart|genders?|genre|sexe?|pronouns?|pronoms?|citizenship|citoyennete|nationalit(?:y|e)|race|breed|languages?|langues?|marital|matrimonial|civile?|civilite|status|statut|situation|nickname|surnom|alias|maiden|middle|preferred|usuel|jeune fille|naissance|birth|hobb(?:y|ies)|loisirs?|interests?|interets?|diet|dietary|food|alimentaires?|regime|medications?|medicaments?|medical|medicaux|health|sante|conditions?|illness(?:es)?|maladies?|height|weight|sizes?|taille|poids|grandeur|colou?rs?|couleurs?|availabilit(?:y|ies)|disponibilites?|salary|salaire|wages?|income|revenus?|rent|loyer|price|prix|cost|cout|fees?|frais|amount|montant|total|budget|payment|paiement|plan|forfait|membership|abonnement|adhesion|licen[cs]es?|permis|permit|passport|passeport|skills?|competences?|experience|diplomas?|diplomes?|degree|training|formation|education|studies|etudes|occupation|profession|reasons?|raisons?|motif|purpose|objecti(?:ve|f)s?|goals?|notes?|remarks?|remarques?|comments?|commentaires?|instructions?|needs?|besoins?|preferences?|questions?|floor|etage|units?|apartment|appartement|logement|apt|app|suite|bureau|room|chambre|county|comte|regions?|district|quartier|neighbou?rhood|secteur|ext|extension|poste|fax|telecopieur|linkedin|facebook|instagram|relationship|relation|lien|salutation|initials?|initiales?|shift|quart|activit(?:y|ies|e|es)|courses?|cours|program(?:me|s|mes)?|projects?|projets?|products?|produits?|services?|options?|choice|choix|quantit(?:y|e)|experience|allerg(?:y|ies|ie)|signature|years?|children|enfants a charge|dependants?|hobbies|website|city|town|ville)\b|^(?:how|what|when|where|why|which|do|does|are|have|has|is|did|will|would|can|combien|quand|pourquoi|comment|avez|etes|est-ce|quel(?:le)?s?|depuis|since)\b|\?\s*$/;
export const ofTheSame = (label: string): boolean => OF_THE_SAME.test(fold(label));
/** « Vet: Dr. Lee », not « Lunch: at noon ». */
const NAMED = /^\p{Lu}[^\d:;!?]{1,60}$/u;

/**
 * Whom the lines after this one are about; null when it does not say. A label of no known kind that does not say
 * something of the same person may name another: « Dog walker: ____ », then « Phone: ____ ».
 */
function namedBy({ key, known, role }: Asked, label: string, value: string | undefined, now: About): About | null {
  const words = label.replace(/\s+/g, " ").trim();
  if (!known || role === "event") {
    if (ofTheSame(words) || words.length > 70 || (value !== undefined && !NAMED.test(value.trim()))) return null;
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

/** Follows the lines of a form or of a file, one after the other. */
export function follow(): { start(): void; meet(label: string, title: string, part?: string, value?: string): Met } {
  let now = NOBODY;
  const met = new Set<string>();
  return {
    start: () => {
      now = NOBODY;
    },
    meet: (label, title, part = title, value) => {
      const asked = askedBy(label);
      if (!asked) return { asked, about: "", again: false };
      const next = namedBy(asked, label, value, now);
      if (next) now = next;
      // Words of its own, « Breed », say enough; and what names someone is about nobody else.
      const own = !asked.known || next !== null || (now.places && !PLACES.test(asked.key));
      const whose = under(own ? asked : { ...asked, role: asked.role || now.role }, title);
      const id = `${whose.key}\n${whose.role}\n${fold(part)}`;
      const again = met.has(id);
      met.add(id);
      return { asked: whose, about: own || asked.role ? "" : now.label, again };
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
