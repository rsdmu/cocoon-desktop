import { fold } from "./language.js";

/**
 * What a sentence is, with a document open. The verbs that can be asked of a text have no end
 * (« thin it out », « tutoie-la »), so an order is what is left once the rest is known: a question,
 * something to be told, something the program does itself, a fact, small talk.
 */
export type Said = "order" | "question" | "tell" | "command" | "wish" | "fact" | "talk";

/** Politeness before a verb: « could you », « j'aimerais que tu ». */
export const PLEASE = /^(?:(?:please|pls|plz|also|then|and|but|so|now|ok|okay|hi|hello|hey|yes|no|oh|actually|svp|stp|s'il (?:te|vous) plait|bonjour|salut|allo|oui|non|et|puis|pis|mais|donc|alors|maintenant|aussi|en fait|finalement|(?:can|could|would|will|can't|couldn't) (?:you|u|we)(?: please| maybe| just| also)?|(?:do|would) you mind|(?:est-ce que )?(?:tu|vous) (?:peux|peut|pourrais|pouvez|pourriez|veux|voudrais|voulez)|(?:peux|peut|pourrais|veux|voudrais)[- ]tu|(?:pouvez|pourriez|voulez|voudriez)[- ]vous|(?:i|we)(?:'d| would) like (?:you )?to|(?:i|we) (?:want|need) (?:you )?to|(?:just|maybe|simply)|(?:il )?(?:faut|faudrait|faudra)|(?:me|nous|m')(?= ?\w))(?:[\s,:!.]+|(?<=')))+/;

/** What starts a sentence that gives a fact or a feeling, not an order. */
const SUBJECT = /^(?:i|we|you|he|she|it|they|this|that|these|those|there|the|an?|my|our|your|his|her|their|its|some|every|everyone|everybody|nobody|no one|one|people|je|j'|tu|t'|il|elle|on|nous|vous|ils|elles|ce|c'|ca|cela|ceci|cet|cette|ces|le|la|les|l'|une?|des|du|mon|ma|mes|ton|ta|tes|son|sa|ses|notre|nos|votre|vos|leurs?|y (?:a|en)|il y a|chaque|tout le monde|personne)(?:\b|(?<='))/;

const ASKS = /^(?:what|who|whom|whose|when|where|why|how|which|is|are|was|were|do|does|did|has|have|had|should|shall|may|might|am|any|anything|qui|que|qu'|quoi|quand|ou|pourquoi|comment|combien|quel\w*|lequel|laquelle|lesquel\w*|est-ce|est-il|est-elle|y a-t-il|a-t-on|as-tu|avez-vous|penses-tu|pensez-vous|crois-tu|sais-tu|savez-vous|a quoi|explain|explique[rz]?|tell|dis|dites|show me|montre[rz]?[- ]moi|remind|rappelle[- ]moi|list|liste[rz]?|count|compte[rz]?|check|verifie[rz]?|find|cherche[rz]?|trouve[rz]?|compare[rz]?|look|regarde[rz]?|read|lis|relis|guess|devine|summari[sz]e|sum up|resume[rz]?|help me (?:understand|see)|aide[- ]moi a (?:comprendre|voir)|know|understand|savoir|comprendre|wondering|curious|question|est ce qu\w*|\w+-(?:tu|vous|t-(?:il|elle|on)|ils?|elles?|on))\b/;
/** « Y en a combien », « c'est qui »: the word that asks stands later. */
const ASKS_LATER = /\b(?:combien|quand|quel(?:le)?s?|pourquoi|comment|c'est (?:qui|quoi|ou)|how (?:many|much|long|come)|(?:tu|vous|you) (?:penses?|pensez|crois|croyez|trouves?|trouvez|think|reckon|know|sais|savez))\b/;
/** An order whose result is words, not a change: « give me », « parle-moi », « define », « search ». */
const TELLS = /^(?:(?:give|get|walk|talk|teach|bring|name|quote|send|sell|spare|run|coach|quiz|challenge|convince|reassure|enlighten|interview) (?:me|us)\b|help (?:me|us) (?:to )?(?:picture|imagine|decide|choose|think|prepare|practi[sc]e|remember|figure|see)\b|(?:donne|parle|raconte|apprends|sors|lis|cite|nomme|trouve|conseille|suggere|propose|decris|rappelle|eclaire|convaincs|rassure|coache|interroge)[sz]?(?:ez)?[- ](?:moi|nous)\b|(?:work|figure) out (?:what|how|whether|if|when|who|which)\b|poke holes|rate (?:how|this|it|my|each)\b|play (?:the|a|my|devil)\b|(?:argue|debate|argumente[rz]?) (?:against|for|with|contre|pour|avec)\b|(?:analy[sz]e|critique|assess|evaluate|evalue|judge|juge|review|describe|decri[st]|define|definis|identify|identifie|point out|signale|search|google|cherche|fouille|calculate|compute|calcule|count|estimate|estime|suggest|suggere|recommend|recommande|brainstorm|propose|discuss|discute|investigate|research|recherche|interpret|interprete|predict|predi[st]|quote|parle)[rsz]?(?:ez)?\b)/;
/** « Pick the best one and say why », « j'aimerais savoir qui… »: an answer is waited for, whatever comes first. */
const TELLS_WHY = /^(?:pick|choose|rank|choisi[srt]|choisissez|classe[rz]?)\b.*\b(?:and|et) (?:say|tell me|explain|dis|explique)[a-z-]* (?:why|how|what|pourquoi|comment|ce que)\b/;
const TO_KNOW = /^(?:i|we|je|j'|on|nous) ?(?:'d|would)? ?(?:just |really )?(?:like|love|want|need|aimerais|aimerait|aimerions|voudrais|voudrait|veux|veut) (?:to (?:know|understand)|savoir|comprendre)\b/;
/** What the program does itself. No model can do it, and a new change is the worst answer to « undo ». */
const COMMANDS = /^(?:(?:undo|redo|cancel|revert|print|save|export|download|share|stop|pause|wait|hold on|quit|exit|close|open|reopen|scroll|zoom|go back|start over|restart|refresh|reload|copy (?:it|this|that|all|everything)|select|log ?out|sign out|turn (?:on|off)|mute|annule|retabli[rst]|defai[st]|reviens|imprime|enregistre|sauvegarde|exporte|telecharge|partage|arrete|attends?|ferme|ouvre|quitte|recommence|actualise|recharge|copie (?:le|la|les|ca|tout)|selectionne|deconnecte|active|desactive)[rsz]?(?:ez)?(?:[- ](?:it|this|that|all|everything|them|le|la|les|ca|cela|tout|moi|ca|the|my|last|change|changes|un|une|a|an|as|to|en|sur|on|in|now|please|minute|second|instant|sec|de|d'|back|over|file|document|page|fichier|derniere?s?|modifications?|changements?|courriel|email|letter|lettre|sheet|feuille|deck|presentation|pdf|word|excel|usb|key|cle|desktop|bureau|printer|imprimante|copy|copies|deux|two|\d+))*)[\s.!]*$/;
/** The same, with more words around it: « print it before I lose it », « go back to the earlier version », « go to slide 4 ». */
const ITSELF = String.raw`(?:it|this|everything|le|la|les|l'|ca|cela|ceci|tout|(?:(?:the|this|my|le|la|l'|ce|cet|cette|mon|ma) ?)?(?:file|document|doc|spreadsheet|deck|slides|presentation|e-?mail|letter|fichier|tableur|diapos?|diaporama|courriel|lettre))`;
const COMMANDS_LONG: readonly RegExp[] = [
  /^(?:zoom|scroll|defile[rz]?)\b/,
  // « Undo that and make it shorter » is more than going back.
  /^(?:undo|redo|roll ?back)\b(?!.*\b(?:and|then|but|et|puis|pis|mais)\b)/,
  /^(?:(?:go|come|switch|change) back|(?:put|take|bring) (?:it|this|that|everything) back|return|revert|restore|reviens|revenez|retourne[rz]?|remet(?:s|tez)|restaure[rz]?)\b.{0,20}\b(?:(?:previous|earlier|original|old|last|first) (?:version|one|draft|text)|the (?:original|way it was)|(?:ancienne|derniere|premiere) version|version (?:d'avant|precedente|originale|initiale|anterieure)|l'original|comme (?:c'etait|avant))\b/,
  new RegExp(String.raw`^(?:print|save|export|download|share|back up|imprime|enregistre|sauvegarde|exporte|telecharge|partage)[rz]?(?:ez)?[- ]${ITSELF}(?=[\s,.!]*$|\s*,|\s+(?:as|to|on|in|for|with|before|after|now|please|and|en|sur|dans|pour|avec|au?|aux|avant|apres|et|svp|stp)\b)`),
  /^(?:stop|pause|wait|hold on|cancel|arrete[rz]?|attend[sz]?|annule[rz]?)(?:[- ](?:it|that|there|ca|la|tout|un peu|(?:a|one|une) (?:minute|moment|sec\w*)))?\s*,/,
  /\b(?:full[- ]?screen|plein ecran|(?:presentation|presenter|dark|mode) (?:mode|presentation|sombre))\b|^(?:start|play|begin|lance[rz]?|demarre[rz]?|commence[rz]?) (?:the|my|le|la|mon|ma) (?:slide ?show|diaporama|presentation)(?=[\s.!]*$|\s*,|\s+(?:now|from|maintenant)\b)/,
  /^(?:go|skip|jump|va|vas|allez|saute[rz]?|passe[rz]?) (?:(?:back|down|up|over) )?(?:to|a|au|aux) (?:(?:the|my|la|le|l') ?)?(?:next|previous|last|first|end|top|bottom|page|slide|section|diapo\w*|fin|debut|haut|bas|prochaine?|suivante?)\b(?: [\w-]+){0,4}[\s.!]*$/,
];
/** « Scroll down and fix the date »: the way there, then what is wanted. */
const WAY_THERE = /^(?:go|skip|jump|scroll|zoom|va|vas|allez|saute[rz]?|passe[rz]?|descends?|defile[rz]?) [^,.;]{1,40}? (?:and|then|et|puis|pis) /;
const WONDERS = /\b(?:i|we|je|on) (?:(?:just|still|really|don't|do not|can't|cannot|ne|n') ?)*(?:wonder\w*|am curious|'m curious|am not sure|'m not sure|don't (?:get|understand|see|know)|get why|understand|me demande|(?:ne |n')?(?:comprends?|sais|vois) (?:pas|plus|rien))\b/;
/** « We need the phone number », « j'aimerais les grandes lignes »: a thing to be told, not a change. */
const TELL_ME = /^(?:(?:i|we)(?:'d| would)? (?:just )?(?:like|love|need|want)|(?:j'|je |on |nous )(?:\w+ )?(?:aimerais|aimerait|aimerions|voudrais|voudrait|voudrions|veux|veut|voulons)|il (?:me |nous )?(?:faut|faudrait)) (?:an?|the|some|une?|des?|du|la|le|les|l'|d')\b/;
const TALK = /^(?:(?:thanks?|thank you|thx|ty|cheers|merci|bravo|great|good|nice|perfect|perfectly|awesome|excellent|wonderful|lovely|cool|super|parfait|genial|excellente?|ok|okay|d'accord|yes|yep|no|nope|oui|non|bye|goodbye|good (?:job|work|night|morning)|well done|bonne (?:journee|soiree|nuit|idee)|a (?:demain|plus|bientot)|see you|lol|haha|wow|sorry|desolee?|oops|never ?mind|laisse (?:faire|tomber)|c'est (?:bon|beau|parfait|super|correct|tout)|that's (?:it|all|great|perfect|good|better)|(?:it|this|that) (?:is |'s )?(?:looks?|sounds?|reads?)? ?(?:great|good|perfect|perfectly|nice|fine|lovely|better)|(?:i|we|je|j') ?(?:really |do )?(?:love|like|adore|aime)|(?:je|on|nous) (?:te |vous )?remerci\w*|(?:don't|do not) (?:worry|panic)|ne (?:t'en fais|vous en faites|t'inquiete|vous inquietez) pas|(?:it|this|that) (?:needs|has) to (?:reach|go|leave|be (?:sent|ready|done|there|in)))\b)/;
/** « Can't feel my toes », « raked for three hours »: a person talks of their day, and leaves out the « I ». */
const FELT = /^(?:(?:can't|cant|couldn't|couldnt|didn't|didnt|haven't|havent|won't|wont) (?!you\b)|been |(?:slept|spent|woke|went|got (?:home|back|up)|finished|came)\b|(?!need|feed|speed|embed|proceed|exceed)\w{2,}ed (?:for|all|my|until|since)\b)/;
/** « Tell me what you think, change nothing. » */
const HANDS_OFF = /\b(?:(?:don't|do not|dont|without) (?:chang|touch|edit|modif)\w*(?: (?:anything|it|a thing|a word))?|(?:ne )?(?:change|touche|modifie)[rz]? (?:rien|pas)|sans (?:rien )?(?:changer|toucher|modifier)|leave it (?:as|alone))\b/;
const OPINION = /\b(?:your (?:opinion|thoughts|take)|what (?:do )?you think|(?:ton|votre) (?:avis|opinion)|ce que (?:tu|vous) (?:en )?pens\w*)\b/;

export function sentence(words: string): Said {
  if (TELL_ME.test(words)) return "wish";
  if (TO_KNOW.test(words)) return "question";
  const bare = words.replace(PLEASE, "").replace(WAY_THERE, "");
  const polite = bare !== words;
  if (!bare || TALK.test(bare)) return "talk";
  if (COMMANDS.test(bare) || COMMANDS_LONG.some((one) => one.test(bare))) return "command";
  if (ASKS.test(bare)) return "question";
  if (TELLS.test(bare) || TELLS_WHY.test(bare)) return "tell";
  if (FELT.test(bare) && !/\?\s*$/.test(words)) return "fact";
  if (SUBJECT.test(bare)) return /\?\s*$/.test(words) || ASKS_LATER.test(bare) || WONDERS.test(bare) ? "question" : "fact";
  return /\?\s*$/.test(words) && !polite ? "question" : "order";
}

const THANKS = /^(?:(?:oh|ah|wow|ok|okay|great|good|nice|perfect|excellent|awesome|cool|lovely|wonderful|super|parfait|genial|(?:tres )?bien|(?:that's|it's|this is|c'est) (?:great|perfect|good|parfait|beau|bon|super)) )*(?:(?:many|mille|un grand|a big) )?(?:thanks|thank (?:you|u)|thx|merci|je (?:te|vous) remercie)(?: (?:so much|very much|a lot|again|beaucoup|bien|infiniment|encore|cocoon|in advance|d'avance|a (?:toi|vous)|(?:for|pour) (?:everything|this|that|all|tout|ca|cela|(?:your|the|votre|ton) (?:help|aide)|l'aide)|(?:that's|c'est) (?:all|it|tout|perfect|parfait)))*$/;

/** Thanks and nothing more. « No thanks » and « thank Luc for me » are something else. */
export const isThanks = (text: string): boolean => THANKS.test(fold(text).replace(/[^\p{L}\p{N}']+/gu, " ").trim());

const folded = (text: string): string => fold(text).trim().replace(/’/g, "'");
export const sentencesOf = (text: string): string[] =>
  (folded(text).match(/[^.?!;\n]+(?:[.?!;\n]+(?!\s|$)[^.?!;\n]+)*[.?!;]*/g) ?? []).map((one) => one.trim()).filter((one) => /\w/.test(one));

/** What a message wants of the open document: an « order » or a « fact » may change it, a « wish » is for a thing. */
export function saidOf(text: string): Said {
  const whole = folded(text);
  if (HANDS_OFF.test(whole) && OPINION.test(whole)) return "question";
  const kinds = sentencesOf(text).map(sentence);
  return (["order", "command", "question", "tell", "wish", "fact"] as const).find((kind) => kinds.includes(kind)) ?? "talk";
}

/** Something is not as it was, or not as it should be: « the bus is 105, not 95 », « il manque un zéro ». */
const CORRECTS = /\b(?:not|isn't|aren't|wasn't|no longer|instead|actually|should|supposed|wrong|mistake|typo|missing|moved|changed|became|now|pas|plus|en fait|plutot|devrait|cense\w*|erreur|faute|mauvais\w*|manque\w*|de trop|change|demenage|devenu\w*|maintenant|desormais|too|trop|still|forgot\w*|oublie\w*|misspel\w*|faudrait|remise?s?|postponed|reporte\w*)\b/;
const stems = (text: string): Set<string> => new Set((fold(text).match(/[\p{L}]{4,}|\d+/gu) ?? []).map((word) => word.slice(0, 5)));

/** « The hall is closed on Sundays » beside a text about the hall; « my mother is in the hospital » is a person talking. */
export function isAbout(text: string, open: string): boolean {
  if (CORRECTS.test(fold(text).replace(/’/g, "'"))) return true;
  const known = stems(open);
  return [...stems(text)].some((word) => known.has(word));
}
