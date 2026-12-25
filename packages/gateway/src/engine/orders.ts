import { fold } from "./language.js";

/**
 * What a sentence is, with a document open. The verbs that can be asked of a text have no end
 * (« thin it out », « tutoie-la »), so an order is what is left once the rest is known: a question,
 * something to be told, something the program does itself, a fact, small talk.
 */
export type Said = "order" | "question" | "tell" | "command" | "wish" | "fact" | "talk";

/** Politeness before a verb: « could you », « j'aimerais que tu ». */
const PLEASE = /^(?:(?:please|pls|plz|also|then|and|but|so|now|ok|okay|hi|hello|hey|yes|no|oh|actually|svp|stp|s'il (?:te|vous) plait|bonjour|salut|allo|oui|non|et|puis|pis|mais|donc|alors|maintenant|aussi|en fait|finalement|(?:can|could|would|will|can't|couldn't) (?:you|u|we)(?: please| maybe| just| also)?|(?:do|would) you mind|(?:est-ce que )?(?:tu|vous) (?:peux|peut|pourrais|pouvez|pourriez|veux|voudrais|voulez)|(?:peux|peut|pourrais|veux|voudrais)[- ]tu|(?:pouvez|pourriez|voulez|voudriez)[- ]vous|(?:i|we)(?:'d| would) like (?:you )?to|(?:i|we) (?:want|need) (?:you )?to|(?:just|maybe|simply)|(?:il )?(?:faut|faudrait|faudra)|(?:me|nous|m')(?= ?\w))(?:[\s,:!.]+|(?<=')))+/;

/** What starts a sentence that gives a fact or a feeling, not an order. */
const SUBJECT = /^(?:i|we|you|he|she|it|they|this|that|these|those|there|the|an?|my|our|your|his|her|their|its|some|every|everyone|everybody|nobody|no one|one|people|je|j'|tu|t'|il|elle|on|nous|vous|ils|elles|ce|c'|ca|cela|ceci|cet|cette|ces|le|la|les|l'|une?|des|du|mon|ma|mes|ton|ta|tes|son|sa|ses|notre|nos|votre|vos|leurs?|y (?:a|en)|il y a|chaque|tout le monde|personne)(?:\b|(?<='))/;

const ASKS = /^(?:what|who|whom|whose|when|where|why|how|which|is|are|was|were|do|does|did|has|have|had|should|shall|may|might|am|any|anything|qui|que|qu'|quoi|quand|ou|pourquoi|comment|combien|quel\w*|lequel|laquelle|lesquel\w*|est-ce|est-il|est-elle|y a-t-il|a-t-on|as-tu|avez-vous|penses-tu|pensez-vous|crois-tu|sais-tu|savez-vous|a quoi|explain|explique[rz]?|tell|dis|dites|show me|montre[rz]?[- ]moi|remind|rappelle[- ]moi|list|liste[rz]?|count|compte[rz]?|check|verifie[rz]?|find|cherche[rz]?|trouve[rz]?|compare[rz]?|look|regarde[rz]?|read|lis|relis|guess|devine|summari[sz]e|sum up|resume[rz]?|help me (?:understand|see)|aide[- ]moi a (?:comprendre|voir)|know|understand|savoir|comprendre|wondering|curious|question|est ce qu\w*|\w+-(?:tu|vous|t-(?:il|elle|on)|ils?|elles?|on))\b/;
/** « Y en a combien », « c'est qui »: the word that asks stands later. */
const ASKS_LATER = /\b(?:combien|quand|quel(?:le)?s?|pourquoi|comment|c'est (?:qui|quoi|ou)|how (?:many|much|long|come)|(?:tu|vous|you) (?:penses?|pensez|crois|croyez|trouves?|trouvez|think|reckon|know|sais|savez))\b/;
/** An order whose result is words, not a change: « give me », « parle-moi », « define », « search ». */
const TELLS = /^(?:(?:give|get|walk|talk|teach|bring|name|quote|send|sell|spare|run) (?:me|us)\b|(?:donne|parle|raconte|apprends|sors|lis|cite|nomme|trouve|conseille|suggere|propose|decris|rappelle)[sz]?(?:ez)?[- ](?:moi|nous)\b|(?:analy[sz]e|critique|assess|evaluate|evalue|judge|juge|review|describe|decri[st]|define|definis|identify|identifie|point out|signale|search|google|cherche|fouille|calculate|compute|calcule|count|estimate|estime|suggest|suggere|recommend|recommande|brainstorm|propose|discuss|discute|investigate|research|recherche|interpret|interprete|predict|quote|parle)[rsz]?(?:ez)?\b)/;
/** What the program does itself. No model can do it, and a new change is the worst answer to « undo ». */
const COMMANDS = /^(?:(?:undo|redo|cancel|revert|print|save|export|download|share|stop|pause|wait|hold on|quit|exit|close|open|reopen|scroll|zoom|go back|start over|restart|refresh|reload|copy (?:it|this|that|all|everything)|select|log ?out|sign out|turn (?:on|off)|mute|annule|retabli[rst]|defai[st]|reviens|imprime|enregistre|sauvegarde|exporte|telecharge|partage|arrete|attends?|ferme|ouvre|quitte|recommence|actualise|recharge|copie (?:le|la|les|ca|tout)|selectionne|deconnecte|active|desactive)[rsz]?(?:ez)?(?:[- ](?:it|this|that|all|everything|them|le|la|les|ca|cela|tout|moi|ca|the|my|last|change|changes|un|une|a|an|as|to|en|sur|on|in|now|please|minute|second|instant|sec|de|d'|back|arriere|over|file|document|page|fichier|derniere?s?|modifications?|changements?|courriel|email|letter|lettre|sheet|feuille|deck|presentation|pdf|word|excel|usb|key|cle|desktop|bureau|printer|imprimante|copy|copies|deux|two|\d+|svp|stp|s'il|te|vous|plait))*)[\s.!?]*$/;
const WONDERS = /\b(?:i|we|je|on) (?:(?:just|still|really|don't|do not|can't|cannot|ne|n') ?)*(?:wonder\w*|am curious|'m curious|am not sure|'m not sure|don't (?:get|understand|see|know)|get why|understand|me demande|(?:ne |n')?(?:comprends?|sais|vois) (?:pas|plus|rien))\b/;
/** « We need the phone number », « j'aimerais les grandes lignes »: a thing to be told, not a change. */
const TELL_ME = /^(?:(?:i|we)(?:'d| would)? (?:just )?(?:like|love|need|want)|(?:j'|je |on |nous )(?:\w+ )?(?:aimerais|aimerait|aimerions|voudrais|voudrait|voudrions|veux|veut|voulons)|il (?:me |nous )?(?:faut|faudrait)) (?:an?|the|some|une?|des?|du|la|le|les|l'|d')\b/;
const TALK = /^(?:(?:thanks?|thank you|thx|ty|cheers|merci|bravo|great|good|nice|perfect|perfectly|awesome|excellent|wonderful|lovely|cool|super|parfait|genial|excellente?|ok|okay|d'accord|yes|yep|no|nope|oui|non|bye|goodbye|good (?:job|work|night|morning)|well done|bonne (?:journee|soiree|nuit|idee)|a (?:demain|plus|bientot)|see you|lol|haha|wow|sorry|desolee?|oops|never ?mind|laisse (?:faire|tomber)|c'est (?:bon|beau|parfait|super|correct|tout)|that's (?:it|all|great|perfect|good|better)|(?:it|this|that) (?:is |'s )?(?:looks?|sounds?|reads?)? ?(?:great|good|perfect|perfectly|nice|fine|lovely|better)|(?:i|we|je|j') ?(?:really |do )?(?:love|like|adore|aime)|(?:je|on|nous) (?:te |vous )?remerci\w*|(?:don't|do not) (?:worry|panic)|ne (?:t'en fais|vous en faites|t'inquiete|vous inquietez) pas|(?:it|this|that) (?:needs|has) to (?:reach|go|leave|be (?:sent|ready|done|there|in)))\b)/;
/** « Tell me what you think, change nothing. » */
const HANDS_OFF = /\b(?:(?:don't|do not|dont|without) (?:chang|touch|edit|modif)\w*(?: (?:anything|it|a thing|a word))?|(?:ne )?(?:change|touche|modifie)[rz]? (?:rien|pas)|sans (?:rien )?(?:changer|toucher|modifier)|leave it (?:as|alone))\b/;
const OPINION = /\b(?:your (?:opinion|thoughts|take)|what (?:do )?you think|(?:ton|votre) (?:avis|opinion)|ce que (?:tu|vous) (?:en )?pens\w*)\b/;

function sentence(words: string): Said {
  if (TELL_ME.test(words)) return "wish";
  const bare = words.replace(PLEASE, "");
  const polite = bare !== words;
  if (!bare || TALK.test(bare)) return "talk";
  if (COMMANDS.test(bare)) return "command";
  if (ASKS.test(bare)) return "question";
  if (TELLS.test(bare)) return "tell";
  if (SUBJECT.test(bare)) return /\?\s*$/.test(words) || ASKS_LATER.test(bare) || WONDERS.test(bare) ? "question" : "fact";
  return /\?\s*$/.test(words) && !polite ? "question" : "order";
}

const plain = (text: string): string => fold(text).trim().replace(/’/g, "'");
const sentencesOf = (whole: string): string[] => (whole.match(/[^.?!;\n]+(?:[.?!;\n]+(?!\s|$)[^.?!;\n]+)*[.?!;]*/g) ?? []).map((one) => one.trim()).filter((one) => /\w/.test(one));

/** What a message wants of the open document: an « order » or a « fact » may change it, a « wish » is for a thing. */
export function saidOf(text: string): Said {
  const whole = plain(text);
  if (HANDS_OFF.test(whole) && OPINION.test(whole)) return "question";
  const kinds = sentencesOf(whole).map(sentence);
  return (["order", "command", "question", "tell", "wish", "fact"] as const).find((kind) => kinds.includes(kind)) ?? "talk";
}

/** What the program itself is told to do, without the politeness: « Oops. Please undo that » gives « undo that ». */
export function commandIn(text: string): string | null {
  if (saidOf(text) !== "command") return null;
  return sentencesOf(plain(text)).find((one) => sentence(one) === "command")!.replace(PLEASE, "");
}

/** Something is not as it was, or not as it should be: « the bus is 105, not 95 », « il manque un zéro ». */
const CORRECTS = /\b(?:not|isn't|aren't|wasn't|no longer|instead|actually|should|supposed|wrong|mistake|typo|missing|moved|changed|became|now|pas|plus|en fait|plutot|devrait|cense\w*|erreur|faute|mauvais\w*|manque\w*|de trop|change|demenage|devenu\w*|maintenant|desormais|too|trop|still|forgot\w*|oublie\w*|misspel\w*|faudrait|remise?s?|postponed|reporte\w*)\b/;
const stems = (text: string): Set<string> => new Set((fold(text).match(/[\p{L}]{4,}|\d+/gu) ?? []).map((word) => word.slice(0, 5)));

/** « The hall is closed on Sundays » beside a text about the hall; « my mother is in the hospital » is a person talking. */
export function isAbout(text: string, open: string): boolean {
  if (CORRECTS.test(plain(text))) return true;
  const known = stems(open);
  return [...stems(text)].some((word) => known.has(word));
}
