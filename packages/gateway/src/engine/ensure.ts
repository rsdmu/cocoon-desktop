import { fold } from "./language.js";
import { sentencesOf } from "./orders.js";

const POLITELY = /^(?:(?:please|just|and|also|then|but|now|ok|okay|svp|s'il (?:te|vous) plait|et|aussi|puis|mais|alors|surtout|(?:can|could|would|will) you|(?:peux|pourrais)[- ]tu|(?:pouvez|pourriez)[- ]vous|tu peux|vous pouvez|merci de|i (?:want|need) you to|i'd like you to|j'aimerais que tu|je veux que tu)(?=[\s,:]|$)[\s,:]*)+/;
/** « Make sure the hours are in it », « assure-toi que ça finit par mon numéro »: something is to be so in the text. */
const ENSURES = /^(?:(?:make|be) (?:very |really |absolutely |extra )?(?:sure|certain)\b|ensure\b|see to it\b|see (?:that|to)\b|(?:t'|de t'|vous |de vous )?assure(?:r|s|z)?\b(?:[- ](?:toi|vous))?(?= (?:que|qu'|de |d'|bien)|[- ](?:toi|vous))|veille[rz]? (?:bien )?(?:a|au|aux)\b|(?:de )?fai(?:s|tes|re) (?:bien )?en sorte\b|arrange[rz]?[- ](?:toi|vous) pour\b)/;
/** « Make sure you answer in French », « … to save it »: of Cocoon, and not of the text. */
const OF_COCOON = /\b(?:ask|tell|remind|warn|show|send) me\b|\b(?:to|you|you've|it'?s|is) (?:remember|save|saved|print|printed|backed up)\b|\byou (?:always |only |never )?(?:answer|reply|respond|speak|talk|write to me)\b|\b(?:tu|vous) (?:me |ne me )?(?:repond|parle)\w*|\bde (?:me |t'en )?(?:repondre|souvenir|sauvegarder|enregistrer|imprimer)\b|\b(?:sauvegarde|enregistre|imprime)\w*\b/;

/**
 * What else the message says when it wants something to be so in the open text; null when it does not. « Are you sure
 * that… ? » and « how do I make sure… ? » are questions.
 */
export function besidesEnsuring(text: string): string | null {
  const all = sentencesOf(text);
  const isOrder = (one: string): boolean => {
    const said = fold(one).trim().replace(POLITELY, "");
    return ENSURES.test(said) && !OF_COCOON.test(said);
  };
  return all.some(isOrder) ? all.filter((one) => !isOrder(one)).join(" ") : null;
}
