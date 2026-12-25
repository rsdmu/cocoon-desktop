import { fold } from "./language.js";

/**
 * With a document open, what is not a question or small talk is about the document. The verbs that
 * can be asked of a text have no end (« thin it out », « tutoie-la »), so they are not listed: what
 * is listed is what a sentence that asks nothing starts with, and that is short.
 */
export type Said = "order" | "question" | "wish" | "fact" | "talk";

/** Politeness before a verb: « could you », « j'aimerais que tu ». */
const PLEASE = /^(?:(?:please|pls|plz|also|then|and|but|so|now|ok|okay|hi|hello|hey|yes|no|oh|actually|svp|stp|s'il (?:te|vous) plait|bonjour|salut|allo|oui|non|et|puis|pis|mais|donc|alors|maintenant|aussi|en fait|finalement|(?:can|could|would|will|can't|couldn't) (?:you|u|we)(?: please| maybe| just| also)?|(?:do|would) you mind|(?:est-ce que )?(?:tu|vous) (?:peux|peut|pourrais|pouvez|pourriez|veux|voudrais|voulez)|(?:peux|peut|pourrais|veux|voudrais)[- ]tu|(?:pouvez|pourriez|voulez|voudriez)[- ]vous|(?:i|we)(?:'d| would) like (?:you )?to|(?:i|we) (?:want|need) (?:you )?to|(?:just|maybe|simply)|(?:il )?(?:faut|faudrait|faudra)|(?:me|nous|m')(?= ?\w))(?:[\s,:!.]+|(?<=')))+/;

/** What starts a sentence that gives a fact or a feeling, not an order. */
const SUBJECT = /^(?:i|we|you|he|she|it|they|this|that|these|those|there|the|an?|my|our|your|his|her|their|its|some|every|everyone|everybody|nobody|no one|one|people|je|j'|tu|t'|il|elle|on|nous|vous|ils|elles|ce|c'|ca|cela|ceci|cet|cette|ces|le|la|les|l'|une?|des|du|mon|ma|mes|ton|ta|tes|son|sa|ses|notre|nos|votre|vos|leurs?|y (?:a|en)|il y a|chaque|tout le monde|personne)(?:\b|(?<='))/;

const ASKS = /^(?:what|who|whom|whose|when|where|why|how|which|is|are|was|were|do|does|did|has|have|had|should|shall|may|might|am|any|anything|qui|que|qu'|quoi|quand|ou|pourquoi|comment|combien|quel\w*|lequel|laquelle|lesquel\w*|est-ce|est-il|est-elle|y a-t-il|a-t-on|as-tu|avez-vous|penses-tu|pensez-vous|crois-tu|sais-tu|savez-vous|a quoi|explain|explique[rz]?|tell|dis|dites|show me|montre[rz]?[- ]moi|remind|rappelle[- ]moi|list|liste[rz]?|count|compte[rz]?|check|verifie[rz]?|find|cherche[rz]?|trouve[rz]?|compare[rz]?|look|regarde[rz]?|read|lis|relis|guess|devine|summari[sz]e|sum up|resume[rz]?|help me (?:understand|see)|aide[- ]moi a (?:comprendre|voir)|know|understand|savoir|comprendre|wondering|curious|question|est ce qu\w*|\w+-(?:tu|vous|t-(?:il|elle|on)|ils?|elles?|on))\b/;
/** « Y en a combien », « c'est qui »: the word that asks stands later. */
const ASKS_LATER = /\b(?:combien|quand|quel(?:le)?s?|pourquoi|comment|c'est (?:qui|quoi|ou)|how (?:many|much|long|come)|(?:tu|vous|you) (?:penses?|pensez|crois|croyez|trouves?|trouvez|think|reckon|know|sais|savez))\b/;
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
  if (ASKS.test(bare)) return "question";
  if (SUBJECT.test(bare)) return /\?\s*$/.test(words) || ASKS_LATER.test(bare) || WONDERS.test(bare) ? "question" : "fact";
  return /\?\s*$/.test(words) && !polite ? "question" : "order";
}

/** What a message wants of the open document: « order » and « fact » change it, a « wish » is for a thing. */
export function saidOf(text: string): Said {
  const whole = fold(text).trim().replace(/’/g, "'");
  if (HANDS_OFF.test(whole) && OPINION.test(whole)) return "question";
  const kinds = (whole.match(/[^.?!;\n]+(?:[.?!;\n]+(?!\s|$)[^.?!;\n]+)*[.?!;]*/g) ?? []).map((one) => one.trim()).filter((one) => /\w/.test(one)).map(sentence);
  return (["order", "question", "wish", "fact"] as const).find((kind) => kinds.includes(kind)) ?? "talk";
}
