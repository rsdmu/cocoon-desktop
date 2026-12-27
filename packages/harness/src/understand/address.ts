import type { Task, TaskKind } from "../types.js";
import { sentencesOf } from "./demands.js";
import { fold, plain, unaccented } from "./words.js";

/**
 * « Tu » or « vous », decided by code: what the request says, then the text to change, then who will read it. Everybody
 * else is « vous ».
 */

const KIN =
  "(?:friend|buddy|pal|mom|mum|mother|dad|father|brother|sister|son|daughter|wife|husband|girlfriend|boyfriend|cousin|aunt|uncle|grand(?:ma|pa|mother|father|son|daughter)|niece|nephew|roommate|" +
  "amie?|copain|copine|chum|blonde|pote|mere|pere|maman|papa|frere|s(?:oe|œ)ur|fils|fille|mari|femme|cousine?|tante|oncle|grand-?(?:mere|pere|maman|papa)|niece|neveu|coloc(?:ataire)?)";
/** « My sister », « mon meilleur ami »: not « my son's teacher », not « my friend Omar's boss », not « my friends ». */
const MY_KIN = `(?:my|mon|ma) (?:(?:best|old|dear|little|big|older|younger|meilleure?|vieil(?:le)?|petite?|grande?|chere?) )?${KIN}(?![a-z'’-])(?! [\\w-]+['’]s )`;
/** « To Omar, my best friend »: who Omar is. « To Omar, my son is ill » says something else. */
const NAMED_FIRST = new RegExp(`\\bto [A-Z][A-Za-z'-]+, (?=${MY_KIN} ?(?:$|[.,:;!?]|(?:to|for|about|that|in|on|pour|que|qu'\\S*|sur|en|au)\\b))`, "g");
const VERB = "(?:write|send|draft|compose|reply|answer|respond|say|ecris|ecrivez|ecrire|envoie|envoyez|envoyer|redige[rz]?|reponds|repondez|repondre|dis|dites|dire|demande[rz]?|rappelle[rz]?|propose[rz]?|souhaite[rz]?|annonce[rz]?|explique[rz]?)";
const NOTE = "(?:text|message|note|card|invitation|wishes|mot|texto|carte|v(?:oe|œ)ux)";
/** « To the school that my sister… »: the first one named is the one who reads. */
const FEW = "(?:(?!(?:to|aux?|that|que|qu'\\S*)(?: |$))\\S+ ){0,7}?";
const TO_KIN = new RegExp(
  `^(?:help me (?:to )?|aide[rz]?[- ]moi a )?(?:${VERB} ${FEW}(?:to|a) |(?:${VERB} )?${FEW}${NOTE} (?:\\S+ ){0,2}?(?:to|a|for|pour) |` +
    `(?:tell|ask|remind|thank|invite|congratulate|wish|text|e-?mail|message|remercie[rz]?|invite[rz]?|previens|prevenez|avise[rz]?|felicite[rz]?) )${MY_KIN}`,
);
const HI_KIN = new RegExp(`^(?:hi|hello|hey|dear|salut|bonjour|coucou|allo|chere?) (?:(?:my|mon|ma) )?${KIN}(?![a-z'-])`);

const TU = /(?<![\w'-])(?:tu|toi|te|tes|ta)(?![\w'])|(?<![\w-])t'(?=[aeiouyh])/g;
const VOUS = /(?<![\w'-])(?:vous|votre|vos)(?![\w'])/g;

/** How a French text speaks to its reader; null when it does not say. */
function saidIn(text: string): Task["address"] | null {
  const words = fold(text);
  const [tu, vous] = [TU, VOUS].map((form) => words.match(form)?.length ?? 0) as [number, number];
  return tu === vous ? null : tu > vous ? "tu" : "vous";
}

const CHANGES: ReadonlySet<TaskKind> = new Set(["rewrite", "shorten", "simplify", "correct"]);

export function addressOf(request: string, kind: TaskKind, text: string, fallback: Task["address"]): Task["address"] {
  const asked = fold(request);
  if (/\b(?:vouvo[iy]\w*|(?:au|avec le|use|with) ?[«“"']? ?vous)\b/.test(asked)) return "vous";
  if (/\b(?:tuto[iy]\w*|(?:au|avec le|use|with) ?[«“"']? ?tu)\b/.test(asked)) return "tu";
  const said = CHANGES.has(kind) || kind === "reply" ? saidIn(text) : null;
  if (said) return said;
  // Read with its capitals first, for the names.
  const toKin = (sentence: string): boolean => TO_KIN.test(plain(unaccented(sentence.normalize("NFC").replace(/(?<!\p{L})à(?!\p{L})/giu, "to")).replace(NAMED_FIRST, "to ")));
  if (sentencesOf(request).some(toKin)) return "tu";
  return CHANGES.has(kind) || kind === "translate" ? (HI_KIN.test(fold(text).trim()) ? "tu" : fallback) : fallback;
}
