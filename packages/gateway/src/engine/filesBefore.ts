import { leaning, type LocalModel } from "@cocoon/harness";
import { LEAD, asksItsOwn, isOfWords } from "./asides.js";
import { clip, fold, listOf, stem, words } from "./language.js";
import { saidOf } from "./orders.js";

const set = (list: string): ReadonlySet<string> => new Set(list.split(" "));
/** Words that say which help is wanted, or name a part of any text: they do not tell what the request is about. */
const HELP = listOf(
  "the against one two three four five an and or is are was were be been am has have had do does did can could may might must should will would shall this that these those it its he she him her his they them their there we us our you your me my mine who whom whose what which when where why how much many if so then than but not no yes for from to into in on at by of with without about over under as up out off here now again also too just only please " +
  "le la les un une deux trois quatre cinq des du de et ou est sont etait ce cet cette ces ca cela ceci il elle ils elles on nous vous je tu me te se moi toi lui leur leurs mon ma mes ton ta tes son sa ses notre nos votre vos qui que quoi quel quelle quels quelles quand comment pourquoi ou combien si alors donc mais pas ne ni oui non pour dans avec sans sur sous par au aux en y a plus moins tout tous toute toutes tres bien aussi encore maintenant svp stp plait faut avoir etre " +
  "write make give get put turn tell show list explain translate summarize summarise draft add say ask asking want need like happen anything something anyone someone thing one ones email letter message note text document file table reminder summary sentence paragraph line title word point main short shorter long longer simple simpler polite politely french english first last next name number amount total date all any each every other same more less most least very sure right wrong " +
  "ecris ecrivez ecrire fais faites faire donne donnez dis dites demande demander montre explique expliquez traduis traduisez traduire resume resumez redige redigez ajoute ajoutez mentionne liste courriel lettre mot note texte document fichier tableau rappel phrase paragraphe ligne titre point court courte long longue simple poli poliment francais anglais premier premiere dernier derniere prochain prochaine nom numero montant total date chaque autre meme quelque chose quelqu qu est peux peut veux dois doit sommes propose raconte",
);
/** They stand in almost every file: sharing one says nothing. */
const TIME = set("minute minutes hour hours day days week weeks month months year years today tomorrow night morning monday tuesday wednesday thursday friday saturday sunday january february march april june july august september october november december heure heures jour jours semaine semaines mois an ans annee annees demain soir matin lundi mardi mercredi jeudi vendredi samedi dimanche janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre");
const REFERS = /^(?:(?:ok(?:ay)?|alright|sure|great|bon|parfait|d'accord)[,!\s]+)?(?:and|but|so|or|also|what about|how about|et|pis|puis|mais|donc|alors|ou|aussi)\b|\b(?:it|its|this|these|those|which (?:one|of)|lequel|laquelle|lesquel(?:le)?s|ca|cela|ceci|celui|celle|ceux|celles)\b|\bthat(?=[\s.!?]*$|'s\b| (?:in|is|as|to|into|for|one|part|and|now|again|together)\b)|\b(?:reply|respond|response|reponds?|repondre|reponse)\b|[a-z]-(?:le|la|les|en)\b|\bc'est (?!quoi\b)/;
/** « Add a title », « garde l'invitation »: of what was just written. */
const GOES_ON = /(?:^|[.!?,;:] *|\b(?:you|to|and|just|then|actually|tu|vous|la|le|les|et|puis|en|plutot) |\bj')(?:add|remove|take (?:out|off)|delete|cut|trim|shorten|keep|drop|leave out|replace|change|rewrite|rephrase|reword|redo|start with|begin with|end with|close with|split|merge|cite|quote|ajoute|retire|enleve|supprime|garde|conserve|coupe|raccourci|ramene|reprend|refai|remplace|change|reformule|commence|termine|mets|separe|precise|cite)[a-z]*\b/;
/** « They » is somebody of before when nobody was named yet: not in « write to my sister that she… ». */
const SOMEONE = /\b(?:he|she|him|her|they|them|their|(?<!fait-|faut-|s'|-t-)(?:il|elle|ils|elles)(?! (?:faut|y a|fait)\b)|leur)\b/;
const MAY_I = /\b(?:can|may|must|should|could|am|are) (?:i|we)\b|\bdo (?:i|we) (?:have|need) to\b|\b(?:puis-je|peut-on|dois-je|doit-on|est-ce qu(?:e je|'on|e nous) (?:peux|peut|dois|doit|pouvons|devons))\b/;
const DEFINES = /^(?:what(?:'s| is| are) an? |define |c'est quoi |qu'est-ce qu(?:e c'est qu')?'?une? )/;
const A_THING = /\b(?:an?|une?|des|some) (?:\S+ )?\S+[\s.!]*$/;
const QUOTED = /[«“"][^«»“”"]+[»”"]/;

const about = (text: string): string[] => words(text).filter((word) => (word.length > 1 || /\d/.test(word)) && !HELP.has(word));
const root = (word: string): string => (/\d/.test(word) ? word : stem(word).slice(0, 5));
export const rootsOf = (text: string): Set<string> => new Set(about(text).filter((word) => !TIME.has(word) && !/^\d{1,2}$/.test(word)).map(root));

/** « Write to Lise », and Lise is in the file. */
const namesOf = (text: string): string[] => (text.match(/\p{Lu}(?<=\S\s+\p{Lu})[\p{L}-]+/gu) ?? []).flatMap(about);

/** « Thank you », « undo that »: nothing has to be read for these. */
export const needsReading = (request: string): boolean => !["talk", "command"].includes(saidOf(request));

/**
 * Is a request about the files of before in the conversation? « And in December? » is; « write to my sister » is not,
 * and files it does not need would only lead the model away. `open` is the draft on the left: « it » is then the draft.
 */
export function isAbout(request: string, files: string, open: string | null): boolean {
  const text = fold(request).trim();
  const own = about(text);
  const known = rootsOf(files);
  const shared = own.filter((word) => known.has(root(word)));
  if (open !== null) {
    const there = rootsOf(open);
    return shared.some((word) => !there.has(root(word)));
  }
  if ((shared.length && (shared.length * 3 >= own.length || new Set(shared.map(root)).size > 1)) || namesOf(request).some((name) => known.has(root(name)))) return true;
  if (QUOTED.test(text) || DEFINES.test(text)) return false;
  if (REFERS.test(text) || GOES_ON.test(text) || MAY_I.test(text)) return true;
  const someone = SOMEONE.exec(text);
  if (someone && !about(text.slice(0, someone.index)).length) return true;
  return own.length === 0 || (own.length === 1 && (text.endsWith("?") || !A_THING.test(text)));
}

/** Does a request go on with what was said just before? If not, the task of before is over. */
export function goesOn(request: string, said: string): boolean {
  const bare = request.replace(/(?<![,\s])[,\s]+(?:s['’]il (?:te|vous) pla[iî]t|svp|stp|please|merci(?: d['’]avance)?)[\s.!]*(?=\?|$)/i, "");
  return needsReading(request) && isAbout(bare, said, null) && !(asksItsOwn(bare) && heldBy(said)(bare) === 0);
}

/** What one does in any kitchen and no paper says: « sublet », « repair », « paint » and « add someone » are not here. */
const AT_HOME =
  "(?:boil|bake|cook|fry|grill|roast|steam|poach|peel|chop|freeze|thaw|defrost|reheat|melt|whip|knead|clean|wash|dry|iron|fold|sew|knit|tie|draw|spell|pronounce|say|count|convert|grow|make|remove (?=(?:an? |some )?(?:\\S+ )?(?:stains?|smells?|gum|wax|rust|splinters?|stickers?|grease|ink|mou?ld)\\b))(?:(?<= )| )";
const CHEZ_SOI =
  "(?:(?:cuire|bouillir|rotir|griller|frire|eplucher|hacher|congeler|degeler|decongeler|rechauffer|fondre|petrir|nettoyer|laver|secher|repasser|plier|coudre|tricoter|dessiner|epeler|prononcer|convertir|cultiver) |enlever (?=(?:une? |des |du |de la |de l'|les |la )(?:\\S+ )?(?:taches?|odeurs?|gomme|cire|rouille|echardes?|etiquettes?|graisse|encre|moisissures?)\\b))";
/** Cooking, mending, words, sums, the wide world: what anybody could ask, with no file at all. */
const GENERAL = new RegExp(
  [
    `how (?:(?:do|can|would|should) (?:i|you|we|one) (?:best )?|to )${AT_HOME}(?!(?:the|my|our|your|his|her|their|this|that)\\b)[a-zœ]`,
    `how long (?:does it take to|do (?:i|you|we)|should (?:i|you|we)|to) ${AT_HOME}(?:an?|some) [a-z]`,
    "what(?:'s| is| are) (?:an? |the (?:capital|population|currency|meaning|definition|opposite|plural|difference between)\\b)",
    "what does (?:the word )?\\S+ mean",
    "who invented [a-z]",
    "(?:give me |do you have |find me )?(?:a |an )(?:good |easy |quick |simple )*(?:recipe|joke|riddle)\\b",
    "tell me a (?:joke|riddle|story)\\b",
    `comment (?:est-ce qu(?:e |'))?(?:(?:on|je|tu|vous|puis-je|peut-on|dois-je|doit-on) )?(?:(?:peux|peut|pouvez|dois|doit) )?(?:(?:fais|fait|faites|faire|fait-on) )?(?:pour )?${CHEZ_SOI}?(?:une? |des |du |de l'|de la )[a-zœ]`,
    "(?:c'est quoi|qu'est-ce que c'est qu'|qu'est-ce qu') ?(?:une?|des|du) [a-z]",
    "que (?:veut dire|signifie) [a-z]",
    "qui a invente [a-z]",
    "quelle est la (?:capitale|population|monnaie|definition|difference entre)\\b",
    "(?:donne[rz]?[- ]moi |(?:tu |vous )?(?:as-tu |avez-vous )?)?une (?:bonne |petite |simple )*(?:recette|blague|devinette)\\b",
    "raconte[rz]?[- ](?:moi|nous) une (?:blague|histoire|devinette)\\b",
    "(?:what(?:'s| is) |how much is |combien (?:font|fait) |calcule[rz]? |calculate )?[\\d.,]+ ?(?:%|percent|pour cent|plus|minus|times|divided by|fois|moins|divise par|[+x*/×÷-]) ?(?:of |de )?[\\d.,]+[ ?.]*$",
  ].map((way) => `^(?:${way})`).join("|"),
);
/** « Who painted the Mona Lisa? », « Qui a écrit Les Misérables ? »: a known work has a capital, a fence that somebody painted has none. */
const A_WORK = /(?:^|\s)(?:[Ww]ho (?:wrote|painted|composed)|[Qq]ui a (?:écrit|peint|composé)) (?:(?:[Tt]he|[Aa]n?|[Ll][ea]s?|[Uu]ne?) |[Ll]['’])?\p{Lu}(?!.*['’]s\b)\D*$/u;
/** A letter alone, and no word: not « I », « A » or « À ». */
const A_MARK = /(?<![\p{L}\d'’])(?![IAÀ])\p{Lu}(?![\p{L}\d'’])/gu;
/** Done with an office, a club or a shop, or said in a letter: a file may well say how. */
const WITH_SOMEONE = /\b(?:apply|register|enrol\w*|sign|join|cancel|renew|book|reserve|pay|claim|file|submit|request|report|contact|reach|return|get|obtain|receive|access|enter|complain\w*|complaint|refund|appeal|vote|refer|qualify|inscri\w*|annul\w*|renouvel\w*|reserv\w*|pay\w*|reclam\w*|demand\w*|signal\w*|contact\w*|joindre|retourn\w*|rembours\w*|obten\w*|avoir|recevoir|plainte|adher\w*|resili\w*|permi[st]|permits?|licen[cs]es?|licences?|keys?|cles?|cards?|cartes?|forms?|formulaires?|appointments?|rendez-vous|deposits?|depots?|transfers?|virements?|cop(?:y|ies?)|motions?|offers?|offres?|propos\w*|changes?|changements?|modifications?|exceptions?|donations?|dons?)\b/;

/** The part of the words of a text, 0 to 1, that is in what is known: small words, days and figures say nothing. */
export function heldBy(known: string): (words: string) => number {
  const there = rootsOf(known);
  return (words) => {
    const own = [...rootsOf(words)];
    return own.length ? own.filter((one) => there.has(one)).length / own.length : 0;
  };
}

/**
 * « How do I boil an egg? », with a report open: a question that stands on its own, and no word of it is in what the
 * person was reading. Given the report, a model speaks of the report. In doubt, the file stays.
 */
export function standsAlone(request: string, known: string): boolean {
  const held = heldBy(known);
  // « What does V mean? », of the spaces marked V.
  if ((request.match(A_MARK) ?? []).some((mark) => known.match(A_MARK)?.includes(mark))) return false;
  if (isOfWords(request, (words) => held(words) > 0)) return true;
  const text = fold(request).trim().replace(LEAD, "");
  if (!(GENERAL.test(text) || A_WORK.test(request.trim())) || WITH_SOMEONE.test(text) || QUOTED.test(text) || REFERS.test(text.replace("does it take", "")) || SOMEONE.test(text)) return false;
  const there = rootsOf(known);
  return !about(text).some((word) => there.has(root(word)));
}

export interface Before {
  /** What stands in the files of before. */
  files: string;
  /** What the person wrote just before. */
  asked: string;
  /** The words of the draft that is open. */
  draft: string | null;
  request: string;
}

const INVOICE = "Bell Garage, invoice 881, 3 June. Oil change 64 $. Two tyres 310 $. Paid by card.";
const NOTICE = "Avis de la ville : l’eau sera coupée le 4 mai, de 9 h à midi, rue Cartier.";
const RULES = "Rowing club. Open from May to October, every morning. A guest pays 8 $. Children wear a vest.";
/** Shown to the model before the real one. */
const SHOWN: ReadonlyArray<[Before, "file" | "other"]> = [
  [{ files: INVOICE, asked: "What did the tyres cost?", draft: null, request: "and the oil?" }, "file"],
  [{ files: INVOICE, asked: "What did the tyres cost?", draft: null, request: "how do I boil an egg?" }, "other"],
  [{ files: NOTICE, asked: "C’est quel jour ?", draft: null, request: "Écris un mot aux locataires pour les prévenir" }, "file"],
  [{ files: NOTICE, asked: "C’est quel jour ?", draft: null, request: "Écris une annonce pour vendre mon vélo" }, "other"],
  [{ files: RULES, asked: "When does it open?", draft: null, request: "is my cousin allowed in?" }, "file"],
  [{ files: RULES, asked: "When does it open?", draft: null, request: "12 times 45" }, "other"],
  [{ files: RULES, asked: "When does it open?", draft: "Dear club, I would like to join you.", request: "say when I can come, from their hours" }, "file"],
  [{ files: RULES, asked: "When does it open?", draft: "Dear club, I would like to join you.", request: "a little more polite please" }, "other"],
  [{ files: NOTICE, asked: "C’est quel jour ?", draft: null, request: "redis-le avec des mots plus faciles" }, "file"],
  [{ files: INVOICE, asked: "how do I boil an egg?", draft: null, request: "and potatoes?" }, "other"],
  [{ files: RULES, asked: "12 times 45", draft: null, request: "what do the children have to wear?" }, "file"],
  [{ files: INVOICE, asked: "What did the tyres cost?", draft: null, request: "great, thanks a lot" }, "other"],
];
const one = ({ files, asked, draft, request }: Before, answer: string): string =>
  `File: “${clip(files, 700)}”\nMessage before: “${clip(asked, 200)}”${draft === null ? "" : `\nDraft they write now: “${clip(draft, 200)}”`}\nNew message: “${clip(request, 400)}”\nAnswer${answer}`;

/** 0 to 1: how much the model leans to « this message is about the file ». */
export const needsFiles = (model: LocalModel, before: Before, signal: AbortSignal): Promise<number> =>
  leaning(model, `A person gave a file to their assistant. Now they write a new message. Does the assistant have to look in the file again to do what the new message asks, or is it about something else?\n\n${SHOWN.map(([shown, answer]) => one(shown, `: ${answer}`)).join("\n\n")}\n\n${one(before, " with file or other:")}`, ["file", "other"], signal);
