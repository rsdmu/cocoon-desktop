import type { Both } from "../types.js";
import { ON_IT } from "./pasted.js";
import { countWords, fold, plain } from "./words.js";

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

const ANY = `(?:${NAMES}|english|french|anglais|francais)`;
/** « Is the letter in Spanish? », « the class is given in Spanish »: how a thing is, not what is wanted. */
const IS_IN = new RegExp(`(?:^(?:is|are|was|were) (?!there )[^.!?]*?|\\b(?:is|are|was|were|est|sont|etait|sera) (?:(?:not|only|also|all|written|given|held|taught|offered|pas|aussi|ecrite?s?|redigee?s?|donnee?s?|offerte?s?) )*)\\b(?:in|en) ${ANY}\\b`, "g");
const NAMED = new RegExp(`\\b(?:in|into|en) (?:(?:casual|short|formal|simple|plain) )?${ANY}\\b`, "g");

const WRITES = String.raw`(?:(?:re)?writ(?:e|ing)|translat(?:e|ing)|answer|reply|respond|put|say|draft|compose|do|redo|send|repeat|turn|type|(?:re)?ecri\w*|tradui\w*|repon\w*|met(?:s|tez|tre)|dis|dites|dire|redige\w*|refai\w*|envoie\w*|envoy\w*|repete\w*)`;
const WRITING = String.raw`(?:e-?mails?|letters?|notes?|messages?|texts?|versions?|translations?|reminders?|summary|post|poster|notice|courriels?|lettres?|mots?|textes?|traductions?|rappels?|resume|affiche|avis)`;
const SCHOOL = String.raw`(?:help|trouble|difficult(?:y|ies)|problems?|struggl\w+|class(?:es)?|courses?|lessons?|exams?|tests?|quiz|homework|assignments?|grades?|marks?|tutor\w*|teach(?:es|ing)?|taught|sings?|sang|speaks?|spoke|talks?|stud(?:y|ies|ying)|learn\w*|fail(?:s|ed|ing)?|passed|workshops?|movies?|films?|mass|` +
  String.raw`aide|mal|difficultes?|problemes?|cours|classes?|lecons?|examens?|controles?|devoirs?|dictees?|(?:sa|ses|ma|mes|leurs?|bonnes?|mauvaises?) notes?|retard|rattrapage|tutorat|enseigne\w*|parle\w*|etudie\w*|appren\w*|echoue\w*|ateliers?|messe|chant(?:e|ent)|` +
  String.raw`(?:is|are|was|were|am|be|gets?|very|really|so|not|est|sont|suis|es|tres|pas|assez|vraiment) (?:good|bad|better|strong|weak|fluent|behind|lost|bon(?:ne)?s?|mauvaise?s?|meilleure?s?|forte?s?|faibles?|nulle?s?))`;
/** « Help in », « the exam on Monday in », but not « the exam reminder in », « help me write in ». */
const OF_SCHOOL = new RegExp(String.raw`\b${SCHOOL}(?: (?!${WRITES}\b|${WRITING}\b)[\w'-]+){0,2} $`);
/** « Translate my homework in », « write to the tutor in », « talk to me in ». */
const DONE_TO_IT = new RegExp(String.raw`^(?:(?:e-?mail|make|prepare|create|fix|correct|corrige\w*|prepare\w*|fai(?:s|tes)|${WRITES})[ -](?:(?:to|a|au|aux|me|us|moi|nous) )?(?:(?:an?|the|my|our|this|these|some|une?|des|les?|la|mon|ma|mes|notre|ce|cet|cette|ces) |l')?(?:(?!(?:that|if|about|for|on|que|si|pour|sur|de)\b)[\w-]+ )?${SCHOOL}|speak|talk|parle[rz]?)\b(?: [\w-]+){0,2} $`);
const SAYS = new RegExp(String.raw`^(?:${WRITES}\b|(?:(?:an?|the|une?|la|le|l') ?)?(?:[\w-]+ ){0,2}${WRITING}\b|(?:how|comment)\b.*\b(?:say|dit|dire|write|ecri\w*)\b)`);
/** « …, in Spanish please. » */
const LAST = /^ *,? *(?:please|svp|s'il (?:te|vous) plait|thanks|merci)? *(?:[.!?\n]|$)/;

function ofTheWork(before: string, after: string): boolean {
  const start = Math.max(...[".", "!", "?", ";", ":", "\n"].map((mark) => before.lastIndexOf(mark))) + 1;
  const clause = before.slice(start).trimStart();
  const bare = `${plain(clause)} `.trimStart();
  if (!bare) return true;
  if (OF_SCHOOL.test(clause) && !DONE_TO_IT.test(bare)) return false;
  // After a colon or on a new line comes what is to be said, unless it speaks of the writing again.
  return !/[:\n]/.test(before.slice(0, start)) || SAYS.test(bare) || (/, *$/.test(clause) && LAST.test(after));
}

/** Without what was pasted: the lines under « summarize this email », and the middle of any long text. */
function saidByThePerson(request: string): string {
  const [head = "", ...lines] = request.split("\n").filter((line) => line.trim());
  const last = lines.at(-1) ?? "";
  if (ON_IT.test(plain(head)) && !/[.!?]\s*$/.test(head)) return /^(?:in|into|en|vers)\b/.test(plain(last)) ? `${head}\n${last}` : head;
  return lines.length > 1 && countWords(request) > 60 ? `${head}\n${last}` : request;
}

/** The request folded, without the languages it names for something else: a class, a difficulty, the state of a file. */
export function languagesOfTheWork(request: string): string {
  const text = fold(saidByThePerson(request)).trim().replace(ABOUT_A_PART, " ").replace(IS_IN, " ");
  return text.replace(NAMED, (found, ...rest) => {
    const at = rest.findIndex((part) => typeof part === "number");
    const index = rest[at] as number;
    return ofTheWork(text.slice(0, index), text.slice(index + found.length)) ? found : " ";
  });
}
