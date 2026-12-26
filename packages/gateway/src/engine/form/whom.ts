import { fold } from "../language.js";

/** Whom a label or a title is about, in both languages. Two words of one line are the same person; two lines never are. */
const ROLES: ReadonlyArray<[string, RegExp]> = [
  ["emergency", /\b(?:in case of (?:an )?emergency|emergency(?: contact)?(?: person)?|(?:personne|contact)(?: a (?:joindre|contacter|prevenir|aviser))?(?: en cas)? d'urgence|(?:personne )?a (?:joindre|contacter|prevenir|aviser) en cas d'urgence|en cas d'urgence|urgence)\b/],
  ["mother", /\b(?:mother|mom|mere|maman)\b/],
  ["father", /\b(?:father|dad|pere|papa)\b/],
  ["guardian", /\b(?:(?:legal )?guardian|tut(?:eur|rice)(?: legale?)?)\b/],
  ["parent", /\bparents?\b/],
  ["adult", /\badulte?s?\b/],
  ["child", /\b(?:child(?:ren)?|kids?|daughter|(?:my|your|our) son|son(?=')|baby|infant|youths?|teen(?:ager)?s?|jeunes|(?:le|du|un) jeune|adolescente?s?|enfants?|bebe|fille|fils)\b/],
  ["student", /\b(?:student|pupil|patient|eleve|etudiante?|patiente)\b/],
  ["spouse", /\b(?:spouse|husband|wife|(?:common-law )?partner|conjointe?(?: de fait)?|epou(?:x|se)|mari|femme)\b/],
  ["doctor", /\b(?:(?:family )?doctor|physician|medecin(?: de famille)?)\b/],
  ["pediatrician", /\b(?:pediatrician|pediatre)\b/],
  ["dentist", /\b(?:dentist|dentiste)\b/],
  ["reference", /\b(?:references?|referee|repondante?)\b/],
  ["supervisor", /\b(?:supervisor|superviseure?|superieure?(?: immediate?)?)\b/],
  ["manager", /\b(?:manager|gestionnaire|gerante?)\b/],
  ["employer", /\b(?:employer|employeur|(?:current|present) (?:job|employment|position)|(?:emploi|poste) (?:actuel|occupe))\b/],
  ["landlord", /\b(?:landlord|lessor|proprietaire|locateur|bailleur)\b/],
  ["tenant", /\b(?:tenant|lessee|locataire|preneur)\b/],
  ["seller", /\b(?:seller|vendor|vendeu(?:r|se))\b/],
  ["buyer", /\b(?:buyer|purchaser|acheteu(?:r|se)|acquereur)\b/],
  ["witness", /\b(?:witness|temoin)\b/],
  ["teacher", /\b(?:teacher|enseignante?|professeure?)\b/],
  ["coach", /\b(?:coach|entraineure?)\b/],
  ["instructor", /\b(?:instructor|moniteur|monitrice)\b/],
  ["brother", /\b(?:brother|frere)\b/],
  ["sister", /\b(?:sister|soeur)\b/],
  ["grandmother", /\bgrand(?:mother|[- ]?mere)\b/],
  ["grandfather", /\bgrand(?:father|[- ]?pere)\b/],
  ["grandparent", /\bgrand-?parents?\b/],
  ["co-applicant", /\b(?:co-?applicant|codemandeu(?:r|se)|(?:second|other) applicant|autre demandeu(?:r|se))\b/],
  ["co-signer", /\b(?:co-?signer|cosignataire)\b/],
  ["beneficiary", /\b(?:beneficiary|beneficiaire)\b/],
  ["second contact", /\b(?:second contact|other person|autre personne)\b/],
  ["lawyer", /\b(?:lawyer|attorney|avocate?)\b/],
  ["notary", /\b(?:notary|notaire)\b/],
  ["insurer", /\b(?:insurer|(?<!social |health )insurance(?: (?:company|broker|agent))?(?! (?:card|number|no)\b)|assureur|(?:compagnie d')?assurances?(?![ -](?:sociale|maladie)))\b/],
  // Not a person: « Activity », « Billing address ».
  ["event", /\b(?:event|activity|activite|evenement|project|projet|course|cours|program(?:me)?|product|produit)\b/],
  ["company", /\b(?:about the (?:company|business|organi[sz]ation)|(?:company|business|organi[sz]ation) (?:information|details|profile)|(?:renseignements|informations) sur (?:l'(?:entreprise|organisme)|la (?:compagnie|societe)))\b/],
  ["place", /\b(?:property|premises|vehicle|immeuble|logement|lieux loues|vehicule)\b/],
  ["pet", /\b(?:animal|pet|dog|cat|chien(?:ne)?)\b/],
  ["delivery", /\b(?:delivery|shipping|ship to|livraison|expedition)\b/],
  ["billing", /\b(?:billing|bill to|invoice|payment|bank account|facturation|paiement|bancaires?)\b/],
  ["before", /\b(?:previous|former|past|experience|employment history|work history|precedente?s?|anterieure?s?|ancien(?:ne)?s?|(?:last|latest) (?:job|employment|position)|dernier (?:emploi|poste)|experiences?)\b/],
  ["new", /\b(?:new|nouvel(?:le)?s?|nouveaux?) (?:(?:mailing|home|postal|street|civic|permanent|legal|last|family|first|cell|work) )?(?:address|names?|(?:tele)?phone(?: numbers?)?|e-?mail|adresse(?: postale| du domicile)?|noms?(?: de famille)?|numeros?(?: de telephone)?|domicile|telephone)\b/],
  ["studies", /\b(?:education|formation|etudes|scolarite)\b/],
  ["contact", /\b(?:contact person|person to contact|personne[- ]ressource|personne a (?:joindre|contacter))\b/],
];

/** Others who have a phone and an address of their own. In « Daycare registration form » the word names the form, and nobody. */
const OTHERS: ReadonlyArray<[string, RegExp]> = [
  ["vet", /\b(?:vet|veterinarian|veterinaire)\b/],
  ["bank", /\b(?:bank|financial institution|banque|caisse|institution financiere)\b/],
  ["clinic", /\b(?:clinic|clinique)\b/],
  ["hospital", /\b(?:hospital|hopital)\b/],
  ["pharmacy", /\b(?:pharmac(?:y|ist)|pharmacien(?:ne)?|pharmacie)\b/],
  ["daycare", /\b(?:day ?care(?: centre| center)?|garderie|service de garde)\b/],
  ["contractor", /\b(?:contractor|entrepreneure?)\b/],
  ["supplier", /\b(?:supplier|fournisseur)\b/],
  ["broker", /\b(?:broker|courti(?:er|ere))\b/],
  ["babysitter", /\b(?:baby-?sitter|nanny|gardien(?:ne)?)\b/],
  ["caregiver", /\b(?:caregiver|proche aidante?)\b/],
  ["roommate", /\b(?:room-?mate|colocataire)\b/],
  ["friend", /\b(?:friend|amie?)\b/],
  ["neighbour", /\b(?:neighbou?r|voisine?)\b/],
  ["relative", /\b(?:relative|next of kin|plus proche parent)\b/],
  ["representative", /\b(?:agent|representative|representante?|mandataire)\b/],
  ["authorized", /\b(?:(?:persons?|people|adults?|individuals?) (?:who (?:are|is) )?authori[sz]ed|authori[sz]ed (?:persons?|people|adults?|individuals?|pick-?ups?)|personnes? (?:autorisees?|remunerees?|qui)|persons? who)\b/],
  ["interpreter", /\b(?:interpreter|interprete|translator|traduct(?:eur|rice)|preparer|preparateur)\b/],
  ["family", /\b(?:family members?|members? of (?:the|your) (?:family|household)|membres? de (?:la|votre) (?:famille|menage)|dependa?nts?|personnes? a charge)\b/],
  ["executor", /\b(?:executor|trustee|liquidat(?:eur|rice)|executeur)\b/],
  ["heir", /\b(?:heir|heritiere?)\b/],
  ["customer", /\b(?:customer|client|cliente)\b/],
  ["recipient", /\b(?:recipient|destinataire)\b/],
  ["sender", /\b(?:sender|expedit(?:eur|rice))\b/],
  ["donor", /\b(?:donor|donat(?:eur|rice))\b/],
  ["sponsor", /\b(?:sponsor|commanditaire)\b/],
  ["deceased", /\b(?:deceased|defunte?|personne decedee)\b/],
  ["principal", /\b(?:(?<!(?:telephone|numero|courriel|domicile|emploi) )principal(?! (?:(?:tele)?phone|address|residence|occupation|e-?mail))|direct(?:or|eur|rice))\b/],
  ["venue", /\b(?:venue|location|place of the|lieu de (?:l'|la ))\b/],
  // Each of these words is a role of its own.
  ["", /\b(?:accountant|comptable|provider|coordinator|coordonnat(?:eur|rice)|leader|head|chair(?:person)?|chef|president|presidente|secretary|secretaire|treasurer|tresori(?:er|ere)|owner|holder|titulaire|organi[sz]er|organisat(?:eur|rice)|therapist|therapeute|counsell?or|conseill(?:er|ere)|advis[eo]r|assistant|assistante|technician|technicien(?:ne)?|nurse|infirmi(?:er|ere)|specialist|specialiste|psychologist|psychologue|officer|worker|intervenante?|trainer|tutor|mentor|mentore|animat(?:eur|rice)|accompagnat(?:eur|rice)|chauffeur|professional|professionnel|responsable|responsible party|person in charge|personne responsable|guarantor|garante?|(?:other|autre) (?:driver|conduct(?:eur|rice)|parent))\b/],
];
const A_FORM = /\b(?:forms?|application|registration|request|enrolment|questionnaire|agreement|contract|formulaire|fiche|demande|inscription|adhesion|contrat|entente|bail)\b/;

export const evened = (text: string): string => fold(text.replace(/(?<![\p{L}\p{N}])[Nn][°ºo]\.?(?= )/gu, "no")).replace(/[«»"“”*#]/g, " ").replace(/\s+/g, " ").trim();

/** « Program registration form »: of whoever fills it in, not of the program. */
const A_REGISTRATION = /\b(?:registration|enrol?ment|application) form\b|\bformulaire d'(?:inscription|adhesion|admission)\b/;

/** About whom: « Mother's phone », « Personne à joindre en cas d'urgence ». Empty for the person the form is about. */
export function roleOf(text: string): string {
  const words = evened(text);
  const roles = [...ROLES, ...(A_FORM.test(words) ? [] : OTHERS)].flatMap(([role, form]) => {
    const said = form.exec(words);
    return said && !(role === "event" && A_REGISTRATION.test(words)) ? [role || said[0]] : [];
  });
  // « Person to contact in an emergency » is the emergency contact.
  return (roles.length > 1 ? roles.filter((role) => role !== "contact") : roles).slice(0, 3).join("+");
}

const SAID_OF = [...ROLES, ...OTHERS].map(([, form]) => new RegExp(`(?:\\b(?:of|for|de|du|pour|d'|a) ?(?:(?:the|your|my|la|le|l'|votre|mon|ma) ?)?)?${form.source}(?:'s?(?![a-z]))?`, "g"));
/** What a label asks, without the words that say of whom. */
export function withoutRole(label: string): string {
  const rest = SAID_OF.reduce((left, form) => left.replace(form, " "), label);
  return rest.replace(/^[\s/,&-]+|[\s/,&-]+$|\b(?:or|ou)\b|(?<= )\/(?= )/g, " ").replace(/\s+/g, " ").trim();
}

const words = (list: string): ReadonlySet<string> => new Set(list.split(" "));
/** What is said of a person, by the word that the label is about: the last one in English, « T-shirt size ». */
const ENGLISH = words("number numbers no code country id type kind category level grade date dates day days month year years time hours age duration start end arrival departure gender sex pronouns citizenship nationality race breed language languages status situation nickname alias hobby hobbies interest interests diet food restrictions medication medications condition conditions illness illnesses disease diseases health height weight size colour color availability salary wage wages income rent price cost fee fees amount total budget plan membership licence license permit passport skill skills experience diploma degree training education studies reason reasons purpose objective objectives goal goals notes note remarks comments instructions needs preference preferences question questions floor apartment apt suite room county neighbourhood neighborhood ext extension fax linkedin facebook instagram relationship relation initials shift option options choice quantity limitation limitations allergies signature title salutation badge username payment plate plates make model session sessions term semester");
/** The first one in French: « Motif de la demande ». */
const FRENCH = words("numero numeros no num nombre code pays periode type genre categorie niveau annee annees date dates jour jours mois heure heures age duree debut fin arrivee depart sexe pronoms citoyennete nationalite race langue langues etat statut situation civilite surnom alias loisir loisirs interet interets passe-temps regime aliments restrictions medicaments medication condition conditions maladie maladies sante probleme problemes taille poids grandeur pointure couleur couleurs disponibilite disponibilites salaire revenu revenus loyer prix cout frais montant budget paiement forfait abonnement permis licence passeport competence competences experience experiences diplome diplomes etudes scolarite raison raisons motif motifs but objectif objectifs remarque remarques note notes commentaire commentaires instructions besoin besoins preference preferences question questions etage appartement app chambre comte quartier secteur poste telecopieur lien relation parente initiales option options choix quantite limitation limitations allergies signature titre identifiant plaque marque modele matricule session sessions trimestre");
/** Only when they stand alone: a « Fire department » has a phone of its own. */
const ALONE = words("department section service services program programme class classe group groupe activity activite activities activites course courses cours project projet unit product produit region district departement logement chambre sport position job poste emploi");
/** « Desired program », « Programme demandé »: what the person asks for. */
const ASKED_FOR = /^(?:desired|preferred|requested|chosen|selected|available) | (?:desired|preferred|requested|chosen|selected|wanted|available|applied for|(?:souhait|demand|chois|prefer|desir|convoit)(?:e|i)e?s?|disponibles?)$/g;
const FRENCH_WORDS = /(?<![a-z])(?:de|du|des|la|le|les|au|aux|a|en|pour|sur|votre|vos|souhaitee?s?|demandee?s?|parlee?s?|preferee?s?|choisie?s?|maternelle|alimentaires?|permanent|scolaire|particuli(?:er|ere)s?|speciaux|speciales)(?![a-z])|(?<![a-z])[dl]'/;
const OF_ONESELF = /^country of .{3,30}$|^other (?:first|given|last|family) names?(?: used)?$|^(?:p\.?o\.?|post office) box$|^(?:case|boite) postale$|^rr$|^rural route$|^route rurale$|^region administrative$|^(?:other|autre) (?:city|province|ville)$|^(?:maiden|middle|preferred|birth|other|former|user) names?$|^(?:autres? )?(?:pre)?noms? (?:de jeune fille|de naissance|a la naissance|usuel|prefere|d'utilisateur)$|^autres? (?:pre)?noms?$|^middle initial$|^(?:country|province|city|town|pays|province|ville) (?:of birth|de naissance)$|^blood type$|^groupe sanguin$|^program(?:me)? of stud(?:y|ies)$|^programme d'etudes$/;
const HOW = /^(?:how|when|why|combien|quand|comment|pourquoi|depuis)\b/;
/** « From: ____ » and « Other: ____ » say little, and may be anyone. */
export const maySayWho = (label: string): boolean => /^(?:from|to|de|a|cc|others?|autres?)$/.test(evened(label).replace(/[\s:.]+$/, ""));
/** About the one before, though they name someone: « Relationship to the child », « Number of children », « Student number ». */
const AS_BEFORE = /^(?:relationship|relation|lien|parente|number of|nombre d)|^(?:vehicle|car) (?:make|model|year|colou?r|type|plate|make and model)$|^(?:marque|modele|annee|couleur|marque et modele) (?:du vehicule|de la voiture)$|^(?:student|patient|customer|client) (?:number|no|id|code)$|^(?:numero|no|code) (?:de |d')(?:etudiante?|eleve|patiente?|cliente?)$/;

/** « Session given by », « Plaque au nom de »: a name comes next, whatever stands before. */
const WAITS = /(?:^| )(?:by|with|for|of|to|par|avec|de|a|pour|chez)(?: (?:whom?|qui))?$/;
const TIE = /^(?:relationship|relation|lien|parente)\b/;

/** Is it said of the same person as the line before? « Health card » is, « Health provider » is not. When in doubt, no. */
export function ofTheSame(label: string, written = label): boolean {
  const said = evened(label).replace(/\([^)]{0,80}\)?/g, " ").replace(/^(?:for [a-z-]+ only|reserve aux [a-z-]+) /, "").replace(/[\s:;,.?!…_-]+$/, "").trim();
  const wanted = said.replace(ASKED_FOR, "");
  if (WAITS.test(wanted) && !TIE.test(said)) return false;
  if (AS_BEFORE.test(said) || OF_ONESELF.test(said)) return true;
  // « Education level », « Years of experience »: of these words, only some name others.
  const role = roleOf(said).split("+").some((one) => !/^(?:event|studies|before)?$/.test(one));
  if (role) return false;
  if ([said, wanted].some((one) => ALONE.has(one) || ENGLISH.has(one) || FRENCH.has(one)) || HOW.test(said)) return true;
  const french = FRENCH_WORDS.test(said) || /[àâçéèêëîïôùû]/i.test(written);
  const head = french ? /^(?:(?:votre|vos|la|le|les) |l')?([a-z'-]+)/.exec(said)?.[1] : / ?([a-z'-]+)$/.exec(said.replace(/ (?:of|for|to|in|on|at|with|by|from|per|spoken|requested|required)\b.*$/, ""))?.[1];
  return !!head && (french ? FRENCH : ENGLISH).has(head);
}
