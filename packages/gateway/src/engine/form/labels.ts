import { isPostal } from "./places.js";
import { bare, piecesOf } from "./pieces.js";
import { evened, ownerIn, roleOf, strangerIn, waitsForName, withoutRole } from "./whom.js";

/** What a label of a form asks for, in both languages. Two labels with the same key ask for the same thing, when they are about the same person. */

const one = (forms: string): RegExp => new RegExp(`^(?:${forms})$`);
const NUMBER = "(?: (?:number|no|num|numero))?";
const KEYS: ReadonlyArray<[string, RegExp]> = [
  ["first name", one("(?:full |legal )?(?:first|given) names?(?:(?: and|,)? (?:middle )?initials?(?: s)?)?|name first|forenames?|prenoms?(?: usuel)?(?: et initiales?)?")],
  ["last name", one("(?:full |legal )?(?:last|family) names?|name last|surnames?|noms? de famille")],
  ["name", one("(?:full |complete |legal )?names?|(?:first|given) (?:and|&) (?:last|family) names?|noms?(?: complet)?|(?:first|given) names? (?:and |& )?(?:last|family) names?|name and surname|name of (?:the )?(?:taxpayer|entity ?/ ?individual)|(?:last|family) names?,? (?:and |& )?(?:first|given) names?|surname,? (?:and |& )?(?:first|given) names?|last,? first(?:,? (?:and )?(?:middle|m\\.?i\\.?)(?: (?:name|initial))?)?|noms?(?: de famille)?,? (?:et )?prenoms?|noms? (?:complet )?tel(?:le)?s? qu.{3,24} (?:dans|sur) (?:le|la|votre) .{4,30}|prenoms?,? (?:et )?noms?(?: de famille)?")],
  ["phone", one(`(?:(?:main|primary|principal|best|daytime|best contact|contact) )?(?:tele)?phone${NUMBER}|best (?:contact |phone )?number|tel${NUMBER}|(?:contact|phone) number|(?:(?:numero|no) de )?(?:telephone|tel)(?: principal)?`)],
  ["cell", one(`(?:cell|cellular|mobile)(?: ?(?:tele)?phone)?${NUMBER}|(?:(?:numero|no) (?:de )?)?(?:telephone |tel\\.? )?(?:cellulaire|mobile|portable|cell?)|cell`)],
  ["home phone", one(`(?:home|residence) (?:tele)?phone${NUMBER}|(?:(?:numero|no) (?:de )?)?(?:telephone|tel)\\.? (?:a la maison|a(?:u)? domicile|domicile|maison|(?:a la )?residence)|home|maison|domicile|residence`)],
  ["work phone", one(`(?:work|office|business) (?:tele)?phone${NUMBER}|(?:(?:numero|no) de )?(?:telephone|tel)\\.? (?:au |du )?(?:travail|bureau)|work|travail|bur(?:eau)?|business|affaires`)],
  ["email", one("e-?mail(?: address)?|adresse (?:e-?mail|courriel|de courriel|electronique)|courriel(?: personnel)?|personal e-?mail(?: address)?|courrier electronique|mel")],
  ["address", one("(?:home |street |civic |current |complete |full |permanent |residential |residence )?address(?: line 1)?|street number and (?:street )?name|(?:street name|number) and (?:street|number)|adresse(?: (?:civique|complete|actuelle|courante|permanente|residentielle|du domicile|personnelle|de residence|a la maison))?|(?:numero|no),? (?:et )?rue|street(?: name)?|rue|(?:(?:apartment|apt|unit|suite)\\b.{0,20}[ –-]+|appartement, )?(?:street|numero|no)\\b.{0,20}\\b(?:street|rue)\\b.{0,60}")],
  ["mailing address", one("(?:current )?(?:mailing|postal) address|adresse (?:postale|de correspondance)(?: actuelle)?")],
  ["city", one("(?:city|town|municipality)(?:(?: or |/| / )(?:town|city|municipality))?|villes?|municipalite|ville(?: ou |, village ou )municipalite|municipalite(?: ou |, ?|/)ville|(?:city|town)(?:(?:, | or )town)?,? or post office")],
  ["postal code", one("(?:(?:5|five)[- ]digit )?(?:postal|post|zip) ?code(?:(?: or |/)zip(?: code)?)?|zip(?: code)? ?\\+ ?4(?: code)?|zip|postal(?:/| / | or )zip(?: code)?|zip(?: code)?(?:/| / | or )postal(?: code)?|code postal(?: ou code zip)?|cp")],
  ["province", one("province|state|province(?:/| / | or )(?:state|territory|territoires?)|state(?:/| / | or )(?:province|territory)|prov|province ou (?:etat|territoire)")],
  ["town line", one("(?:city, town,? or post office|city or town), (?:state|province),? (?:and )?(?:zip|postal)(?: code)?|(?:city|town)(?:(?: or |/)(?:town|city))?, (?:state|province),? (?:and |& )?(?:zip|postal|postal or zip|zip or postal)(?: code)?|ville, province,? (?:et )?code postal")],
  ["country", one("country|pays(?: ou territoire)?")],
  ["birth date", one("(?:date of birth|birth ?date|date of birthday|birthday|dob|born(?: on)?|date (?:de )?naissance|ne\\(?e?\\)? le|nee? le|naissance)")],
  ["birth place", one("place of birth|birth ?place|lieu de naissance")],
  ["birth city", one("(?:city|town|city or town) of birth|ville de naissance|ville ou municipalite de naissance")],
  ["job", one("(?:(?:current|present) )?(?:occupation|profession|job(?: title)?|position)|poste(?: (?:occupe|actuel))?|metier|emploi(?: actuel)?|(?:fonction|occupation)(?: actuelle)?|titre du poste|titre d'emploi")],
  ["organization", one("(?:(?:current|present) )?employer|employeur actuel|company(?: name)?|organi[sz]ation(?: name)?|employeur|entreprise|compagnie|societe|organisme|organisation")],
  // Of who has one: not the employer of the person.
  ["business name", one("business name|legal name of (?:the )?business|raison sociale|nom (?:complet )?de (?:l'|la )(?:entreprise|compagnie|societe|organisme|organisation)")],
  ["social insurance number", one("(?:social insurance|sin) ?(?:number|no)?|(?:numero|no\\.?)(?: d'| )?ass(?:urance|\\.)? ?sociale|nas|(?:sin|nas), .{3,8} (?:or|ou) .{3,4}")],
  ["social security number", one("(?:u\\.s\\. )?social security (?:number|no)|ssn")],
  ["health card", one("health (?:card|insurance) ?(?:number|no)?|medicare (?:card )?(?:number|no)?|(?:numero|no\\.?) ?\\.?(?:d')?ass(?:urance|\\.)?[- ]maladie|(?:no|numero) de carte d'assurance[- ]maladie|carte (?:d'assurance[- ]maladie|soleil)|ramq|nam")],
  ["website", one("web ?site|site (?:web|internet)|url")],
  ["school", one("school(?: name)?|ecole|(?:nom de l')ecole|etablissement scolaire")],
  ["allergies", one("allerg(?:y|ies)|allergies? connues?|known allergies")],
];

/** Said on many forms for many things: the same word is not the same question. */
const VAGUE = one("dates?|numbers?|no|numero|total|amount|montant|others?|autres?|notes?|remarks?|remarques?|comments?|commentaires?|descriptions?|titles?|titre|details?|yes|oui|non|items?|answers?|reponses?|type|status|statut|reason|raison|motif|time|heure|age|questions?|value|valeur|signature|from|to|de|a|subject|objet|re|cc|page|tel que|if yes|si oui|please specify|precisez|specify");

const TICKED = /^(?:others?|autres?|students?|etudiante?|workers?|travailleu(?:r|se)|employee?|retired|retraitee?)[ ,:/–—-]+(?:please )?(?:specify|specifiez|precisez)$/;

/** « Applicant's name »: of the one who fills in the form. */
const WHO_ASKS = /\b(?:of|for|about|by|de|de la|par|par la) (?:the )?(?:person|individual|personne) (?:agreeing|requesting|completing|claiming|filling|submitting|making|applying|signing up|registering|enrolling|qui (?:remplit|presente|fait|formule|depose|soumet|produit) (?:le|la|cette|ce))\b.*/;
/** « Owner or applicant »: whoever fills in the form. */
const OR_THE_WRITER = /\b(?:owner|tenant|proprietaire|locataire)s?(?: or |,? ou | ?\/ ?)(?:(?:the|du|de la|le|la) |(?:de )?l')?(?:applicant|requerante?|demandeu(?:r|se))\b|\b(?:applicant|requerante?|demandeu(?:r|se))s?(?: or |,? ou | ?\/ ?)(?:(?:the|du|de la|le|la) |(?:de )?l')?(?:owner|tenant|proprietaire|locataire)\b/;
/** « Person who is signing », « Person to be insured »: maybe the one who fills it in. */
const MAY_ASK = /\b(?:persons?|individuals?|personnes?) (?:(?:who|qui) (?:(?:is|are|est) )?)?(?:(?:sign|fill|complet|appl[iy]|regist|enrol|submit|claim|insur|cover|concern)\w*|(?:is|are|to be|being) (?:insured|registered|enrolled|covered)|remplit|signe|presente|fait|demande|inscrite?|assuree?|visee)\b/;
/** « Name of person you ask about », over « First name » and « Last name »: neither is of the one who asks. */
const OF_A_PERSON = /^(?:(?:names?|address|(?:tele)?phone(?: number)?|date of birth) (?:of|for) (?:the |an? )?(?:persons?|individuals?)|(?:noms?|adresse|telephone|date de naissance) de (?:la |une )?personne) \S|^(?:the |an? )?(?:person|individual)s? (?:(?:that|who|(?:about |on |for )?whom) )?(?:you|we|whose)\b|^(?:la |une )?personne (?:dont|que vous|(?:sur|pour) (?:qui|laquelle) vous)\b/;
const isOfAPerson = (title: string): boolean => OF_A_PERSON.test(title) && withoutSelf(title) === evened(title) && !MAY_ASK.test(title);
const ONESELF = new RegExp(`${WHO_ASKS.source}|${/(?:\b(?:of|for|de|du|d'|des) ?(?:(?:the|la|le|l') ?)?)?(?<!co-?)\b(?:applicant|petitioner|plaintiff|candidate?|participante?|camper|campeu(?:r|se)|player|joueu(?:r|se)|athlete|member|registrant|employee|taxpayer|veteran|volunteer|demandeu(?:r|se)|requerante?|membre|employee?|contribuable|benevole)\b(?:'s?(?![a-z]))?/.source}`, "g");

/** The words of a title, without the number nor the politeness around them. */
function polite(words: string): string {
  return words
    .replace(/^(?:(?:please )?(?:enter|write|give|print|indicate|select|choose) (?:an? )?|what(?:'s| is| are) |quel(?:le)?s? (?:est|sont) |(?:veuillez )?(?:inscrire|inscrivez|indique[rz]|ecrire|entrez|choisir|choisissez|selectionne[rz]) (?:une? )?)/, "")
    .replace(/^(?:(?:your|the|my|our|his|her|their|votre|vos|mon|ma|mes|notre|nos|ton|ta|le|la|les|son|sa) |l')+/, "")
    .replace(/ (?:here|below|ici|ci-dessous|(?:in|on|dans|sur) (?:this|the|ce|cet|cette|le|la) (?:box|field|space|line|blank|case|champ|espace|ligne))$/, "")
    .trim();
}
/** The words that ask. */
export const asked = (label: string): string => polite(piecesOf(label).own);
/** All that a title says. */
export const titledAs = (label: string): string => {
  const { own, about } = piecesOf(label);
  return polite([about, own].filter(Boolean).join(". "));
};

export interface Asked {
  /** « phone », or the words of the label when they are of no known kind. */
  key: string;
  known: boolean;
  role: string;
  /** « Applicant's name »: of the one who fills in the form, also under « Permission given to the employer ». */
  self?: true;
  /** « Your date of birth », « Applicant's date of birth »: of whom the form speaks to, also under « You will need … for you and your spouse ». */
  yours?: true;
  /** « Information about you. Name »: said of the whole part, and a title in it may name someone else. */
  broadly?: true;
}

/** « Place of birth », over « City », « Province », « Country ». */
export const ofBirth = (title: string): boolean => KEYS.find(([, form]) => form.test(asked(title)))?.[0] === "birth place";
const PLACES = /^(?:city|province|country)$/;
/** The same all one's life, or nearly: « Your name », on each page. */
export const isOfOneself = (key: string): boolean => /^(?:name|first name|last name|birth date|email|phone|cell|social (?:insurance|security) number|health card)$/.test(key);
export const OF_A_PLACE = /^(?:address|mailing address|street number|street name|city|province|postal code|country|town line)$/;

/** « Country », under « Citizenship » or « Destination », is not where one lives. */
const ANOTHER_PLACE = /\b(?:citizenship|nationality|national of|ressortissante?|destination|origin|travel|trip|citoyennete|nationalite|origine|voyage)\b/;
/** « Place of admission », « Date et lieu du mariage »: over a town that is not the person's. */
const PLACE_OF = /^(?:dates?,? (?:and|et) )?(?:place|location|lieu|endroit)(?:,? (?:and|et) dates?)? (?:of |where |de |du |d'|des |ou )(?!(?:la )?(?:residence|residing|domicile|home|you live|vous habitez))|^(?:place|lieu) (?:(?:your|the|last|previous|prior|current|present|first) )+(?:marriage|wedding|divorce|union|entry|arrival)\b/;
/** « Residence Two », « Other address »: one more, and not where one lives. */
const ONE_MORE = /^(?:(?:second|other|another|deuxieme|seconde?|autre) (?:residence|address|home|adresse|domicile)\b|(?:residence|domicile|(?:\w+ )?address|adresse)(?: (?:number|no|numero))? ?#?(?:[2-9]|two|three|four|five|deux|trois|quatre|cinq)$)/;
/** « Adresse du lieu d'entreposage », and not « Address of the applicant » nor « Adresse du domicile ». */
const ADDRESS_OF = /^(?:address|adresse)(?: (?:complete|civique|postale|municipale))? (?:of (?:the |your )?|de la |du |de l'|des |de (?:votre )?|d')(.+)$/;
/** « The address where you lived on May 5, 1988 »; not « where you have lived since ». */
const LIVED_THERE = /\b(?:where|in which|at which|ou|a laquelle|dans laquelle) (?:you|vous) (?:lived|resided|stayed|were (?:living|residing|staying)|habitiez|viviez|residiez|demeuriez|logiez|avez (?:habite|vecu|reside|demeure|loge))\b(?! (?:since|depuis))|\b(?:address|adresse|residence|domicile)\b(?:(?!since|depuis).){0,40}\b(?:19\d\d|20[01]\d)\b/;
export const isOfAnotherTime = (title: string): boolean => LIVED_THERE.test(evened(title));
/** « What country do you plan to adopt from? », over « Country ». */
const WHICH_PLACE = /^(?:(?:in|to|from|dans|vers|de) )?(?:what|which|quel(?:le)?s?) (?:country|state|province|city|town|pays|etat|ville)\b(?!.*\b(?:live|living|reside|residing|residence|home|habitez|vivez|residez|demeurez|domicile)\b)/;
const HOME = /(?<!\b(?:nursing|funeral|group|foster|care|retirement|rest|convalescent) )\b(?:domicile|residence|maison|home|house|correspondance|messagerie|record)\b/;
/** A title over a town that is not where the person lives. */
export function isElsewhere(title: string): boolean {
  const words = asked(title);
  const of = ADDRESS_OF.exec(words)?.[1] ?? "";
  return PLACE_OF.test(words) || LIVED_THERE.test(words) || WHICH_PLACE.test(words) || ONE_MORE.test(words) || (!HOME.test(of) && !roleOf(of) && of.replace(ONESELF, " ").trim() !== "");
}
/** A town under « Place of birth », or under a place that is not the home. Null when the title says no such thing. */
function placed(asked: Asked, title: string): Asked | null {
  if (PLACES.test(asked.key) && ofBirth(title)) return { ...asked, key: `birth ${asked.key}` };
  const elsewhere = (PLACES.test(asked.key) && ANOTHER_PLACE.test(evened(title))) || (OF_A_PLACE.test(asked.key) && isElsewhere(title));
  return elsewhere ? { ...asked, key: `${polite(evened(title))} ${asked.key}`, known: false } : null;
}

/** « Home address (number and street) », « Street name and number »: the town has its own place, whatever stands beside it. */
export const isStreet = (label: string): boolean => /\b(?:street|rue)\b/.test(evened(label)) && /\b(?:number|no|numero)\b/.test(evened(label)) && !/\b(?:city|town|state|province|zip|postal|ville|municipalite|code)\b/.test(evened(label));
/** « Current mailing address », over a street and a town. */
export const isAddress = (title: string): boolean => /^(?:(?:u\.s\.|foreign|canadian) )?(?:current |permanent |present )?(?:mailing|physical|home|residential|postal|street) address(?:$| (?:or|and|outside|in|abroad)\b)|^adresse (?:postale|de correspondance|du domicile|de residence|actuelle|permanente|civique)(?:$| (?:ou|et|au|aux|hors|a l'etranger)\b)/.test(asked(title));

/** « Name on your card (if different) » */
const IF_ANOTHER = /\b(?:names?|noms?)\b.{0,90}\b(?:if|si)\b.{0,40}\bdifferent|\b(?:if|si)\b.{0,12}\b(?:names?|noms?)\b.{0,60}\bdifferent/;
/** « Other names used », « Autres noms »: what stands under it is not the name of today. */
export const isOtherName = (title: string): boolean => /^(?:(?:list )?(?:any |all )?(?:other|previous|former|additional) (?:legal |last |first |family |given )?names?\b|aliases\b|autres? (?:pre)?noms?\b|noms? (?:anterieurs?|precedents?)\b|anciens? noms?\b)|\b(?:names? at birth|birth names?|maiden names?|noms? (?:de|a la) naissance|noms? de jeune fille)$/.test(asked(title)) || IF_ANOTHER.test(evened(title));

/** « Contacts (other than a parent) »: nobody that the title names. */
const NOT_THEM = /\(?\b(?:other than|besides|autres? que|a part)\b[^)]*\)?/;
/** « (if other than the applicant) », once the applicant is taken out. */
const NOT_YOU = /\((?:if|si) (?:other than|autre que)(?: (?:the|le|la|l'))? *\)/;
/** « Uniform (examples: officer, driver) » */
const EXAMPLES = /\((?:examples?|e\.g|ex|such as|(?:par )?exemples?|comme)\b[^)]*\)/;
const OTHER_THAN = /\b(?:if|si)\b(?:(?!\b(?:you|vous)\b).){0,40}\b(?:other than|is not|autre que|n'est pas|different(?:e|es|s)? (?:from|than|du|de la|de l'|des))\b|\b(?:if not (?:you|the applicant)|si ce n'est pas (?:vous|le demandeur))\b/;
/** « About you (the tenant of the house) »: the tenant is you. */
export function alsoYours(title: string): string {
  const who = /\b(?:about you|sur vous|vous concernant) ?\(([^)]*)/.exec(evened(title))?.[1] ?? "";
  return roleOf(who) || who;
}

/** Whom a title inside the part on the writer may be about: « Name of your current spouse ». Not « Permission given to the dentist ». */
const THEIRS = /spouse|child|parent|mother|father|brother|sister|before/;
/** « Information about them » */
const ABOUT_THEM = /\babout (?:them|him|her|(?:this|that) person)\b|\bsur (?:elles?|lui|eux|cette personne)\b/;
/** « Mother's name », under « Spouse », and « Employer's phone », under « Father »: theirs, and not the writer's. */
/** « Your current marriage », over a name and a date of birth: of the other one. */
const OF_A_COUPLE = /\b(?:your|current|present|votre|actuel(?:le)?) (?:current |present |legal )?(?:marriage|mariage|civil union|union civile)\b/;
const OF_THINGS = /^(?:assets|studies|event|place|before)$/;
/** « Previous residence », « Past employment », and not « Names from previous marriages » nor « Previous visa ». */
export const wasAPlace = (title: string): boolean => title.split(/\. (?=\S)/).some((piece) => roleOf(piece) === "before" && /\b(?:address|adresse|resid|domicile|home|house|liv(?:e|ed|ing)\b|job|employ|emploi|work|occupation|school|ecole)/.test(evened(piece)));
const isOfTheirs = (role: string, titled: string): boolean => (/^(?:mother|father)$/.test(role) && /^(?:spouse|child\+relative)$/.test(titled)) || (role === "employer" && /^(?:spouse|mother|father)$/.test(titled));
export const NEVER_ASKS = /^(?:deceased|interpreter|lawyer|notary|doctor|landlord)$/;
/** « Name », under « Employer », is a company; « Position » is the person's. Under « Experience », both are of an earlier job. */
export const under = (named: Asked, title: string): Asked => {
  const asked = named.role && named.role === alsoYours(title) ? { ...named, role: "" } : named;
  // « School », as a title, is over its name and its address; as a label, it asks which one.
  // « About you (the tenant of the house) »: you.
  const besides = NOT_THEM.test(evened(title));
  const whom = roleOf(evened(title).replace(NOT_THEM, " ").replace(WHO_ASKS, " ").replace(OR_THE_WRITER, " ").replace(EXAMPLES, " ").replace(/(\b(?:about you|sur vous|vous concernant)\b[^(,]{0,20})(?:\(|, (?:the|le|la|l') ?).*$/, "$1")) || (/^(?:school|ecole)$/.test(polite(evened(title))) ? "school" : "");
  // « Owner (if other than the applicant) »; « Address (if different from the one above) » is still theirs.
  if ((!OF_A_PLACE.test(asked.key) || NOT_YOU.test(withoutSelf(title))) && !whom && !asked.role && (besides || OTHER_THAN.test(evened(title)))) return { ...asked, role: "someone else" };
  if (!whom && !asked.role && !asked.self && (!asked.yours || asked.broadly) && (waitsForName(title) || isOfAPerson(titledAs(title)) || ABOUT_THEM.test(evened(title)))) return { ...asked, role: "someone else" };
  const titled = whom || (OF_A_COUPLE.test(evened(title)) && /name$|^birth /.test(asked.key) ? "spouse" : "") || (/\byou(?:rs?|rself)?\b|\bvo(?:us|tre|s)\b/.test(evened(title)) ? "" : strangerIn(titledAs(title).replace(WHO_ASKS, " ")));
  if (/name$/.test(asked.key) && isOtherName(title)) return { ...asked, role: "alias" };
  const there = placed(asked, title);
  if (there) return { ...there, role: asked.role || titled };
  // « Petitioner's name », under « Decedent »: of the one who asks. Not « Applicant's name », under « Child » or « Second applicant ».
  if (asked.self && (titled === "employer" || (asked.yours && (!whom || NEVER_ASKS.test(whom))))) return asked;
  // « Your street », under « Previous address », and not under « Previous tax return »
  const past = titled !== "before" || !OF_A_PLACE.test(asked.key) || wasAPlace(title);
  if (asked.broadly && THEIRS.test(titled) && past) return { ...asked, yours: undefined, role: titled };
  if (asked.yours && titled === "before" && OF_A_PLACE.test(asked.key) && past) return { ...asked, role: titled };
  // « Applicant's email », under « Assets »: a title of things.
  if (asked.yours && OF_THINGS.test(titled) && isOfOneself(asked.key)) return asked;
  if (isOfTheirs(asked.role, titled)) return { ...asked, role: "someone else" };
  // « Your name », under « Parent », is the parent's; under « Your spouse » or « Your child », nobody knows.
  if (asked.yours && !asked.role && titled) return isOnlyWhom(title) || titled === "interpreter" || OTHER_THAN.test(evened(title)) ? { ...asked, role: /spouse|child/.test(titled) ? `you+${titled}` : titled } : asked;
  // « Phone », after « Employer » in the part of the mother's job, is of her employer. « Spouse. Name », under « Previous spouse »
  const role = asked.role && (titled === `${asked.role}+before` || (asked.role === "employer" && titled.endsWith("+employer"))) ? titled : asked.role || titled;
  if ((role === "school" && asked.key === "school") || (role === "company" && asked.key === "organization")) return { ...asked, role: "" };
  if (role !== "employer") return { ...asked, role };
  if (asked.key === "name" || asked.key === "organization") return { ...asked, key: "organization", role: "" };
  if (asked.key === "job") return { ...asked, role: "" };
  return { ...asked, role: titled === "before" ? "employer+before" : role };
};

/** « Mother », « Renseignements sur le père »: whom the next lines are about. Not « Name of the mother », which asks. */
export function isWhom(label: string): boolean {
  const words = titledAs(label);
  if (!roleOf(words) || words.length > 60) return false;
  const rest = withoutRole(words).replace(/^(?:current|present|actuel(?:le)?)$/, "");
  return !rest || !KEYS.some(([, form]) => form.test(rest) || form.test(words));
}

/** « Relationship to the child »: said of someone else, whom the lines before name. */
const RELATION = /^(?:relationship|relation|lien|lien de parente|parente)(?: (?:to|with|avec) [^\d#]{1,60})?$/;

const YOURS = /^(?:(?:please )?(?:enter|write|give|print|indicate|provide) |(?:veuillez )?(?:inscrire|inscrivez|indique[rz]|ecrire|entrez) |what(?:'s| is) |quel(?:le)? est )?(?:your|votre)\b/;

const THE_ONE_WHO_ASKS = /\b(?:applicant|petitioner|plaintiff|taxpayer|demandeu(?:r|se)|requerante?|contribuable)\b/;
/** « Claimant's name (if the claimant is not the veteran) », and not « (if other than the one above) ». */
const NOT_THE_WRITER = /\b(?:if|si)\b(?:(?!\b(?:you|vous)\b).){0,40}\b(?:other than|is not|autre que|n'est pas) (?!above|the (?:one|address|number)|ci-dessus|cel)/;
/** « (Only if the claimant is not the veteran) », under a heading. */
export const isNotTheWriter = (line: string): boolean => NOT_THE_WRITER.test(evened(line));
/** « Claimant's name (if other than the veteran) »: said of that field alone, and not of a part. */
export const isOnlyThere = (label: string): boolean => {
  const said = NOT_THE_WRITER.exec(evened(label));
  return !!said && !/[.:] \S/.test(evened(label).slice(said.index + said[0].length));
};

/** What a label asks for. Null when it says too little: « Date », « Other ». */
export function askedBy(label: string): Asked | null {
  const { own, about } = piecesOf(label);
  // « The patient (was admitted …) »: the start of a sentence of the page.
  if (/\(\s*$/.test(label) && /^(?:the|le|la|l')\b/.test(own)) return null;
  const found = askedIn(polite(own));
  const said = found && !found.role && (YOURS.test(own) || (found.self && THE_ONE_WHO_ASKS.test(own))) ? { ...found, yours: true as const } : found;
  // « Work phone. Poste. »: in French, also the job.
  if (said?.key === "job" && /^poste$/.test(own) && /\btel/.test(about)) return { key: "extension", known: false, role: "" };
  if (said && !said.role && !OF_A_PLACE.test(said.key) && NOT_THE_WRITER.test(evened(label))) return { ...said, role: "someone else" };
  // « Child 1. First name. », « New mailing address. City. »
  if (!said || said.role || !about) return said;
  const closest = about.split(". ").at(-1)!;
  if (/name$/.test(said.key) && isOtherName(closest)) return { ...said, role: "alias" };
  // « Information about you. Date of birth »
  if (isOwn(closest) && /\b(?:you|vous)\b/.test(closest)) return { ...said, yours: true, broadly: true };
  // « Your mailing address. Town »
  if (/^(?:your|votre)\b/.test(closest) && isAddress(closest) && OF_A_PLACE.test(said.key)) return { ...said, yours: true };
  if (THE_ONE_WHO_ASKS.test(closest) && !withoutSelf(closest).trim()) return { ...said, yours: true };
  const role = roleOf(about.replace(WHO_ASKS, " ")) || (WHO_ASKS.test(closest) ? "" : ownerIn(closest) || strangerIn(titledAs(closest))) || (isOfAPerson(closest) ? "someone else" : "");
  // « Applicant's file. Town »
  const whose = { ...said, role, ...(!role && withoutSelf(closest) !== closest ? { self: true as const } : {}) };
  return placed(whose, closest) ?? whose;
}

function askedIn(all: string): Asked | null {
  if (RELATION.test(all)) return { key: "relationship", known: true, role: "" };
  // « Student – specify », « Other, specify »: more on a box to tick.
  if (TICKED.test(all)) return null;
  const own = all.replace(ONESELF, " ").replace(/\s+/g, " ").replace(/^[ /]+/, "").trim();
  // « Member number » is a question of its own.
  const words = own !== all && (!own || KEYS.some(([, form]) => form.test(own))) ? own || "name" : all;
  const whole = KEYS.find(([, form]) => form.test(words))?.[0];
  // « Employer: Acme » is a company, « Employer's phone » is the phone of the employer.
  if (whole) return { key: whole, known: true, role: "", ...(words === all ? {} : { self: true as const }) };
  const role = roleOf(words);
  const rest = role ? withoutRole(words) : words;
  // « Reference 1 »
  if (role && !/[^\d#]/.test(rest)) return { key: "name", known: true, role };
  const key = KEYS.find(([, form]) => form.test(rest))?.[0];
  if (key) return under({ key, known: true, role }, "");
  // « Student number »: known by the same words only.
  if (role && VAGUE.test(rest)) return { key: words, known: false, role };
  if (!/[a-z]{2}/.test(rest) || VAGUE.test(rest) || rest.length > 80) return null;
  return { key: rest.replace(/s\b/g, ""), known: false, role };
}

/** « Nom », when « Prénom » is asked beside it, is the family name. */
export const isLastName = (key: string, label: string): boolean => key === "name" && /^(?:nom|name)$/.test(withoutRole(asked(label)));

/** « The child », « Identification of the child »: whom, and nothing more; not « Child 2 » nor « Other child ». */
const ABOUT = /\b(?:informations?|info|identification|identite|identity|renseignements|details|coordonnees|profile?|about|general|generaux|sur|of|de|du|the|la|le)\b|\b[dl]'/g;
export const isOnlyWhom = (title: string): boolean => roleOf(title) !== "" && !withoutRole(titledAs(title)).replace(ABOUT, " ").trim();

const PARTICIPANT = /\b(?:participante?s?|campers?|campeu(?:r|se)s?|players?|joueu(?:r|se)s?|athletes?)\b/g;
export const takesPart = (text: string): boolean => evened(text).search(PARTICIPANT) >= 0;
/** « Participant #1 »: a title, and nothing more. */
export const isParticipant = (title: string): boolean => takesPart(title) && !/[a-z]/.test(evened(title).replace(PARTICIPANT, " ").replace(ABOUT, " ").replace(/\b(?:no|number|numero)\b/, ""));

/** « Employee's information », and not « Employee's spouse »: of the one who fills in the form. */
export const withoutSelf = (title: string): string => evened(title).replace(ONESELF, " ");

const NUMBERED = /^(?:(?:section|part|partie) [a-z\d]{1,4}\b|[a-z\d]{1,3}[.)])[ .:–—-]*/;
/** « Volunteer », of « Section I - Volunteer's identification »: the one who fills in the form, and nothing more. */
function selfIn(title: string): string {
  const who = evened(title).replace(NUMBERED, "").replace(/\([^)]*\)?/g, " ").replace(/ (?:is|are|est|sont)\W*$/, "").replace(ABOUT, " ").replace(/'s\b|[^a-z']+/g, " ").trim();
  return withoutSelf(who) !== who && !withoutSelf(who).trim() ? who : "";
}
/** « A. Information about the applicant »; not « Participant », of whom there may be many. */
export const isSelf = (title: string): boolean => THE_ONE_WHO_ASKS.test(selfIn(title));
/** The applicant, and not the taxpayer: when a form has a part on each, the applicant is the one who writes. */
export const isApplicant = (title: string): boolean => isSelf(title) && !/taxpayer|contribuable/.test(selfIn(title));
/** « Section I - Volunteer's identification », and further on « Section 2. Volunteer information »: the same one. Not the applicant and the volunteer. */
export const isSameSelf = (one: string, other: string): boolean => selfIn(one) !== "" && selfIn(one) === selfIn(other);
/** « Applicant », of « Enter the applicant's email »: whom a name says that the form speaks to. */
export const whoAsks = (words: string): string => THE_ONE_WHO_ASKS.exec(words)?.[0] ?? "";

export const TO_YOU = /\b(?:you|your|yourself|votre|vos|vous|me|moi|personal|personnel(?:le)?s?)\b/;
/** « Your name », « Applicant information »: the form asks for the one who fills it in. */
export const ofTheWriter = (text: string): boolean => TO_YOU.test(evened(text)) || withoutSelf(text) !== evened(text);

/** « Contact details »: about the person again, after the others. */
export const isOwn = (title: string): boolean => /^(?:(?:my )?contact(?: (?:details|information|info))?|(?:information|details) about (?:you|yourself)(?:, the [a-z -]{3,40})?|(?:renseignements|informations) sur (?:votre identite|vous(?:[- ]meme)?)|(?:adresse du domicile|home address)(?: (?:et coordonnees|and contact (?:details|information)))?|(?:personal|general) (?:information|details|info)|about (?:me|you)|a propos de (?:moi|vous)|me|profile|coordonnees|(?:renseignements|informations) (?:personnel(?:le)?s|generaux|generales)|moi|profil|identification)$/.test(titledAs(title));

/** What only the person can put there: a name signed, a consent, what is declared. */
const PERSONAL = /\b(?:signature|sign(?:ed|ee?|ez|er)?(?: here| ici)?|initials?|initiales|paraphes?|i (?:hereby )?(?:agree|accept|consent|certify|declare|authori[sz]e|confirm|understand|acknowledge)|(?:hereby|solemnly) \w+|consent(?:ement|s)?|je (?:soussignee?|consens|certifie|declare|accepte|autorise|confirme|reconnais|comprends|m'engage)|j'(?:accepte|autorise|atteste|ai lu)|attestation|undersigned|soussignee?s?|sworn|assermentee?|password|mot de passe|pin)\b/;
/** « First name and initial », « Middle initial »: a letter of the name, and nothing to sign. */
const OF_A_NAME = /(?:names?|noms?)(?:\([a-z]\))?,? (?:and |et )?(?:middle )?initiale?s?(?:\([a-z]\))?|(?:middle|second) initials?/g;
export function isPersonal(text: string): boolean {
  return PERSONAL.test(evened(text).replace(OF_A_NAME, " ")) || /(?:^|\. )certification$/.test(piecesOf(text).about);
}

/** « Certification »: what stands under it is of who signs, a doctor maybe. */
export const isOfASigner = (title: string): boolean => /^(?:certification|attestation)$/.test(asked(title));

/** « For office use only »: nobody asked is to write there. */
export const isForOffice = (text: string): boolean => /\b(?:for [a-z' ]{2,30} use only|(?:for )?(?:office|internal|official|administrative|staff) use(?: only)?|reserve a (?:l'|la )?(?:administration|usage|bureau|direction|secretariat)|a l'usage (?:du bureau|de l'administration|interne|exclusif)|usage (?:interne|administratif|reserve))\b|^for (?:the )?[a-z']{2,20} use$/.test(evened(text));

/** « Last name, from section 1 »: the same answer once more, whatever part it stands in. */
export const isCopy = (label: string): boolean => /\b(?:from|de la) section \d/.test(evened(label));

export const isDate = (label: string): boolean => /^(?:date(?: (?:signed|de (?:la )?signature|du jour)|(?: \([^)]*\)))?|today'?s? date|le|date d'aujourd'hui)$/.test(asked(label));

/** « Part A » is not « Part B »; « 3. Your identity (continued) » is « 3. Your identity ». */
export const sameTitle = (a: string, b: string): boolean => polite(bare(a)) === polite(bare(b));

const PHONE = /^\+?[\d\s().\u2010-\u2015-]{7,24}(?:\s*(?:ext|x|poste|#)\.?\s*\d{1,6})?$/i;
const EMAIL = /^[\w.%+-]{1,64}@[a-z\d-]{1,63}(?:\.[a-z\d-]{1,63}){1,5}$/i;

/** Does a value look like what is asked? A phone is not an email, a name has no digit. */
export function fits(key: string, value: string): boolean {
  const digits = value.replace(/\D/g, "").length;
  switch (key) {
    case "phone": case "cell": case "home phone": case "work phone": return PHONE.test(value) && digits >= 7;
    case "email": return EMAIL.test(value);
    case "postal code": return isPostal(value);
    case "birth date": return digits >= 3 && value.length <= 40;
    case "name": case "first name": case "last name": case "city": case "province": case "country": return digits === 0 && value.length <= 80 && !/[@:;]/.test(value);
    default: return value.length <= 300;
  }
}
