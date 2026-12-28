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
/** « The cancer gala », « la journée de la santé mentale »: said just after the thing, or just before. */
const EVENT = "(?:gala|committee|comite|fund|fonds|foundation|fondation|association|parking|stationnement|week|semaine|day|journee|month|mois|research|recherche|policy|access|acces|entrance|entree|ramp|rampe)";
const OF_AN_EVENT = [new RegExp(`^ ${EVENT}\\b`), new RegExp(`\\b${EVENT} (?:(?:for|of|on|pour|de|du|des|la|le|les|contre|sur|the) |(?:d|l)')*$`)] as const;

const CAPITAL = /\p{Lu}[\p{L}'’-]*\p{Ll}[\p{L}'’-]*/gu;
const OPENS = /(?:^|[.!?])\s*$/;
/** « on Oak Street », « à Laval »: where, and not who. */
const WHERE = /(?:^|\s)(?:[Ii]n|[Oo]n|[Aa]t|[Nn]ear|[Àà]|[Aa]u|[Ss]ur|rue)\s+(?:\p{Lu}[\p{L}'’-]*\s+)*$/u;
const WHEN = /^(?:(?:mon|tues|wednes|thurs|fri|satur|sun)days?|january|february|march|april|may|june|july|august|september|october|november|december)$/;

const nameOf = (word: string): string => fold(word).replace(/'s$/, "");
/** Every word opens a line with a capital: there it is a name when the request writes it as one. */
function hasName(line: string, request: string): boolean {
  const capitals = (text: string) => [...text.matchAll(CAPITAL)].map(({ 0: word, index }) => ({ name: nameOf(word), before: text.slice(0, index) }));
  const known = capitals(request).filter(({ before }) => !OPENS.test(before)).map(({ name }) => name);
  return capitals(line).some(({ name, before }) => (OPENS.test(before) ? known.includes(name) : !WHERE.test(before) && !WHEN.test(name)));
}

/** What a line says that is private about someone, by a word for a person or a name, and that a request does not speak of. In doubt, it is private. */
export function privateBeside(line: string, request: string): string[] {
  const [said, asked] = [fold(line), fold(request)];
  const found = THINGS.flatMap((thing) => {
    const one = thing.exec(said);
    return one && !thing.test(asked) && !OF_AN_EVENT[0].test(said.slice(one.index + one[0].length)) && !OF_AN_EVENT[1].test(said.slice(0, one.index)) ? [one[0]] : [];
  });
  return found.length && (PERSON.test(said) || hasName(line, request)) ? found : [];
}
