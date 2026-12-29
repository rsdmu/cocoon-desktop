import { fold } from "../language.js";

/** Whom a label or a title is about, in both languages. Two words of one line are the same person; two lines never are. */
const ROLES: ReadonlyArray<[string, RegExp]> = [
  ["emergency", /\b(?:in case of (?:an )?emergency|emergency(?: contact)?(?: person)?|(?:personne|contact)(?: a (?:joindre|contacter|prevenir|aviser))?(?: en cas)? d'urgence|(?:personne )?a (?:joindre|contacter|prevenir|aviser) en cas d'urgence|en cas d'urgence|urgence)\b/],
  ["mother", /\b(?:mother|mom|mere|maman)\b/],
  ["father", /\b(?:father|dad|pere|papa)\b/],
  ["guardian", /\b(?:(?:legal )?guardian|tut(?:eur|rice)(?: legale?)?)\b/],
  ["parent", /\bparents?\b/],
  ["adult", /\badulte?s?\b/],
  ["child", /\b(?:child(?:ren)?|kids?|daughter|(?:my|your|our) son|son(?=')|baby|infant|youths?|teen(?:ager)?s?|jeunes|(?:le|du|un) jeune|personnes? mineures?|(?:l'enfant|le|la|du) mineure?|(?:the|this|of) minor|minors|adolescente?s?|enfants?|bebe|fille|fils)\b/],
  ["student", /\b(?:student|pupil|eleve|etudiante?)\b/],
  ["patient", /\b(?:patiente?)\b/],
  ["spouse", /\b(?:spouse|spou|husband|wife|(?:common-law )?partner|conjointe?(?: de fait)?|epou(?:x|se)|mari)\b|\b(?:votre|sa|ma|la) femme\b/],
  ["doctor", /\b(?:(?:family )?doctor|physician|medecin(?: de famille)?)\b/],
  ["pediatrician", /\b(?:pediatrician|pediatre)\b/],
  ["dentist", /\b(?:dentist|dentiste)\b/],
  ["reference", /\b(?:references?|referee|repondante?)\b/],
  ["supervisor", /\b(?:supervisor|superviseure?|superieure?(?: immediate?)?)\b/],
  ["manager", /\b(?:manager|gestionnaire|gerante?)\b/],
  ["employer", /\b(?:employer(?! id)|employeur|(?:current|present) (?:job|employment|position)|(?:emploi|poste) (?:actuel|occupe))\b/],
  ["landlord", /\b(?:landlord|lessor|proprietaire|locateur|bailleur)\b/],
  ["tenant", /\b(?:tenant|lessee|locataire|preneur)\b/],
  ["seller", /\b(?:seller|vendor|vendeu(?:r|se))\b/],
  ["buyer", /\b(?:buyer|purchaser|acheteu(?:r|se)|acquereur)\b/],
  ["witness", /\b(?:witness|temoin)\b/],
  ["teacher", /\b(?:teacher|enseignante?|professeure?)\b/],
  ["coach", /\b(?:coach|entraineure?)\b/],
  ["instructor", /\b(?:instructor|moniteur|monitrice)\b/],
  ["brother", /\b(?:brother|frere)\b/],
  ["sibling", /\b(?:siblings?|fratrie)\b/],
  ["sister", /\b(?:sister|soeur)\b/],
  ["grandmother", /\bgrand(?:mother|[- ]?mere)\b/],
  ["grandfather", /\bgrand(?:father|[- ]?pere)\b/],
  ["grandparent", /\bgrand-?parents?\b/],
  ["co-applicant", /\b(?:co-?applicant|codemandeu(?:r|se)|(?:second|other|next|another|additional) (?:applicant|plaintiff|claimant)|(?:autre|deuxieme|second) (?:demandeu(?:r|se)|requerant)|(?:applicant|petitioner|plaintiff|claimant|taxpayer|demandeu(?:r|se)|requerante?|contribuable) ?(?:# ?|no\.? ?|number |numero )?[2-9]|(?:more than one|plus d'une?) (?:applicant|plaintiff|claimant|demandeu(?:r|se)|requerant))\b/],
  // « Person you want protection from »: the other side of a case in court.
  ["other side", /\b(?:respondent|defendant|(?:opposing|adverse) party|partie adverse|defende(?:ur|resse)|intimee?|(?:persons?|people|party) (?:from|against) whom|(?:persons?|people) (?:that )?you want .{0,40}\b(?:from|against)|personnes? (?:contre (?:qui|laquelle)|visee))\b/],
  ["co-signer", /\b(?:co-?signer|cosignataire)\b/],
  ["beneficiary", /\b(?:beneficiary|beneficiaire)\b/],
  ["second contact", /\b(?:second contact|other person|autre personne)\b/],
  ["lawyer", /\b(?:lawyer|attorney|avocate?)\b/],
  ["notary", /\b(?:notary|notaire)\b/],
  ["insurer", /\b(?:insurer|(?<!social |health )insurance(?: (?:company|broker|agent))?(?! (?:card|number|no)\b)|assureur|(?:compagnie d')?assurances?(?![ -](?:sociale|maladie)))\b/],
  // Not a person: « Activity », « Billing address ».
  ["event", /\b(?:event|activity|activite|evenement|project|projet|course|cours|program(?:me)?|product|produit)\b/],
  ["company", /\b(?:informations? pratiques?|practical information|(?:pour )?nous joindre|contact us|about (?:the|your) (?:company|business|organi[sz]ation)|(?:company|business|organi[sz]ation|association|agency|club|corporation)(?:'s)? (?:information|details|profile|contact)|(?:renseignements|informations|coordonnees|identification)(?: generale?s)? (?:sur |de |du |concernant )(?:l'|la |le |votre )?(?:entreprise|organisme|compagnie|societe|organisation|association|corporation|club))\b/],
  ["school", /^(?:(?:current|present|last|previous) )?school (?:information|details|\d{1,2})$|^ecole \d{1,2}$|^(?:renseignements|informations|coordonnees) (?:sur|de) (?:l'|la |votre )?(?:ecole|etablissement(?: scolaire)?)$/],
  ["place", /\b(?:property|rental unit|premises|vehicle|immeuble|logement|lieux loues|vehicule|travaux|chantier|(?:job|work|project|construction|building) site|(?:location|site) of (?:the )?(?:proposed )?(?:work|works|construction|installation|job))\b/],
  // « List the names of everyone who lives with you »: whoever fills it in is not on the list, or not alone.
  ["listed", /^(?:please )?(?:list|name) (?:the |all |any |each |every|below ).{0,60}\b(?:names?|one|body|persons?|people|members?|individuals?|occupants?|residents?|adults?|children|others)\b|^(?:liste (?:des|de tou(?:te)?s)|enumere[rz]|dresse[rz])\b|\b(?:everyone|everybody|(?:persons?|people|others?|individuals?) (?:who (?:also )?live|living|residing) (?:with|in|at)|(?:all|each|every|any)(?: of the)?(?: other)? (?:persons?|people|individuals?|occupants?|residents?|members?|adults?) (?:who|that|living|residing|in|of|over|aged)|(?:other|additional)(?: (?:household|family|protected|authorized))? (?:persons?|people|individuals?|occupants?|residents?|members?|adults?|names?(?= of))|(?:other|additional) (?:beneficiar(?:y|ies)|dependents?|heirs?|owners?|children)|occupants|(?:toutes les|chaque|les) (?:autres )?personnes? (?:qui|vivant|habitant|residant|agees?|de)|autres (?:personnes|occupants|residents|membres|adultes))\b/],
  // « Person who helps you with your request »: not the one who asks.
  ["authorized", /\b(?:third[ -]part(?:y|ies)|tierce (?:personne|partie)|tiers (?:autorise|mandate)|(?:persons?|people|adults?|individuals?) (?:who (?:are|is) )?authori[sz]ed|authori[sz]ed (?:persons?|people|adults?|individuals?|pick-?ups?)|persons? (?:with whom|(?:the |your )?[a-z]+ (?:lives?|resides?|stays?) with)|personnes? (?:avec|chez) qui|personnes? (?:autorisees?|remunerees?|qui)|persons? who|(?:from|to|with|against) whom|on whose behalf|au nom de qui)\b/],
  ["pet", /\b(?:animal|pet|dog|cat|chien(?:ne)?)\b/],
  ["delivery", /\b(?:delivery|shipping|ship to|livraison|expedition)\b/],
  ["billing", /\b(?:billing|bill to|invoice|payment|bank account|facturation|paiement|bancaires?)\b/],
  // « Prior residences », « every address excluding your current one », and not « No previous experience » nor « Prior service ».
  ["before", /(?<!\b(?:no|any|aucune?) )\b(?:(?:previous(?:employment)?|former|past)(?! (?:service|medical|health))|prior (?:[a-z-]+ ){0,2}?(?:residences?|address(?:es)?|homes?|jobs?|employ(?:ers?|ment)|occupations?|positions?|work|spouses?|marriages?|husbands?|wi(?:fe|ves)|partners?|(?:sur)?names?|schools?|landlords?|tenanc(?:y|ies)|cit(?:y|ies)|countr(?:y|ies)|owners?|insurers?)|(?:excluding|except(?: for)?|other than|sauf|autres? que|a l'exception de) (?:your |the |my |votre |l'|la |le )?(?:current|present|(?:adresse|residence|domicile) actuel(?:le)?)|experience|employment history|work history|ex[- ](?:husband|wife|spouse|partner|conjointe?|mari|femme|epoux|epouse)|precedente?s?|anterieure?s?|ancien(?:ne)?s?|(?:last|latest) (?:job|employment|position)|(?:last|derniere) (?:known )?(?:address|residence|adresse)|dernier (?:emploi|poste)|experiences?)\b/],
  ["new", /\b(?:new|nouvel(?:le)?s?|nouveaux?) (?:(?:mailing|home|postal|street|civic|permanent|legal|last|family|first|cell|work) )?(?:address|names?|(?:tele)?phone(?: numbers?)?|e-?mail|adresse(?: postale| du domicile)?|noms?(?: de famille)?|numeros?(?: de telephone)?|domicile|telephone)\b/],
  ["studies", /\b(?:education|formation|etudes|scolarite|schools? (?:you )?attended|etablissements? frequentes?)\b/],
  // « Personal assets », « Creditors »: under them stand banks and lenders.
  ["assets", /\b(?:business |personal |company )?(?:assets?|liabilit(?:y|ies)|debts?|creditors?|lien ?holders?|lenders?|actifs?|passifs?|dettes?|creanciers?|preteurs?)\b/],
  ["contact", /\b(?:(?:out[- ]of[- ](?:province|town|state|country|area)|alternat(?:iv)?e|secondary|additional|backup|other|another) contacts?|autres? contacts?|contacts? (?:secondaires?|supplementaires?|hors province)|contact person|person to contact|points? of contact|personne[- ]ressource|personne a (?:joindre|contacter))\b/],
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
  ["friend", /\b(?:friends?|amie?s?)\b/],
  ["neighbour", /\b(?:neighbou?rs?|voisine?s?)\b/],
  ["relative", /\b(?:relatives?|next of kin|plus proche parent)\b/],
  ["representative", /\b(?:agent|representative|representante?|mandataire)\b/],
  ["interpreter", /\b(?:interpreter|interprete|translator|traduct(?:eur|rice)|preparer|preparateur)\b|^paid$/],
  ["family", /\b(?:family members?|members? of (?:the|your) (?:family|household)|membres? de (?:la|votre) (?:famille|menage)|depend[ae]nts?|personnes? a charge)\b/],
  ["executor", /\b(?:executor|trustee|liquidat(?:eur|rice)|executeur)\b/],
  ["heir", /\b(?:heir|heritiere?)\b/],
  ["customer", /\b(?:customer|client|cliente)\b/],
  ["recipient", /\b(?:recipient|destinataire)\b/],
  ["sender", /\b(?:sender|expedit(?:eur|rice))\b/],
  ["donor", /\b(?:donor|donat(?:eur|rice))\b/],
  ["sponsor", /\b(?:sponsor|commanditaire)\b/],
  ["deceased", /\b(?:deceased|defunte?|personne decedee|(?:who|that) (?:has |have )?(?:died|passed away)|qui est decedee?|late (?:spouse|husband|wife|partner|father|mother|parent))\b/],
  ["principal", /\b(?:(?<!(?:telephone|numero|courriel|domicile|emploi) )principal(?! (?:(?:tele)?phone|address|residence|occupation|e-?mail))|direct(?:or|eur|rice))\b/],
  ["venue", /\b(?:venue|location|place of the|lieu de (?:l'|la ))\b/],
  // Each of these words is a role of its own.
  ["", /\b(?:accountant|comptable|provider|coordinator|coordonnat(?:eur|rice)|leader|head|chair(?:person)?|chef|president|presidente|secretary|secretaire|treasurer|tresori(?:er|ere)|owner|holder|titulaire|organi[sz]er|organisat(?:eur|rice)|therapist|therapeute|counsell?or|conseill(?:er|ere)|advis[eo]r|assistant|assistante|technician|technicien(?:ne)?|nurse|infirmi(?:er|ere)|specialist|specialiste|psychologist|psychologue|officer|worker|intervenante?|associee?s?|dirigeante?s?|actionnaires?|trainer|tutor|mentor|mentore|animat(?:eur|rice)|accompagnat(?:eur|rice)|chauffeur|professional|professionnel|responsable|responsible party|person in charge|personne responsable|guarantor|garante?|(?:other|autre) (?:driver|conduct(?:eur|rice)|parent))\b/],
];
const A_FORM = /\b(?:forms?|application|registration|request|enrolment|questionnaire|agreement|contract|formulaire|fiche|demande|inscription|adhesion|contrat|entente|bail)\b/;

export const evened = (text: string): string => fold(text.replace(/(?<![\p{L}\p{N}])[Nn][°ºo]\.?(?= )/gu, "no")).replace(/[«»"“”*#]/g, " ").replace(/\s+/g, " ").trim();

/** « Program registration form », « Payment plan request »: of whoever fills it in, not of the program nor of who is billed. */
const A_REQUEST = /\b(?:registration|enrol?ment|application) form\b|\bformulaire d'(?:inscription|adhesion|admission)\b|\bpayment (?:plan|agreement|arrangement)\b|\b(?:entente|plan|modalites) de paiement\b/;

/** « Did you or your spouse … », « About you and your family »: of both, and so of nobody in particular. */
const OF_BOTH = /\b(?:you|yourself|vous(?:[- ]meme)?) ?(?:and|or|et|ou|and\/or|et\/ou|\/|&) ?(?:your|votre|vos)\b/;

/** About whom: « Mother's phone », « Personne à joindre en cas d'urgence ». Empty for the person the form is about. */
export function roleOf(text: string): string {
  const words = evened(text);
  if (OF_BOTH.test(words)) return "";
  const roles = [...ROLES, ...(A_FORM.test(words) ? [] : OTHERS)].flatMap(([role, form]) => {
    const said = form.exec(words);
    return said && !(/^(?:event|billing)$/.test(role) && A_REQUEST.test(words)) ? [role || said[0]] : [];
  });
  // « Person to contact in an emergency » is the emergency contact.
  return (roles.length > 1 ? roles.filter((role) => role !== "contact") : roles).slice(0, 3).join("+");
}

const SAID_OF = [...ROLES, ...OTHERS].map(([, form]) => new RegExp(`(?:\\b(?:of|for|de|du|pour|d'|a) ?(?:(?:the|your|my|la|le|l'|votre|mon|ma) ?)?)?(?:${form.source})(?:'s?(?![a-z]))?`, "g"));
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
const OF_ONESELF = /^other (?:first|given|last|family) names?(?: used)?$|^(?:p\.?o\.?|post office) box$|^(?:case|boite) postale$|^rr$|^rural route$|^route rurale$|^region administrative$|^(?:other|autre) (?:city|province|ville)$|^(?:maiden|middle|preferred|birth|other|former|user) names?$|^(?:autres? )?(?:pre)?noms? (?:de jeune fille|de naissance|a la naissance|usuel|prefere|d'utilisateur)$|^autres? (?:pre)?noms?$|^middle initial$|^(?:country|province|city|town|pays|province|ville) (?:of birth|de naissance)$|^blood type$|^groupe sanguin$|^program(?:me)? of stud(?:y|ies)$|^programme d'etudes$/;
const HOW = /^(?:how|when|why|combien|quand|comment|pourquoi|depuis)\b/;
/** « From: ____ » and « Other: ____ » say little, and may be anyone. */
export const maySayWho = (label: string): boolean => /^(?:from|to|de|a|cc|others?|autres?)$/.test(evened(label).replace(/[\s:.]+$/, ""));
/** About the one before, though they name someone: « Relationship to the child », « Number of children », « Student number ». */
const AS_BEFORE = /^(?:relationship|relation|lien|parente|number of|nombre d)|^(?:vehicle|car) (?:make|model|year|colou?r|type|plate|make and model)$|^(?:marque|modele|annee|couleur|marque et modele) (?:du vehicule|de la voiture)$|^(?:student|patient|customer|client|employer|taxpayer) (?:id(?:entification)? )?(?:number|no|id|code)$|^(?:numero|no|code) (?:de |d')(?:identification (?:de |d'|de l'))?(?:etudiante?|eleve|patiente?|cliente?|employeur)$/;

/** « Session given by », « Plaque au nom de »: a name comes next, whatever stands before. */
const WAITS = /(?:^|(?<=[a-z)]) )(?:by|with|for|of|to|par|avec|de|a|pour|chez)(?: (?:whom?|qui))?$/;
const TIE = /^(?:relationship|relation|lien|parente)\b/;
/** « Walker », « plumber », « promeneur », « club »: who does something, or where one goes. */
const SOMEONE = /[a-z]{2}(?:er|or|ist|ian|ician|man|woman|mate|sitter|ee|eur|euse|rice|ier|iere|iste|ien|ienne|aire)s?$/;
const SOME = words("aunt uncle cousin niece nephew girlfriend boyfriend fiance fiancee ex boss nanny barber cook guide pilot pal groomer tante oncle cousine neveu patron patronne guide pilote ami amie church parish temple mosque gym shop store school college university ecole universite cegep service garage restaurant union firm committee council society association foundation club team troupe troop camp library organization organisation authority ministry department agency office lodge company eglise paroisse mosquee magasin syndicat cabinet comite conseil societe fondation equipe bibliotheque autorite ministere agence bureau organisme commerce etablissement centre center assistant consultant");
/** They end like them, and are things. */
const THINGS = words("number order letter paper folder computer color floor door motor sector power weather other gender quarter chapter corner shelter flyer sticker water summer winter dinner server printer poster counter transfer register banner error favor cancer fever identifier either after under over member fee degree further trailer tower river border letter header footer mother father manner matter offer answer paper prior minor major per waiver disclaimer newsletter cover order tender career sewer boiler shelter disaster behavior behaviour labor senior junior exterior interior particulier indoor outdoor checklist meter compteur enter prefer offer consider remember register discover character list waitlist wishlist canadian indian couleur valeur heure heures hauteur longueur largeur grosseur secteur moteur ordinateur douleur erreur grandeur profondeur dossier courrier quartier papier panier calendrier premier dernier cahier metier atelier escalier lien bien ancien entretien soutien quotidien horaire salaire formulaire commentaire questionnaire itineraire inventaire honoraire anniversaire anterieur interieur exterieur grant plant warrant covenant montant courant suivant important existant restant instant constant relevant significant vacant croissant pendant concernant provenant permettant portant touchant superieur inferieur ulterieur majeur mineur facteur vapeur supplementaire secondaire primaire complementaire obligatoire necessaire");
/** « Middle name », « Country name », « Nom de famille après le mariage », « In care of »: still of the same person, or of a thing. */
const NO_ONE = /\b(?:middle|second|initials?|other|former|previous|alias|country|state|province|city|town|street|road|user|file|document|product|brand|birth|marriage|passport|family|last|first|given|famille|jeune fille|naissance|mariage|rue|ville|pays|fichier|produit|marque|utilisateur|passeport|apparait|usuel|deuxieme|autres?|prenoms?|correspondance|domicile|residence|courriel|messagerie|jour|soir|bureau|maison|travail)\b/;
/** « Name of the first school »: the school, and not a first name. */
const WHICH = /^(?:first|second|third|last|previous|former|other|premiere?|deuxieme|autre) (?=[a-z]{3})/;
/** « Legal name of entity for whom the number is being requested »: the one that the form is about. */
const ASKED_BY = /\bfor whom (?:this|the) .{2,60} (?:is|are) (?:being )?(?:asked|requested|made|filed)\b|\bpour (?:qui|lequel|laquelle) .{2,60} (?:est|sont) (?:demandee?|faite?|presentee?)s?\b/;
export const CARE_OF = /\b(?:in )?care of\b|\bc\/o\b|\ba\/s\b|\baux (?:bons )?soins de\b/;

/** « A-number » is a number. */
export const isSomeone = (word: string, form = SOMEONE): boolean => form.test(word) && !THINGS.has(word.replace(/s$/, "").replace(/^.*-/, ""));
/** Fewer endings, for a title: « Travail communautaire » names nobody. */
const IN_TITLE = /[a-z]{3}(?:er|or|ist|ian|ant|eur|euse|trice|iste)s?$|^(?:designee|trustee|nominee|advisee|assignee|appointee|consignee|payee)s?$/;
/** They may be the one who fills in the form. */
const ONE_WHO_ASKS = words("applicant appellant appelant appelante requestor requester petitioner employe demanderesse candidat candidate membre widow widower person individual filer registrant claimant declarant postulant adherent requerant requerante etudiant occupant habitant volunteer user worker employee member citizen resident taxpayer payer subscriber traveler traveller passenger borrower driver renter newcomer veteran signer rider runner rower swimmer skater hiker camper player learner reader voter teenager retiree trainee performer singer dancer artist musician athlete participant nominee grantee officer owner holder benevole travailleur travailleuse utilisateur utilisatrice contribuable payeur emprunteur conducteur conductrice voyageur voyageuse stagiaire signataire titulaire locataire proprietaire joueur joueuse campeur campeuse coureur nageur musicien danseur chanteur artiste cycliste demandeur demandeuse beneficiaire destinataire");
const asks = (word: string): boolean => ONE_WHO_ASKS.has(word) || ONE_WHO_ASKS.has(word.replace(/s$/, ""));
/** « Section II: Claimant's identification » */
export const namesWhoAsks = (title: string): boolean => evened(title).split(/[^a-z-]+/).some(asks);
const ABOUT_THE = /(?:^|[.:–—-] ?|\d )(?:information|details|identity|renseignements|informations|identite|identification|coordonnees) (?:about|of|on|regarding|concerning|sur|de|du|des|concernant) ?(?:the |la |le |les |l')(.+)$/;
/** Only in a title: « Business that received the payment ». As a question, « Corporation » may be the applicant itself. */
const IN_TITLES = words("official decedent business enterprise corporation entity facility institution embassy consulate entreprise compagnie ambassade consulat");
/** What the one who fills in the form has or does: « Renseignements sur les comptes ». */
const OF_THE_WRITER = /\b(?:accounts?|comptes?|autorite|authority|household|menage|family|famille|stay|sejour|trip|voyage|visit|visite|move|demenagement|change|changement|marriage|mariage|home|residence|domicile|membership|participation)\b/;
/** « Other material advisors »: more of them, whoever fills in the form. */
const MORE_OF_THEM = /^(?:other|additional|autres) (?:[a-z-]+ ){0,2}?([a-z-]+s)\b/;
/** « Investors included in this request », « The builder and their family »: whoever it is stands before. */
const CLAUSE = /(?<=[a-z]{3}) (?:(?:[a-z]+ed )?(?:in|on|by|under|from|at|as|to|for|with|who|that)|(?:and|et) (?:their|his|her|leurs?|ses|sa|son))\b.*$/;
/** « Sewage system installer information », « E. Builder », « Renseignements sur l'installateur »: a title that names someone else. */
export function strangerIn(title: string): string {
  // « Information on the builder. Mailing address and contact information »: the closest heading that names someone.
  const headings = title.split(". ");
  if (headings.length > 1) return strangerIn(headings.findLast((one) => strangerIn(one) || namesWhoAsks(one)) ?? "");
  const more = MORE_OF_THEM.exec(title)?.[1] ?? "";
  if (isSomeone(more, IN_TITLE) || asks(more)) return more;
  const named = title.replace(/\b(?:informations?|info|identification|details|renseignements|coordonnees|name|nom|contact|(?:mailing |physical |street )?address|sur|of|the|la|le|les)\b|\b[dl]'/g, " ");
  const said = named.replace(/ (?:for|of|de|du|des|au|aux|who|that|which|where|with|qui|avec|chez)\b.*$/, "").trim().split(/[^a-z-]+/).filter(Boolean);
  const [first, last] = [said[0] ?? "", said.at(-1) ?? ""];
  // « Information about the certifying official »: whoever it is, the form says « the », and not « your ».
  const about = ABOUT_THE.exec(title)?.[1]?.replace(/ (?:for|of|who|whom|de|du|des|qui|to|in|on|with|from)\b.*$/, "") ?? "";
  if (about && !OF_THE_WRITER.test(about) && !A_FORM.test(about) && !about.split(/[^a-z-]+/).some(asks)) return about;
  const names = (word: string): boolean => isSomeone(word, IN_TITLE) || SOME.has(word) || IN_TITLES.has(word);
  const head = /([a-z-]+)$/.exec(named.replace(CLAUSE, "").trim())?.[1] ?? "";
  const one = names(last) ? last : (FRENCH_WORDS.test(title) || /(?:eur|euse|trice)s?$/.test(first)) && names(first) ? first : isSomeone(head, IN_TITLE) ? head : "";
  return asks(one) ? "" : one;
}

/** « Where did the immigrant live? », « Où habitait le locataire ? »: of whom a question speaks. */
const SPOKEN_OF = new RegExp(
  String.raw`\b(?:did|does|do|is|was|were|has|had|have|will|can|could) (?:the|this|that) ([a-z-]+(?: [a-z-]+)?) (?:(?:also|ever|currently|now|last|first) )*(?:live|living|lived|reside|residing|resided|stay|staying|work|working|worked|move|enter|arrive|born)\b` +
    String.raw`|\b(?:ou|quand|depuis quand) (?:est-ce que? )?(?:(?:habite|habitait|vit|vivait|reside|residait|demeure|demeurait|travaille|travaillait) (?:le|la|l'|ce|cet|cette) ?([a-z-]+)|(?:le|la|l'|ce|cet|cette) ?([a-z-]+) (?:a-t-|habit|viv|vit\b|resid|demeur|travaill|a (?:habite|vecu|reside|demeure|travaille)\b))`,
);

/** « Dog walker's file », « If yes, give the name of the dog walker »: the dog walker. Not « Member's file », of who may fill in the form, nor « Country's name ». */
export function ownerIn(said: string): string {
  const spoken = SPOKEN_OF.exec(said)?.slice(1).find(Boolean);
  if (spoken) return spoken.split(" ").some(asks) ? "" : spoken;
  const [, whose = "", named = ""] = /^(.*?[a-z])(?:'s|(?<=s)') [a-z]|\b(?:names?|noms?) (?:of|for|de|du|des|d') ?(?:(?:the|your|la|le|votre) |l')?(.+)$/.exec(said) ?? [];
  const who = whose || named;
  return NO_ONE.test(who.replace(WHICH, "")) || (whose ? [whose.split(" ").at(-1)!] : named.split(" ")).some((word) => ONE_WHO_ASKS.has(word)) ? "" : who;
}
/** « Regarding the care of »: a name comes next, and it is not said whose. « Application for a certificate of » goes on under it. */
export const waitsForName = (title: string): boolean => !A_FORM.test(evened(title)) && /(?:^| )(?:by|with|for|of|par|avec|de|pour|chez)$|^(?:(?:part|section|partie) [a-z\d]{1,4}[.: ]+)?(?:continued|suite)\b/.test(evened(title).replace(/[\s:;,.?!…_-]+$/, ""));

/** Can a label of no known kind name someone, or a place that has a phone? « Dog walker » can, « P.O. box » cannot. */
export function mayName(label: string): boolean {
  const said = evened(label).replace(/\([^)]{0,80}\)?/g, " ").replace(/[\s:;,.?!…_-]+$/, "").replace(/\s+/g, " ").trim();
  if (CARE_OF.test(said) || ASKED_BY.test(said)) return false;
  if (WAITS.test(said) && !TIE.test(said)) return true;
  // « Dog walker's phone »
  if (/[a-z]'s [a-z]|[a-z]s' [a-z]/.test(said)) return ownerIn(said) !== "";
  const named = /^(?:(?:full |legal |mailing |street )?(?:names?|noms?|address|adresse|(?:tele)?phone(?: number)?|telephone)(?: complets?| postale)?) (?:of|for|de|du|des|d') ?(?:the |la |l'|le )?(.+)$/.exec(said)?.[1] ?? /^(.+) names?$/.exec(said)?.[1];
  if (named) return !NO_ONE.test(named.replace(WHICH, ""));
  const all = said.replace(/ (?:of|for|to|in|on|at|from|per|de|du|des|d'|a|au|pour)\b.*$/, "").split(/[^a-z-]+/).filter(Boolean);
  const [first, last] = [all[0] ?? "", all.at(-1) ?? ""];
  const someone = (word: string): boolean => SOME.has(word) || isSomeone(word);
  // The word that says what it is comes last in English, first in French.
  return all.length <= 4 && (someone(last) || SOME.has(first) || (someone(first) && (FRENCH_WORDS.test(said) || /[àâçéèêëîïôùû]/i.test(label))));
}

/** Is it said of the same person as the line before? « Health card » is, « Health provider » is not. When in doubt, no. */
export function ofTheSame(label: string, written = label): boolean {
  const said = evened(label).replace(/\([^)]{0,80}\)?/g, " ").replace(/[\s:;,.?!…_-]+$/, "").trim();
  const wanted = said.replace(ASKED_FOR, "");
  if (WAITS.test(wanted) && !TIE.test(said)) return false;
  if (AS_BEFORE.test(said) || OF_ONESELF.test(said)) return true;
  // « Education level », « Years of experience »: of these words, only some name others.
  const role = roleOf(said).split("+").some((one) => !/^(?:event|studies|before)?$/.test(one));
  if (role) return false;
  // « Department of the position »
  if ([said, wanted, said.replace(/ (?:of|for|de|du) (?:the |la |le |l')?(?:position|job|poste|emploi)$/, "")].some((one) => ALONE.has(one) || ENGLISH.has(one) || FRENCH.has(one)) || HOW.test(said)) return true;
  const french = FRENCH_WORDS.test(said) || /[àâçéèêëîïôùû]/i.test(written);
  const head = french ? /^(?:(?:votre|vos|la|le|les) |l')?([a-z'-]+)/.exec(said)?.[1] : / ?([a-z'-]+)$/.exec(said.replace(/ (?:of|for|to|in|on|at|with|by|from|per|spoken|requested|required)\b.*$/, ""))?.[1];
  return !!head && (french ? FRENCH : ENGLISH).has(head);
}
