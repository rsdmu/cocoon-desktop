import { fold } from "../engine/language.js";

/** What is private about someone: a line for each thing, in both languages. A line and a request speak of the same one, or do not. */
const THINGS: readonly RegExp[] = [
  /\b(?:sick|ill|illness|disease|surgery|hospitali[sz]\w*|malad\w*|operee?|health (?:problems?|issues?|condition)|(?:problemes?|ennuis?|etat) de sante|medical (?:leave|condition|problems?|file|record)|(?:conge|dossier|probleme|suivi) medical)\b/,
  /\b(?:cancer|chemo\w*|chimio\w*|tumou?r|tumeur)\b/, /\bdiabet\w*/, /\ballerg\w*/, /\b(?:hiv|vih|sida)\b/, /\b(?:disab\w*|handicap\w*|autis\w*)/,
  /\b(?:depress\w*|anxi\w*|burn-?out|bipolar|bipolaire|mental health|sante mentale)\b/, /\b(?:therap\w*|psychiatr\w*|psycholog\w*)/, /\bsuicid\w*/,
  /\b(?:pregnan\w*|enceinte|grossesse)\b/, /\b(?:miscarriage|fausse couche)\b/, /\b(?:abortion|avort\w*)\b/,
  /\b(?:addict\w*|alcoholi\w*|alcooli\w*|toxicoman\w*|rehab\w*|desintox\w*)/, /\b(?:abus(?:ed?|ive)|violence)\b/,
  /\b(?:gay|lesbian|lesbienne|homosexu\w*|bisexu\w*|trans|transgender|transgenre|sexual\w*)\b/,
  /\b(?:muslim|musulman\w*)\b/, /\b(?:christian|chretien\w*|catholi\w*|protestant\w*)\b/, /\b(?:jew|jewish|juif|juive)\b/, /\b(?:pray(?:s|ed|ing)?|prie|god|dieu|religious|religieu\w*|atheist|athee)\b/,
  /\b(?:go|goes|going|went|belongs?|attends?|vais|va|vont|allait|frequente)\b(?: \S+){0,3} (?:l')?(?:church|mosque|synagogue|temple|eglise|mosquee)\b(?! (?:hall|basement|kitchen|office|supper|sale))/,
  /\b(?:votes?|voted|voting) (?:for|against|pour|contre|liberal\w*|conservat\w*|ndp|npd)\b|\bpolitical (?:views?|opinions?)\b|\b(?:opinions?|idees) politiques\b/,
  /\bunion (?:member|rep|representative|delegate|steward)\b|\b(?:in|joined|joining|left) (?:the|a|his|her) union\b|\bsyndiquee?\b|\bdeleguee? syndicale?\b/,
  /\b(?:immigrants?|immigrated|immigrantee?s?|refugees?(?! (?:centre|center|shelter))|(?<!centre (?:pour|de|des) )refugiee?s?|undocumented|sans-papiers|deport\w*|immigration (?:status|file|papers)|(?:statut|dossier) d'immigration)\b/,
  /\b(?:criminal\w*|criminel\w*|arrested|prison|jail|casier judiciaire)\b/, /\b(?:debts?|dettes?|bankrupt\w*|faillite)\b/, /\bdivorc\w*/,
  /\b(?:laid off|fired|unemployed|licencie\w*|congedie\w*|chomage|(?:lost|perdu) (?:my|his|her|their|mon|son|leur) (?:job|emploi))\b/,
];
/** Private when it is said of someone, and as often the name of a place, of an event or of a thing: « the church hall », « the members vote on May 3 ». */
const PERHAPS = /\b(?:health|sante|medic\w*|medec\w*|religio\w*|church|mosque|synagogue|temple|eglise|mosquee|vote\w*|politic\w*|politique(?! d(?:e|u|es)\b| d')|syndi\w*|immigra\w*|arrest\w*|abus\w*|pri(?:er|ere)s?|pray\w*)\b/;

/** Kept when the person asks for it, and never offered. */
export function isPrivate(text: string): boolean {
  const said = fold(text);
  return PERHAPS.test(said) || THINGS.some((thing) => thing.test(said));
}

const PERSON = new RegExp(
  "\\b(?:i|me|my|he|she|him|his|her|je|j'|mon|ma|mes|il(?! y a\\b| faut\\b)|elle|lui)\\b" +
    // « If a child is sick, call the school »: any child, and nobody.
    "|(?<!\\b(?:an?|any|each|every|une?|tout|toute|chaque) )\\b(?:son|daughter|child|wife|husband|spouse|partner|mother|mom|mum|father|dad|sister|brother|parents|cousin|aunt|uncle|niece|nephew|grandmother|grandfather|friend|neighbou?r|roommate|colleague|coworker|boss|manager|supervisor|employee|assistant|client|customer|patient|student|tenant|landlord" +
    "|fils|fille|enfant|femme|mari|conjointe?|epoux|epouse|mere|maman|pere|papa|soeur|frere|cousine|tante|oncle|neveu|amie?|voisine?|coloc\\w*|collegue|patronn?e?|gestionnaire|superviseure?|employee?|adjointe?|cliente?|patiente?|eleve|etudiante?|locataire|proprietaire)\\b",
);
const NAME = /(?<=[^.!?\s] |['’(«])\p{Lu}[\p{L}'’-]+/gu;
const HAS = "(?:'s\\b| (?:\\S+ )?(?=(?:is|was|has|had|got|gets|lost|takes|needs|suffers|goes|went|votes|voted|joined|est|etait|a|avait|prend|souffre|va|fait|vote)\\b))";
/** « The centre on Oak Street is for refugees »: for whom it is there, and nobody by name. */
const FOR_ALL = "(?:for|pour) (?:(?:the|les|des|our|nos) )?(?:people|persons?|personnes?|visitors?|clients?|members?|refugees|diabetics|refugies|diabetiques)\\b";
/** « The cancer gala », « la journée de la santé mentale » */
const EVENT = "(?:gala|committee|comite|fund|fonds|foundation|fondation|association|parking|stationnement|week|semaine|day|journee|month|mois|research|recherche|policy|access|acces|entrance|entree|ramp|rampe)";

/** Whether a line says it of a person, by a word for one or by a name. A word that opens the line is a name when the request writes it as one. */
function isOfSomeone(line: string, thing: string, request: string): boolean {
  const said = fold(line);
  if (new RegExp(`${thing} ${EVENT}\\b|\\b${EVENT} (?:(?:for|of|on|pour|de|du|des|la|le|les|contre|sur|the) |(?:d|l)')*${thing}`).test(said)) return false;
  if (PERSON.test(said)) return true;
  const names = [...(line.match(NAME) ?? []), ...(request.match(NAME) ?? [])].map(fold).filter((name) => said.includes(name)).join("|");
  return names !== "" && new RegExp(`\\b(?:${names})${HAS}(?:(?! ${FOR_ALL}).)*${thing}|${thing} (?:of |de |d')(?:${names})\\b`).test(said);
}

/** What a line says that is private about someone, and that a request does not speak of. */
export function privateBeside(line: string, request: string): string[] {
  const [said, asked] = [fold(line), fold(request)];
  return THINGS.flatMap((thing) => {
    const [found] = thing.exec(said) ?? [];
    return found && !thing.test(asked) && isOfSomeone(line, found, request) ? [found] : [];
  });
}
