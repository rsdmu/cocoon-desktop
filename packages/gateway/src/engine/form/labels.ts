import { fold } from "../language.js";

/** What a label of a form asks for, in both languages. Two labels with the same key ask for the same thing, when they are about the same person. */

const one = (forms: string): RegExp => new RegExp(`^(?:${forms})$`);
const NUMBER = "(?: (?:number|no|num|numero))?";
const KEYS: ReadonlyArray<[string, RegExp]> = [
  ["first name", one("(?:first|given) names?|forenames?|prenoms?(?: usuel)?")],
  ["last name", one("(?:last|family) names?|surnames?|noms? de famille")],
  ["name", one("(?:full |complete |legal )?names?|noms?(?: complet)?|(?:first|given) names? (?:and |& )?(?:last|family) names?|name and surname|(?:last|family) names?,? (?:and |& )?(?:first|given) names?|surname,? (?:and |& )?(?:first|given) names?|noms?(?: de famille)?,? (?:et )?prenoms?|prenoms?,? (?:et )?noms?(?: de famille)?")],
  ["phone", one(`(?:tele)?phone${NUMBER}|tel${NUMBER}|(?:contact|phone) number|(?:numero|no) de (?:telephone|tel)`)],
  ["cell", one(`(?:cell|cellular|mobile)(?: (?:tele)?phone)?${NUMBER}|(?:telephone |tel )?(?:cellulaire|mobile|portable)|(?:numero|no) de (?:cellulaire|portable|mobile)`)],
  ["home phone", one(`(?:home|residence) (?:tele)?phone${NUMBER}|(?:telephone|tel) (?:a la maison|a domicile|domicile|maison|(?:a la )?residence)`)],
  ["work phone", one(`(?:work|office|business) (?:tele)?phone${NUMBER}|(?:telephone|tel) (?:au |du )?(?:travail|bureau)`)],
  ["email", one("e-?mail(?: address)?|adresse (?:e-?mail|courriel|de courriel|electronique)|courriel|courrier electronique|mel")],
  ["address", one("(?:home |street |civic |current |complete |full |permanent |residential )?address(?: line 1)?|adresse(?: (?:civique|complete|actuelle|du domicile|personnelle|de residence|a la maison))?|(?:numero|no) et rue|street|rue")],
  ["mailing address", one("(?:mailing|postal) address|adresse (?:postale|de correspondance)")],
  ["city", one("(?:city|town|municipality)(?:(?: or |/| / )(?:town|city|municipality))?|villes?|municipalite|ville ou municipalite")],
  ["postal code", one("(?:postal|post|zip) ?code|zip|postal(?:/| / | or )zip(?: code)?|code postal|cp")],
  ["province", one("province|state|province(?:/| / | or )state|prov")],
  ["country", one("country|pays")],
  ["birth date", one("(?:date of birth|birth ?date|date of birthday|birthday|dob|born(?: on)?|date de naissance|ne\\(?e?\\)? le|nee? le|naissance)")],
  ["birth place", one("place of birth|birth ?place|lieu de naissance")],
  ["job", one("occupation|profession|job(?: title)?|position|poste(?: occupe)?|metier|emploi|fonction|titre du poste|titre d'emploi")],
  ["organization", one("employer|company(?: name)?|organi[sz]ation(?: name)?|business(?: name)?|employeur|entreprise|compagnie|societe|organisme|organisation|(?:nom de l'|raison sociale|nom de la )(?:entreprise|organisme|organisation|compagnie|societe)?")],
  ["social insurance number", one("(?:social insurance|sin) ?(?:number|no)?|numero d'assurance sociale|nas")],
  ["health card", one("health (?:card|insurance) ?(?:number|no)?|medicare (?:card )?(?:number|no)?|numero d'assurance[- ]maladie|(?:no|numero) de carte d'assurance[- ]maladie|carte (?:d'assurance[- ]maladie|soleil)|ramq|nam")],
  ["website", one("web ?site|site (?:web|internet)|url")],
  ["school", one("school(?: name)?|ecole|(?:nom de l')ecole|etablissement scolaire")],
  ["allergies", one("allerg(?:y|ies)|allergies? connues?|known allergies")],
];

/** Said on many forms for many things: the same word is not the same question. */
const VAGUE = one("dates?|numbers?|no|numero|total|amount|montant|others?|autres?|notes?|remarks?|remarques?|comments?|commentaires?|descriptions?|titles?|titre|details?|yes|oui|non|items?|answers?|reponses?|type|status|statut|reason|raison|motif|time|heure|age|questions?|value|valeur|signature|from|to|de|a|subject|objet|re|cc|page|tel que|if yes|si oui|please specify|precisez|specify");

const ROLES: ReadonlyArray<[string, RegExp]> = [
  ["emergency", /\b(?:in case of (?:an )?emergency|emergency(?: contact)?(?: person)?|(?:personne|contact)(?: a (?:joindre|contacter|prevenir|aviser))?(?: en cas)? d'urgence|(?:personne )?a (?:joindre|contacter|prevenir|aviser) en cas d'urgence|en cas d'urgence|urgence)\b/],
  ["mother", /\b(?:mother|mom|mere|maman)\b/],
  ["father", /\b(?:father|dad|pere|papa)\b/],
  ["guardian", /\b(?:(?:legal )?guardian|tut(?:eur|rice)(?: legale?)?)\b/],
  ["parent", /\bparents?\b/],
  ["child", /\b(?:child|kid|daughter|(?:my|your|our) son|son(?=')|baby|infant|enfant|bebe|fille|fils)\b/],
  ["student", /\b(?:student|pupil|patient|eleve|etudiante?|patiente)\b/],
  ["spouse", /\b(?:spouse|husband|wife|partner|conjointe?|epou(?:x|se)|mari|femme)\b/],
  ["doctor", /\b(?:(?:family )?doctor|physician|pediatrician|dentist|medecin(?: de famille)?|pediatre|dentiste)\b/],
  ["reference", /\b(?:references?|referee|repondante?)\b/],
  ["supervisor", /\b(?:supervisor|manager|superviseure?|superieure?(?: immediate?)?|gestionnaire)\b/],
  ["employer", /\b(?:employer|employeur)\b/],
  ["landlord", /\b(?:landlord|lessor|proprietaire|locateur|bailleur)\b/],
  ["tenant", /\b(?:tenant|lessee|locataire|preneur)\b/],
  ["seller", /\b(?:seller|vendor|vendeu(?:r|se))\b/],
  ["buyer", /\b(?:buyer|purchaser|acheteu(?:r|se)|acquereur)\b/],
  ["witness", /\b(?:witness|temoin)\b/],
  ["teacher", /\b(?:teacher|enseignante?|professeure?)\b/],
  ["coach", /\b(?:coach|instructor|entraineure?|moniteur|monitrice)\b/],
  ["sibling", /\b(?:sibling|brother|sister|frere|soeur)\b/],
  ["grandparent", /\b(?:grand-?(?:parent|mother|father)|grand[- ]?(?:mere|pere))s?\b/],
  ["second", /\b(?:co-?applicant|co-?signer|codemandeu(?:r|se)|cosignataire|beneficiary|beneficiaire|second (?:applicant|contact)|other (?:applicant|person)|autre (?:personne|demandeur))\b/],
  ["lawyer", /\b(?:lawyer|notary|attorney|avocate?|notaire)\b/],
  ["insurer", /\b(?:insurer|insurance(?: (?:company|broker|agent))?|assureur|(?:compagnie d')?assurances?)\b/],
  // Not a person: « Activity », « Billing address ».
  ["event", /\b(?:event|activity|activite|evenement|project|projet|course|cours|program(?:me)?|product|produit|service)\b/],
  ["company", /\b(?:about the (?:company|business|organi[sz]ation)|(?:company|business|organi[sz]ation) (?:information|details|profile)|(?:renseignements|informations) sur (?:l'(?:entreprise|organisme)|la (?:compagnie|societe)))\b/],
  ["place", /\b(?:property|premises|vehicle|immeuble|logement|lieux loues|vehicule|animal|pet|dog|cat|chien(?:ne)?)\b/],
  ["delivery", /\b(?:delivery|shipping|ship to|livraison|expedition)\b/],
  ["billing", /\b(?:billing|bill to|invoice|payment|bank account|facturation|paiement|bancaires?)\b/],
  ["before", /\b(?:previous|former|past|experience|employment history|work history|precedente?s?|anterieure?s?|ancien(?:ne)?s?|(?:last|latest|current|present) (?:job|employment|position)|dernier (?:emploi|poste)|(?:emploi|poste) (?:actuel|occupe)|experiences?)\b/],
  ["studies", /\b(?:education|formation|etudes|scolarite)\b/],
  ["contact", /\b(?:contact person|person to contact|personne[- ]ressource|personne a (?:joindre|contacter))\b/],
];

/** Others who have a phone and an address of their own. In « Daycare registration form » the word names the form, and nobody. */
const OTHERS: ReadonlyArray<[string, RegExp]> = [
  ["vet", /\b(?:vet|veterinarian|veterinaire)\b/],
  ["bank", /\b(?:bank|financial institution|banque|caisse|institution financiere)\b/],
  ["clinic", /\b(?:clinic|hospital|clinique|hopital)\b/],
  ["pharmacy", /\b(?:pharmac(?:y|ist)|pharmacien(?:ne)?|pharmacie)\b/],
  ["daycare", /\b(?:day ?care(?: centre| center)?|garderie|service de garde)\b/],
  ["contractor", /\b(?:contractor|supplier|entrepreneure?|fournisseur|broker|courti(?:er|ere)|accountant|comptable)\b/],
  ["caregiver", /\b(?:caregiver|baby-?sitter|nanny|gardien(?:ne)?|proche aidante?)\b/],
  ["roommate", /\b(?:room-?mate|colocataire)\b/],
  ["friend", /\b(?:friend|neighbou?r|relative|next of kin|amie?|voisine?|plus proche parent)\b/],
  ["agent", /\b(?:agent|representative|representante?|mandataire|interpreter|interprete)\b/],
  ["heir", /\b(?:executor|heir|trustee|liquidat(?:eur|rice)|executeur|heritiere?)\b/],
  ["customer", /\b(?:customer|client|cliente)\b/],
  ["recipient", /\b(?:recipient|sender|donor|sponsor|destinataire|expedit(?:eur|rice)|donat(?:eur|rice)|commanditaire)\b/],
  ["deceased", /\b(?:deceased|defunte?|personne decedee)\b/],
  ["principal", /\b(?:principal|directeur|directrice)\b/],
  ["venue", /\b(?:venue|location|place of the|lieu de (?:l'|la ))\b/],
];
const A_FORM = /\b(?:forms?|application|registration|request|enrolment|questionnaire|agreement|contract|formulaire|fiche|demande|inscription|adhesion|contrat|entente|bail)\b/;
/** « Applicant's name »: of the one who fills in the form. */
const ONESELF = /(?:\b(?:of|for|de|du|d'|des) ?(?:(?:the|la|le|l') ?)?)?(?<!co-?)\b(?:applicant|candidate?|participante?|member|registrant|employee|demandeu(?:r|se)|requerante?|membre|employee?)\b(?:'s?(?![a-z]))?/g;

const evened = (text: string): string => fold(text.replace(/(?<![\p{L}\p{N}])[Nn][°ºo]\.?(?= )/gu, "no")).replace(/[«»"“”*#]/g, " ").replace(/\s+/g, " ").trim();

/** About whom: « Mother's phone », « Personne à joindre en cas d'urgence ». Empty for the person the form is about. */
export function roleOf(text: string): string {
  const words = evened(text);
  const roles = [...ROLES, ...(A_FORM.test(words) ? [] : OTHERS)].flatMap(([role, form]) => (form.test(words) ? [role] : []));
  // « Person to contact in an emergency » is the emergency contact.
  return (roles.length > 1 ? roles.filter((role) => role !== "contact") : roles).slice(0, 3).join("+");
}

/** The words that ask, without the number, the hint nor the politeness around them. */
function asked(label: string): string {
  return evened(label)
    .replace(/\([^)]{0,80}\)?/g, " ")
    .replace(/^(?:\(?(?:\d{1,2}(?:\.\d{1,2})*|[a-z])[.)]\s+)+/, "")
    .replace(/[\s:;,.?!…_-]+$/, "")
    .replace(/^(?:(?:please )?(?:enter|write|give|print|indicate) |what(?:'s| is| are) |quel(?:le)?s? (?:est|sont) |(?:veuillez )?(?:inscrire|inscrivez|indique[rz]|ecrire|entrez) )/, "")
    .replace(/^(?:(?:your|the|my|our|his|her|their|votre|vos|mon|ma|mes|notre|nos|ton|ta|le|la|les|son|sa) |l')+/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function withoutRole(words: string): string {
  let rest = words;
  for (const [, form] of [...ROLES, ...OTHERS]) rest = rest.replace(new RegExp(`(?:\\b(?:of|for|de|du|pour|d'|a) ?(?:(?:the|your|my|la|le|l'|votre|mon|ma) ?)?)?${form.source}(?:'s?\\b)?`, "g"), " ");
  return rest.replace(/^[\s/,&-]+|[\s/,&-]+$|\b(?:or|ou)\b|(?<= )\/(?= )/g, " ").replace(/\s+/g, " ").trim();
}

export interface Asked {
  /** « phone », or the words of the label when they are of no known kind. */
  key: string;
  known: boolean;
  role: string;
}

/** « Name », under « Employer », is a company. */
export const under = (asked: Asked, title: string): Asked => {
  const role = asked.role || roleOf(title);
  return role === "employer" && /^(?:name|organization)$/.test(asked.key) ? { ...asked, key: "organization", role: "" } : { ...asked, role };
};

/** « Mother », « Renseignements sur le père »: whom the next lines are about. Not « Name of the mother », which asks. */
export function isWhom(label: string): boolean {
  const words = asked(label);
  if (!roleOf(words) || words.length > 60) return false;
  const rest = withoutRole(words);
  return !rest || !KEYS.some(([, form]) => form.test(rest) || form.test(words));
}

/** What a label asks for. Null when it says too little: « Date », « Other ». */
export function askedBy(label: string): Asked | null {
  const all = asked(label);
  const own = all.replace(ONESELF, " ").replace(/\s+/g, " ").trim();
  // « Member number » is a question of its own.
  const words = own !== all && (!own || KEYS.some(([, form]) => form.test(own))) ? own || "name" : all;
  const whole = KEYS.find(([, form]) => form.test(words))?.[0];
  // « Employer: Acme » is a company, « Employer's phone » is the phone of the employer.
  if (whole) return { key: whole, known: true, role: "" };
  const role = roleOf(words);
  const rest = role ? withoutRole(words) : words;
  // « Reference 1 », « Parent 2 ».
  if (role && !/[^\d#]/.test(rest)) return { key: "name", known: true, role };
  const key = KEYS.find(([, form]) => form.test(rest))?.[0];
  if (key) return under({ key, known: true, role }, "");
  // « Student number »: known by the same words only.
  if (role && VAGUE.test(rest)) return { key: words, known: false, role };
  if (!/[a-z]{2}/.test(rest) || VAGUE.test(rest) || rest.length > 80) return null;
  return { key: rest.replace(/s\b/g, ""), known: false, role };
}

/** « Nom », when « Prénom » is asked beside it, is the family name. */
export const isLastName = (key: string, label: string): boolean => key === "name" && /^(?:nom|name)$/.test(asked(label));

/** « Contact details »: about the person again, after the others. */
export const isOwn = (title: string): boolean => /^(?:(?:my )?contact(?: (?:details|information|info))?|(?:personal|general) (?:information|details|info)|about me|me|profile|coordonnees|(?:renseignements|informations) (?:personnel(?:le)?s|generaux|generales)|moi|profil|identification)$/.test(asked(title));

/** What only the person can put there: a name signed, a consent, what is declared. */
const PERSONAL = /\b(?:signature|sign(?:ed|ee?|ez|er)?(?: here| ici)?|initials?|initiales|paraphes?|i (?:hereby )?(?:agree|accept|consent|certify|declare|authori[sz]e|confirm|understand|acknowledge)|(?:hereby|solemnly) \w+|consent(?:ement|s)?|je (?:soussignee?|consens|certifie|declare|accepte|autorise|confirme|reconnais|comprends|m'engage)|j'(?:accepte|autorise|atteste|ai lu)|attestation|undersigned|soussignee?s?|sworn|assermentee?|password|mot de passe|pin)\b/;
export const isPersonal = (text: string): boolean => PERSONAL.test(evened(text));

/** « For office use only »: nobody asked is to write there. */
export const isForOffice = (text: string): boolean => /\b(?:(?:for )?(?:office|internal|official|administrative|staff) use(?: only)?|reserve a (?:l'|la )?(?:administration|usage|bureau|direction|secretariat)|a l'usage (?:du bureau|de l'administration|interne|exclusif)|usage (?:interne|administratif|reserve))\b/.test(evened(text));

export const isDate = (label: string): boolean => /^(?:date(?: (?:signed|de (?:la )?signature|du jour)|(?: \([^)]*\)))?|today'?s? date|le|date d'aujourd'hui)$/.test(asked(label));

export const sameTitle = (a: string, b: string): boolean => asked(a) === asked(b);

const PHONE = /^\+?[\d\s().\u2010-\u2015-]{7,24}(?:\s*(?:ext|x|poste|#)\.?\s*\d{1,6})?$/i;
const EMAIL = /^[\w.%+-]{1,64}@[a-z\d-]{1,63}(?:\.[a-z\d-]{1,63}){1,5}$/i;
export const POSTAL = /\b[a-z]\d[a-z][ -]?\d[a-z]\d\b/i;

/** Does a value look like what is asked? A phone is not an email, a name has no digit. */
export function fits(key: string, value: string): boolean {
  const digits = value.replace(/\D/g, "").length;
  switch (key) {
    case "phone": case "cell": case "home phone": case "work phone": return PHONE.test(value) && digits >= 7;
    case "email": return EMAIL.test(value);
    case "postal code": return new RegExp(`^${POSTAL.source}$`, "i").test(value) || /^\d{5}(?:-\d{4})?$/.test(value);
    case "birth date": return digits >= 3 && value.length <= 40;
    case "name": case "first name": case "last name": case "city": case "province": case "country": return digits === 0 && value.length <= 80 && !/[@:;]/.test(value);
    default: return value.length <= 300;
  }
}
