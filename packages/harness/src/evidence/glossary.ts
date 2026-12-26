/** Office, safety and Québec words a small model gets wrong. A word with several senses needs a cue. */

export interface Entry {
  en: string[];
  fr: string[];
  /** Folded beginnings of words, either language: without one of them near, nothing is offered. */
  cues?: string[];
  /** Wrong for this sense, in the language written. */
  not?: { en?: string[]; fr?: string[] };
}

const plain = (rows: string): Entry[] => rows.trim().split("\n").map((row) => {
  const [en, fr, badFr, badEn] = row.split("|").map((side) => side.split(";").map((w) => w.trim()).filter(Boolean));
  return { en: en!, fr: fr!, ...(badFr?.length || badEn?.length ? { not: { ...(badFr?.length ? { fr: badFr } : {}), ...(badEn?.length ? { en: badEn } : {}) } } : {}) };
});

const FREIGHT = ["truck", "camion", "dock", "quai", "load", "charg", "decharg", "haul", "transport", "freight", "livr", "deliver", "park", "station", "warehouse", "entrepot", "hitch", "attel", "tir", "tow", "yard", "cour"];
const KEEP = ["product", "produit", "store", "conserv", "entrepos", "keep", "garde", "food", "aliment", "vaccin", "medic", "paint", "peinture", "label", "etiquet", "liquid", "°", "glue", "colle", "sample", "echantillon", "ship", "temperature", "dry", "sec", "refrigerat"];

export const GLOSSARY: Entry[] = [
  { en: ["trailer"], fr: ["remorque"], cues: FREIGHT, not: { en: ["tow truck", "tugboat", "tug", "vessel", "barge"], fr: ["bande-annonce", "caravane", "dépanneuse"] } },
  { en: ["semi-trailer"], fr: ["semi-remorque"] },
  { en: ["tow truck"], fr: ["dépanneuse", "remorqueuse"], not: { en: ["trailer"] } },
  { en: ["do not freeze"], fr: ["ne pas congeler"], not: { fr: ["ne pas refroidir", "ne gelez pas", "ne pas geler", "ne vous figez pas"], en: ["do not cool"] } },
  { en: ["freeze"], fr: ["congeler"], cues: KEEP, not: { fr: ["refroidir", "figer"] } },
  { en: ["keep frozen"], fr: ["garder congelé"], not: { fr: ["garder gelé"] } },
  { en: ["keep refrigerated"], fr: ["garder au réfrigérateur"] },
  { en: ["draft"], fr: ["ébauche"], cues: ["letter", "lettre", "report", "rapport", "document", "review", "text", "email", "courriel", "version", "policy"], not: { fr: ["courant d’air", "traite", "brouillard"] } },
  { en: ["loading dock"], fr: ["quai de chargement"], not: { fr: ["station d’accueil"] } },
  { en: ["shift"], fr: ["quart de travail"], cues: ["work", "employ", "staff", "night", "evening", "hour", "schedul", "team", "cover", "nurse"], not: { fr: ["décalage", "changement"] } },
  { en: ["shift"], fr: ["quart"], cues: ["travail", "nuit", "soir", "horaire", "equipe", "employe"], not: { en: ["quarter"] } },
  { en: ["leave"], fr: ["congé"], cues: ["sick", "parental", "unpaid", "annual", "maladie", "sans solde", "request for", "balance"], not: { fr: ["quitter", "départ"] } },
  { en: ["statement"], fr: ["relevé"], cues: ["bank", "account", "bancaire", "compte", "monthly", "card"], not: { fr: ["déclaration"] } },
  { en: ["balance"], fr: ["solde"], cues: ["pay", "due", "account", "invoice", "owing", "paiement", "facture", "compte"], not: { fr: ["équilibre"] } },
  { en: ["deposit"], fr: ["dépôt"], cues: ["refund", "pay", "$", "rembours", "vers", "rental", "location"], not: { fr: ["caution bancaire", "gisement"] } },
  { en: ["order"], fr: ["commande"], cues: ["deliver", "ship", "purchase", "item", "customer", "invoice", "place", "livr", "client", "achat"], not: { fr: ["ordre"] } },
  { en: ["figures"], fr: ["chiffres"], cues: ["sales", "budget", "financ", "quarter", "report", "vente", "revenu"], not: { fr: ["figures"] } },
  { en: ["benefits"], fr: ["avantages sociaux"], cues: ["employ", "insurance", "health", "dental", "pension", "salary"], not: { fr: ["bénéfices"] } },
  { en: ["minutes"], fr: ["procès-verbal"], cues: ["meeting", "adopt", "board", "assembl", "seance", "approve"], not: { fr: [] } },
  { en: ["chair"], fr: ["présidence"], cues: ["meeting", "board", "committee", "assembl", "conseil", "comite"], not: { fr: ["chaise"] } },
  { en: ["housing"], fr: ["logement"] },
  { en: ["rink"], fr: ["patinoire"] },
  { en: ["change room"], fr: ["vestiaire"] },
  { en: ["power outage"], fr: ["panne de courant"], not: { fr: ["panne de pouvoir"] } },
  { en: ["boil water advisory"], fr: ["avis d’ébullition de l’eau"] },
  { en: ["maintenance"], fr: ["entretien"], cues: ["building", "equipment", "elevator", "batiment", "equipement", "ascenseur", "vehicle", "vehicule"], not: { en: ["interview"] } },
  { en: ["interview"], fr: ["entrevue"], cues: ["candidat", "job", "hiring", "position", "poste", "embauche", "emploi"], not: { fr: ["interview"], en: ["maintenance"] } },
  ...plain(`
email|courriel|e-mail;mail|
weekend|fin de semaine|week-end|end of the week
parking lot;parking|stationnement|parking|
to-go order;takeout|commande pour emporter||
invoice|facture||bill of sale
purchase order|bon de commande||
packing slip|bordereau d’expédition||
quote;quotation|soumission|citation|submission
request for proposals|appel de propositions||
call for tenders|appel d’offres||
deadline|date limite|deadline|
follow-up|suivi|follow-up|
feedback|rétroaction;commentaires|feedback|
meeting|réunion|meeting|
agenda|ordre du jour|agenda|
voicemail|boîte vocale||
toll-free number|numéro sans frais||
extension number|numéro de poste||
fiscal year|exercice financier||
board of directors|conseil d’administration||
annual general meeting|assemblée générale annuelle||
human resources|ressources humaines||
payroll|paie||
pay stub|talon de paie||
statutory holiday;public holiday|jour férié||
overtime|heures supplémentaires|surtemps|
sick leave|congé de maladie||
job posting|offre d’emploi||
cover letter|lettre de présentation|lettre de couverture|
résumé|curriculum vitæ||
collective agreement|convention collective||
probation period;probationary period|période de probation||
occupational health and safety|santé et sécurité du travail||
hard hat|casque de sécurité||
safety boots;steel-toed boots|chaussures de sécurité||
safety glasses|lunettes de sécurité||
fire drill|exercice d’évacuation|exercice de feu|
emergency exit|sortie de secours||
first aid|premiers soins|premier aide|
first aid kit|trousse de premiers soins||
wet floor|plancher mouillé|sol humide|
out of order|hors service|hors d’ordre|
driver’s licence|permis de conduire|licence de conduire|
health insurance card|carte d’assurance maladie||
social insurance number|numéro d’assurance sociale||
sales tax|taxe de vente||
property tax|impôt foncier;taxes foncières||
city hall|hôtel de ville||
borough|arrondissement||
daycare|garderie||
elementary school|école primaire|école élémentaire|
high school|école secondaire|haute école;lycée|
snow removal|déneigement||
snowstorm|tempête de neige||
recycling bin|bac de récupération|poubelle de recyclage|
landlord|propriétaire;locateur||
tenant|locataire||
lease|bail||
rental agreement|contrat de location||
down payment|mise de fonds||
interest rate|taux d’intérêt||
credit card|carte de crédit||
direct deposit|dépôt direct||
debit card|carte de débit||
cash|argent comptant|cash|
refund|remboursement|refonte|
receipt|reçu||
warranty|garantie||
shipping|expédition;livraison||
tracking number|numéro de suivi||
backorder|rupture de stock||
warehouse|entrepôt||
forklift|chariot élévateur||
pallet|palette||
truckload|chargement complet||
spreadsheet|feuille de calcul;tableur||
slide deck|diaporama|deck|
password|mot de passe||
log in|se connecter|se loguer|
sign up|s’inscrire||
download|télécharger|downloader|
attachment|pièce jointe|attachement|
upcoming|à venir||
volunteer|bénévole|volontaire|
fundraiser|collecte de fonds||
stakeholders|parties prenantes||
non-profit organization|organisme sans but lucratif||
terms and conditions|modalités|termes et conditions|
effective date|date d’entrée en vigueur|date effective|
until further notice|jusqu’à nouvel ordre||
as soon as possible|dès que possible|aussitôt que possible|
business day;working day|jour ouvrable||
business hours;opening hours|heures d’ouverture|heures d’affaires|
bus stop|arrêt d’autobus||
seat belt|ceinture de sécurité||
smoke detector|avertisseur de fumée||
wheelchair ramp|rampe d’accès||
wheelchair accessible|accessible en fauteuil roulant||
best before|meilleur avant||
nurse practitioner|infirmière praticienne;infirmier praticien||
walk-in clinic|clinique sans rendez-vous||
appointment|rendez-vous||
`),
];

const MONTH = "january|february|march|april|may|june|july|august|september|october|november|december";
const COUNT = `(?<!(?:${MONTH}) )\\d{1,3}|half|few|several|some|many|more|extra|couple of|within|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|(?:twen|thir|for|fif|six|seven|eigh|nine)ty(?:-\\w+)?|hundred`;
const PAID = "sick|parental|unpaid|paid|annual|maternity|paternity|medical|family|bereavement|personal|take|takes|taking|took|taken|request|on|of|the|my|your|his|her|our|their";

/** « The last three minutes of the board », « several minutes to approve »: counted, and still a document. « Of the board meeting » is time. */
const IN_WRITING = String.raw`(?! (?:of (?:(?:the|our|your|this|that) )?(?:\w+ )?(?:board|committee|council|assembly)\b(?! (?:game|meeting|session)s?\b)|(?:adopted|approved|signed)\b|to (?:adopt|approve|sign|review)\b))`;

/** The same English letters with another sense, folded: the entry is not read there. « 25 minutes » are no « procès-verbal ». */
export const OTHER_SENSE: Readonly<Record<string, RegExp>> = {
  minutes: new RegExp(`(?<![a-z0-9])(?:${COUNT})[ -]minutes\\b${IN_WRITING}|\\bminutes (?:late|away|long|ago)\\b`, "g"),
  meeting: /\bmeeting (?:point|place|spot|up)\b|(?:\b(?:are|is|am|be|been|were|was)|'re|'m) (?:(?:still|all|also|now|not|only|just) )?meeting\b/g,
  order: /\bin order (?:to|that|for)\b/g,
  chair: /(?<!\b(?:committee|board|council|panel) )\bchairs\b(?! (?:of|(?:(?:are|were|will be) )?(?:elected|appointed|chosen))\b)/g,
  leave: new RegExp(`(?:\\b(?:please|will|can|could|must|should|may|not|don't|never|i|you|we|they)|'ll) leave\\b(?! with(?:out)? pay)|(?<!\\b(?:${PAID}) )\\bleave (?:the|an?|my|your|his|her|our|their|it|them|us|me|this|that|early|now)\\b`, "g"),
};
