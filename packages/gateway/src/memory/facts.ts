import { fold, listOf } from "../engine/language.js";
import { lastingIn } from "./asked.js";
import { isPrivate } from "./private.js";
import { isSecret } from "./secrets.js";
import { isOnWriting } from "./ways.js";

/**
 * The few shapes of a sentence that Cocoon may keep by itself: a time that comes back for something harmless, who
 * somebody is, where one works, how to write. The whole sentence must fit; in doubt, nothing.
 */
export interface Fact {
  /** What it is about: « time:choir:is », « who:landlord ». Of one thing, one fact holds, unless there may be `several`. */
  about: string;
  /** What it says of it, in parts: « wednesday », « 19:00 ». */
  says: string[];
  several: boolean;
  /** « Choir is not on Wednesdays any more »: it only ends what was. */
  ends: boolean;
}

const MOST_WORDS = 14;

/** Things whose hours tell nothing of anybody. A mass, a clinic, a support group are not in it. */
const GROUP = "(?:choir|band|orchestra|book club|chess club|gardening club|film club|photo club|choir practice|band practice|rehearsals?|chorale|orchestre|club de lecture|club d'echecs|club photo|repetitions?|(?:pottery|cooking|drawing|painting|dance|guitar|piano|english|french|spanish|computer) (?:class|classes|lessons?|course)|cours d(?:e |')(?:poterie|cuisine|dessin|peinture|danse|guitare|piano|anglais|francais|espagnol|informatique)|(?:team|staff|board|committee|project|sales|weekly|monthly) meetings?|reunions? (?:d'equipe|du personnel|du conseil|du comite|de projet|hebdomadaires?|mensuelles?))";
const OPEN = "(?:office|shop|store|library|museum|market|bakery|post office|front desk|reception|showroom|warehouse|cafe|community garden|bureau|boutique|magasin|bibliotheque|musee|marche|boulangerie|bureau de poste|accueil|entrepot|jardin communautaire)";
const TIME = new RegExp(`^(?:(?:the|our|my|le|la|les|notre|nos|mon|ma|mes) |l')?(${GROUP}|${OPEN}) (is open|is closed|is|are|meets?|starts?|begins?|ends?|opens?|closes?|takes place|est ouverte?|est fermee?|est|sont|a lieu|ont lieu|se reunit|commence|commencent|finit|finissent|ouvre|ferme)\\b ?(.*)$`);
const ACTS: ReadonlyArray<readonly [RegExp, string]> = [[/^(?:opens?|ouvre)$/, "opens"], [/^(?:closes?|ferme)$/, "closes"], [/closed|fermee?/, "closed"], [/open|ouverte?/, "open"], [/^(?:ends?|finit|finissent)$/, "ends"], [/./, "is"]];

const DAYS = "monday tuesday wednesday thursday friday saturday sunday lundi mardi mercredi jeudi vendredi samedi dimanche".split(" ");
const OFTEN = new Set(["weekday", "weekdays", "weekend", "weekends"]);
const SMALL = new Set("on at from to and until between the every each , - – le les la tous toutes chaque a au de du des et entre jusqu'a".split(" "));
const HOUR = /^(?:(\d{1,2})(?::(\d{2}))?(am|pm|a\.m\.?|p\.m\.?)?|(\d{1,2})h(\d{2})?|(noon|midday|midi|midnight|minuit))$/;

function hourOf(word: string): string | null {
  const found = HOUR.exec(word);
  if (!found) return null;
  if (found[6]) return /midnight|minuit/.test(found[6]) ? "0:00" : "12:00";
  const hour = Number(found[1] ?? found[4]);
  if (hour > 24) return null;
  const half = found[3]?.[0];
  return `${half === "p" && hour < 12 ? hour + 12 : half === "a" && hour === 12 ? 0 : hour % 24}:${found[2] ?? found[5] ?? "00"}`;
}

/** « on Wednesdays at 7 pm », « le mercredi à 19 h »: its days and hours, when there is nothing else and it comes back. */
function timesIn(text: string, comesBack: boolean): string[] | null {
  const tokens = text.replace(/(\d) ?h ?(\d{2})\b/g, "$1h$2").replace(/(\d) h\b/g, "$1h").replace(/(\d) (am|pm|a\.m\.?|p\.m\.?)(?= |,|$)/g, "$1$2").replace(/,/g, " , ").split(/\s+/).filter(Boolean);
  const says: string[] = [];
  let often = comesBack;
  for (const [i, token] of tokens.entries()) {
    const day = DAYS.find((one) => token === one || token === `${one}s`);
    if (day) {
      // « Wednesday » is one day; « Wednesdays », « every Wednesday », « le mercredi » come back. « Le mercredi 14 » is a date.
      if (!token.endsWith("s") && !/^(?:every|each|chaque|le)$/.test(tokens[i - 1] ?? "") && !(says.length && /^(?:and|et|,)$/.test(tokens[i - 1] ?? "") && often)) return null;
      if (/^\d+$/.test(tokens[i + 1] ?? "")) return null;
      often = true;
      says.push(day);
      continue;
    }
    const hour = hourOf(token);
    if (OFTEN.has(token)) often = true;
    if (OFTEN.has(token) || hour) says.push(hour ?? token.replace(/s$/, ""));
    else if (!SMALL.has(token)) return null;
  }
  return often && says.length ? says.toSorted() : null;
}

/** One has one of these at a time; of the others, perhaps several. */
const ONE_OF = "landlord|landlady|boss|manager|supervisor|accountant|wife|husband|proprietaire|patronn?e?|gestionnaire|superviseure?|comptable|femme|mari|conjointe?";
const MANY_OF = "sister|brother|son|daughter|cousin|aunt|uncle|niece|nephew|neighbou?r|colleague|coworker|tenant|assistant|s(?:oe|œ)ur|frere|fils|fille|cousine?|tante|oncle|neveu|voisine?|collegue|locataire|adjointe?";
const WHO = new RegExp(`^(?:my|our|mon|ma|notre) (${ONE_OF}|${MANY_OF}) (?:is(?: called| named)?|est|s'appelle) (.+)$`);
const IS_WHO = new RegExp(`^(.+) (?:is|est) (?:my|our|mon|ma|notre) (${ONE_OF}|${MANY_OF})$`);
const NAME = /^\p{Lu}[\p{L}'’.-]*(?: (?:(?:de|du|des|la|le|van|von) )?\p{Lu}[\p{L}'’.-]*){0,3}$/u;
const WORK = /^(?:i|we|je|nous) (?:work|teach|volunteer|travaille|travaillons|enseigne|enseignons) (?:at|for|in|with|a|au|aux|chez|pour|dans) (?:(?:the|a|an|la|le|les|une?) |l')?(.+)$/;
const PLACE = /^(?:(?:public |town |city |municipal )?(?:library|school|town hall|city hall|museum|university|college|bakery|bookshop|restaurant|garden centre)|bibliotheque(?: municipale| publique)?|ecole|hotel de ville|mairie|musee|universite|cegep|boulangerie|librairie|restaurant|jardinerie)$/;

/** Not now, not sure, not for good, or not so: a part of the truth is no fact. */
const HALF = /\b(?:if|unless|maybe|perhaps|probably|might|may|would|could|should|hope|think|guess|wish|will|was|were|had|did|this|that|next|last|today|tonight|tomorrow|yesterday|now|currently|temporarily|except|but|only|starting|not|no|nobody|si|sauf|peut-etre|probablement|serait|pourrait|devrait|etait|ete|ce|cet|cette|ces|prochaine?|derniere?|aujourd'hui|demain|hier|maintenant|actuellement|temporaire\w*|mais|seulement|pas|aucune?|personne)\b|n't\b|\bqu'/;
const NO_MORE = /\b(?:any ?more|no longer)\b|\bn(?:e |')\S+ plus\b/;
/** Stricter than for what is asked: what opens, what is owed, who is away, and what is nobody's business. */
const NOBODYS =
  /\b(?:keys?|locks?|locked|unlock\w*|codes?|alarms?|alone|empty|away|vacations?|holidays?|owes?|debts?|loans?|salar(?:y|ies)|paid|court|judge|lawyers?|police|custody|probation|parole|recovery|support|therap\w*|treatments?|appointments?|dialysis|doctors?|clinics?|hospitals?|shelters?|nights?|mass|prayers?|worship|cles?|serrures?|alarmes?|seule?s?|vides?|absente?s?|vacances|conges?|dois|doit|dettes?|prets?|salaires?|payee?s?|tribuna(?:l|ux)|cour|juges?|avocate?s?|garde|soutien|traitements?|rendez-vous|dialyses?|medecins?|cliniques?|hopita(?:l|ux)|refuges?|nuits?|messes?|prieres?|culte)\b/;

const LEADS = /^(?:(?:by the way|fyi|for your information|for info|just so you know|so you know|(?:please )?note that|au fait|pour info(?:rmation)?|a noter|notez que|sache que|sachez que)[\s,:]+)+/;
/** The sentence as a line: without what introduces it, its capital put, its last point taken off. No other word moves. */
export function lineOf(sentence: string): string {
  const said = sentence.normalize("NFC").replace(/\s+/g, " ").trim();
  const folded = fold(said);
  const bare = said.slice(folded.length === said.length ? (LEADS.exec(folded)?.[0].length ?? 0) : 0).replace(/(?<!\b[ap]\.m)[.!\s]+$/i, "");
  return bare.charAt(0).toUpperCase() + bare.slice(1);
}

/** « is not on Wednesdays any more », « ne ferme plus à 16 h »: what was, said as it was. */
const asItWas = (said: string): string =>
  said.replace(/ (is|are) not /, " $1 ").replace(/\b(is|are) no longer\b/, "$1").replace(/\bno longer\b/, "").replace(/ ?\bany ?more\b/, "").replace(/\bn(?:e |')(\S+) plus\b/, "$1").replace(/\s+/g, " ").trim();

/** The fact of a line, whoever kept it; null when it has none of the shapes. */
export function factIn(line: string): Fact | null {
  const said = fold(line);
  if (line.split(" ").length > MOST_WORDS || said.length !== line.length || /[?;"«»“”()\n]|(?<!\d):|:(?!\d)/.test(line)) return null;
  if (isOnWriting(line)) return lastingIn(line) ? { about: `writing:${said}`, says: [], several: true, ends: false } : null;
  const ends = NO_MORE.test(said);
  const now = ends ? asItWas(said) : said;
  if (HALF.test(now)) return null;
  const [, thing, verb, when] = TIME.exec(now) ?? [];
  if (thing) {
    const act = ACTS.find(([way]) => way.test(verb!))![1];
    const says = timesIn(when!, /opens|closes/.test(act));
    return says && { about: `time:${thing.replace(/s$/, "")}:${act}`, says, several: /open$|closed/.test(act), ends };
  }
  /** As it was written, with its capitals. */
  const written = (part: string): string => line.slice(said.lastIndexOf(part), said.lastIndexOf(part) + part.length);
  const [who, name] = WHO.exec(now)?.slice(1) ?? IS_WHO.exec(now)?.slice(1).toReversed() ?? [];
  if (who && name) return NAME.test(written(name)) ? { about: `who:${who}`, says: [name], several: new RegExp(`^(?:${MANY_OF})$`).test(who), ends } : null;
  const place = WORK.exec(now)?.[1];
  return place && (PLACE.test(place) || NAME.test(written(place))) ? { about: "work", says: [place], several: false, ends } : null;
}

/** What may be kept without being asked. */
export const mayStayByItself = (line: string): boolean => factIn(line)?.ends === false && !isSecret(line) && !isPrivate(line) && !NOBODYS.test(fold(line));

/** « The office doesn't close at 4 any more »: does it take back what this line says, whatever its shape? Not « … this week ». */
export function takesBack(sentence: string, line: string, wordsOf: (text: string) => string[]): boolean {
  const said = fold(sentence);
  if (!/\b(?:not|no longer|any ?more|never|pas|plus|jamais)\b|n't\b/.test(said) || /\b(?:this|today|tonight|tomorrow|next|ce|cet|cette|aujourd'hui|demain|prochaine?)\b/.test(said)) return false;
  const now = new Set(wordsOf(sentence));
  const own = wordsOf(line);
  return own.length > 1 && own.every((word) => now.has(word));
}
