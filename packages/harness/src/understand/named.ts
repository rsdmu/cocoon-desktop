import type { Both } from "../types.js";
import { ON_IT } from "./pasted.js";
import { countWords, fold, ORDER, plain } from "./words.js";

const pairs = (list: string, rare: boolean) =>
  list.split(", ").map((pair) => pair.split("/")).map(([en, fr]) => ({ en: en!, fr: fr!, rare }));

/** The other languages a person may name. `rare`: no model that comes with Cocoon is known to write it well. */
export const OTHERS: Array<Both & { rare: boolean }> = [
  ...pairs("Spanish/espagnol, Portuguese/portugais, Italian/italien, German/allemand, Dutch/néerlandais, Swedish/suédois, Danish/danois, Norwegian/norvégien, Finnish/finnois, Polish/polonais, Czech/tchèque, Hungarian/hongrois, Romanian/roumain, Bulgarian/bulgare, Greek/grec, Russian/russe, Ukrainian/ukrainien, Turkish/turc, Arabic/arabe, Persian/persan, Farsi/farsi, Hebrew/hébreu, Hindi/hindi, Urdu/ourdou, Tamil/tamoul, Tagalog/tagalog, Vietnamese/vietnamien, Indonesian/indonésien, Thai/thaï, Simplified Chinese/chinois simplifié, Traditional Chinese/chinois traditionnel, Chinese/chinois, Mandarin/mandarin, Cantonese/cantonais, Japanese/japonais, Korean/coréen", false),
  ...pairs("Catalan/catalan, Basque/basque, Galician/galicien, Slovak/slovaque, Slovenian/slovène, Croatian/croate, Serbian/serbe, Bosnian/bosniaque, Albanian/albanais, Macedonian/macédonien, Lithuanian/lituanien, Latvian/letton, Estonian/estonien, Icelandic/islandais, Irish/irlandais, Welsh/gallois, Breton/breton, Yiddish/yiddish, Latin/latin, Esperanto/espéranto, Armenian/arménien, Georgian/géorgien, Kurdish/kurde, Pashto/pachto, Dari/dari, Punjabi/pendjabi, Bengali/bengali, Gujarati/gujarati, Nepali/népalais, Sinhala/cingalais, Malay/malais, Khmer/khmer, Lao/laotien, Burmese/birman, Mongolian/mongol, Tibetan/tibétain, Swahili/swahili, Somali/somali, Amharic/amharique, Tigrinya/tigrinya, Wolof/wolof, Lingala/lingala, Kinyarwanda/kinyarwanda, Malagasy/malgache, Yoruba/yoruba, Hausa/haoussa, Igbo/igbo, Kabyle/kabyle, Creole/créole, Inuktitut/inuktitut, Cree/cri, Innu/innu, Atikamekw/atikamekw, Mohawk/mohawk", true),
];
export const NAMES = `(${OTHERS.flatMap(({ en, fr }) => [fold(en), fold(fr)]).join("|")})`;

/** « Retain the trail name in French » is about one name, not about the answer. */
const ABOUT_A_PART = /\b(?:keep|retain|leave|garde\w*|conserve\w*|laisse\w*)\b[^.!?\n]*/g;

const HOME = /(?:english|french|anglais|francais)$/;
const ANY = `(?:${NAMES}|english|french|anglais|francais)`;
const NAMED = new RegExp(`\\b(?:in|into|to|en|vers l[e']) ?(?:(?:casual|short|formal|simple|plain) )?${ANY}\\b`, "g");

const WRITES = String.raw`(?:(?:re)?writ(?:e|ing)|answer|reply|respond|say|draft|compose|do|redo|send|repeat|type|e-?mail|text|(?:re)?ecri\w*|repon\w*|dis|dites|dire|redige\w*|refai\w*|envoie\w*|envoy\w*|repete\w*)`;
const WRITING = String.raw`(?:e-?mails?|letters?|notes?|messages?|texts?|versions?|translations?|reminders?|lists?|summary|post|poster|cards?|notice|sign|wish(?:es)?|courriels?|lettres?|mots?|textes?|traductions?|rappels?|listes?|resume|affiche|cartes?|voeux|avis)`;
/** « Translate … into », « put this in »: the language is the point of the verb, whatever stands between. */
const TURNS = /^(?:translat\w*|rewrite|turn|convert|put|tradui\w*|traduction|met(?:s|tez|tre))\b/;
const NOUN = String.raw`(?:(?:an?|the|some|une?|des|la|le|l') ?)?(?:[\w-]+ ){0,2}${WRITING}\b`;
/** « Write », « a note », « I need an email », and a few words such as « the same thing ». */
const ASKS = new RegExp(
  [
    ORDER.source,
    String.raw`^(?:${WRITES}|remind|invite|wish|speak|talk|parle|souhaite|rappelle|previens|avise|avertis)\b`,
    `^${NOUN}`,
    String.raw`^(?:i (?:need|want|would like)|i'd like|je veux|je voudrais|j'aimerais|il me faut|j'ai besoin d)\b.*\b(?:${WRITES}|${WRITING})\b`,
    String.raw`^(?:(?:\S+ )*(?:same|meme) (?:\S+ )?|(?!(?:i|he|she|we|they|you|it|my|his|her|our|je|il|elle|on|nous|vous|ils|elles|mon|ma|son|sa|ses)\b)(?:\S+ ){1,2})$`,
  ].join("|"),
);
const HOW_TO_SAY = /^(?:how|what|comment|is there|y a-t-il)\b.*\b(?:say|said|writ\w*|call|dit|dire|ecri\w*)\b|^what(?:'s| is) (?:\S+ ){1,4}$/;
const SAYS = new RegExp(String.raw`^(?:${WRITES}\b|${NOUN})`);
/** From these words on it is what to say, or how something else is: « that the guide is in », « a clerk fluent in ». */
const ELSE = /\s(?:that(?! *$)|about|on|regarding|concerning|which|who|whose|where|when|while|because|since|if|whether|saying|with(?! me\b)|is|are|was|were|be|been|has|have|had|i|he|she|they|we|only|fluent|available|sung|held|given|taught|offered|spoken|sur|concernant|propos|que|qui|dont|disant|quand|parce|car|si|est|sont|etait|sera|j'ai|avec(?! moi\b)|seulement|disponible|bilingue|donnee?s?|offerte?s?|enseignee?s?|chantee?s?|tenue?s?)\b/;
const LINKS = /\s(?:about|for|on|of|from|pour|sur|de|du|des|d')\b/;
const TO_WHOM = /\s(?:to|a l[a']|au|aux)\b/;
/** With a link before it: « a reminder for the exam in », but not « write a test in ». */
const OF_SCHOOL = /\b(?:help|trouble|difficult(?:y|ies)|struggl\w+|class(?:es)?|courses?|lessons?|exams?|tests?|quiz|homework|assignments?|degree|workshops?|concert|movies?|films?|mass|aide|difficultes?|cours|classes?|lecons?|examens?|devoirs?|diplome|ateliers?|messe|(?:is|are|was|very|so|not|est|suis|tres|pas) (?:good|bad|weak|strong|fluent|bon(?:ne)?s?|mauvaise?s?|nulle?s?|faibles?|forte?s?))(?: [\w'-]+){0,2} $/;
const THAT = /\s(?:that(?! *$)|saying|disant|que|qu')\b/;
/** « I want that… », « il faut que… »: the wish is about the work. */
const WISHES = /^(?:i (?:want|need|would like|think)|make sure|je veux|je voudrais|j'aimerais|il faut|assure\w*)\b/;
const WORK = String.raw`(?:it|this|that|them|everything|ca|cela|ceci|ce|tout|(?:(?:an?|the|this|that|my|our|une?|la|le|l'|ce|cet|cette|ces|mon|ma) ?)(?:[\w-]+ )?(?:${WRITING}|documents?|reports?|files?|contracts?|forms?|answers?|speech|memo|invitations?|rapports?|fichiers?|contrats?|formulaires?|reponses?|discours))`;
/** « It should be in », « my boss wants this in », « il me faut ce document en »: the thing named is the work itself. */
const OF_THE_WORK = new RegExp(
  String.raw`\b(?:${WORK}|il|elle) (?:(?:should|must|has to|have to|needs? to|ought to) be|(?:doit|doivent|devrait|devraient) etre|soit) $|` +
    String.raw`\b(?:needs?|wants?|would like|prefers?|have|get|give|veux|veut|voudrais|voudrait|aimerais|aimerait|faut|faudrait|besoin d[e']|prefere|donner|avoir) ?(?:me |us |nous )?${WORK} $`,
);
const AND_IN = new RegExp(`(?:in|en) ${ANY}(?:,| and| et| or| ou) $`);
/** « The note in Spanish is missing ». */
const IS_SAID_OF = /^ *(?:is|are|was|were|has|est|sont|etait)\b/;
/** « …, in Spanish please. » */
const LAST = /^ *,? *(?:please|svp|s'il (?:te|vous) plait|thanks|merci)? *(?:[.!?\n]|$)/;

interface Place { bare: string; clause: string; after: string; /** After a colon comes what is to be said. */ told: boolean; /** On a line of its own, maybe the same. */ under: boolean; /** « Write to Ana: the heat is off. It should be in … »: about the work again. */ ofTheWork: boolean }

function placeOf(text: string, index: number, length: number): Place {
  const before = text.slice(0, index);
  const start = Math.max(...[".", "!", "?", ";", ":", "\n"].map((mark) => before.lastIndexOf(mark))) + 1;
  const clause = before.slice(start).trimStart();
  const head = before.slice(0, start);
  // « In Spanish and in Greek »: the second goes with the first.
  const bare = `${plain(clause)} `.trimStart().replace(AND_IN, "");
  return { clause, bare, after: text.slice(index + length), told: /:(?!\d)/.test(head), under: /[^.!?\s]\s*\n/.test(head), ofTheWork: !/:\s*$/.test(head) && OF_THE_WORK.test(bare) && (!THAT.test(bare) || WISHES.test(bare)) };
}

const atTheEnd = ({ bare, clause, after }: Place): boolean => !bare || (/, *$/.test(clause) && LAST.test(after));

/** English and French: the one that is named is the one to write in, unless it is known to be about something else. */
function isHome(place: Place): boolean {
  const { bare, told, ofTheWork } = place;
  if (atTheEnd(place) || TURNS.test(bare) || HOW_TO_SAY.test(bare)) return true;
  if (OF_SCHOOL.test(bare) && (LINKS.test(bare) || !ASKS.test(bare))) return false;
  if (told && !SAYS.test(bare) && !ofTheWork) return false;
  return !THAT.test(bare) || WISHES.test(bare);
}

/** Any other language must belong to the writing. In doubt it does not: asking again costs less than a text one cannot read. */
function isAbroad(place: Place): boolean {
  const { bare, after, told, under, ofTheWork } = place;
  if (IS_SAID_OF.test(after)) return false;
  if (atTheEnd(place) || ofTheWork) return true;
  const asks = (part: string, order: RegExp) => TURNS.test(part) || ((HOW_TO_SAY.test(part) || (order.test(part) && !ELSE.test(part))) && !(OF_SCHOOL.test(part) && (LINKS.test(part) || TO_WHOM.test(part))));
  if (told || under) return asks(bare, SAYS);
  // « Read the note and answer in », « my aunt is ill, write to her in ».
  return asks(bare, ASKS) || asks(bare.split(/(?:,| and| et| then| puis) /).at(-1)!, ASKS);
}

/** « To polish my letter » is no language, « translate it to Polish » is. */
const withoutTheVerb = (request: string): string => (/\btranslat/i.test(request) ? request : request.replace(/\b[Tt]o polish\b/g, " "));

/** Without what was pasted: the lines under « summarize this email », and the middle of any long text. */
function saidByThePerson(request: string): string {
  const [head = "", ...lines] = request.split("\n").filter((line) => line.trim());
  const last = lines.at(-1) ?? "";
  if (ON_IT.test(plain(head)) && !/[.!?]\s*$/.test(head)) return /^(?:in|into|en|vers)\b/.test(plain(last)) ? `${head}\n${last}` : head;
  return lines.length > 1 && countWords(request) > 60 ? `${head}\n${last}` : request;
}

/** The request folded, without the languages it names for something else: a class, a difficulty, the state of a file. */
export function languagesOfTheWork(request: string): string {
  const text = fold(withoutTheVerb(saidByThePerson(request))).trim().replace(ABOUT_A_PART, " ");
  return text.replace(NAMED, (found, ...rest) => {
    const place = placeOf(text, rest.find((part) => typeof part === "number") as number, found.length);
    return (HOME.test(found) ? isHome(place) : isAbroad(place)) ? found : " ";
  });
}
