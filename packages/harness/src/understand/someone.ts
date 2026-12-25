import { sentencesOf } from "./demands.js";
import { plain, unaccented } from "./words.js";

const THING =
  "story|stories|truth|time|difference|jokes?|tale|fortune|future|weather|facts?|names?|dates?|prices?|files?|texts?|documents?|lists?|tables?|sheets?|slides?|notes?|letters?|e-?mails?|messages?|reports?|titles?|totals?|questions?|answers?|readers?|audience|world|points?|" +
  "main|fin|suite|place|moins|plus|besoin|debut|haut|bas|propre|heure|fichiers?|textes?|listes?|tableaux?|feuilles?|lettres?|courriels?|rapports?|titres?|verite|histoires?|blagues?|reponses?|lecteurs?";
/** Whoever stands here is spoken to already, or is not somebody. */
const NOBODY = "me|us|you|him|her|them|it|one|yourself|myself|a|an|and|or|if|what|when|where|who|which|why|how|whether|about|more|again|all|anything|something|nothing|this|that|these|those|to|for|in|on|at|from|with|by|as|is|are|not|no|yes|moi|nous|toi|vous|lui|leur|eux|un|une|des|du|de|ce|cet|cette|ces|ca|cela|qui|que|quoi|quand|si|ou|et|en|dans|pour|par|sur|avec|sans|pas|rien|tout|goodness|god";
/** « My landlord », « the parents », « l’équipe ». */
const PEOPLE = `(?:(?:my|our|the|all(?: the)?|every|each|both|mon|ma|mes|notre|nos|le|la|les|tous les|toutes les|chaque) |l')(?!(?:${THING})\\b)[A-Za-z][A-Za-z-]+`;
const NAMED = `(?!(?:${NOBODY})\\b)[A-Z][A-Za-z'.-]+`;
const WHO = `(?:${PEOPLE}|${NAMED})`;
/** After « tell », « remind », « à », a name may have lost its capital: « tell marie I am late ». */
const SOMEBODY = `(?:${PEOPLE}|(?!(?:${NOBODY}|${THING}|my|our|the|mon|ma|mes|notre|nos|le|la|les)\\b)[A-Za-z][A-Za-z'.-]+)`;
const TO_WHOM = `(?:a ${SOMEBODY}|aux? (?!(?:${THING})\\b)[a-z][a-z-]+)`;
const SENT = "(?:notes?|reminders?|updates?|messages?|invitations?|invites?|notice|apology|apologies|thank[- ]you|thanks|confirmation|request|inquiry|heads[- ]up|congratulations|condolences|follow[- ]up|mots?|rappels?|mise a jour|avis|relance|demande|suivi|remerciements?|excuses|felicitations|condoleances)";
const A_FEW = "(?:(?:an?|some|another|my|our|une?|des|mon|ma|mes|nos|notre) )?(?:[a-z-]+ ){0,2}";

const TELLS = new RegExp(
  `^(?:${[
    `(?:tell|remind|ask|inform|notify|warn|thank|congratulate|write(?: in [A-Z][a-z]+)? to|apologi[sz]e to) ${SOMEBODY}`,
    `let ${SOMEBODY} know`,
    `(?:advise|invite|e-?mail|message|contact|confirm (?:with|to)|follow up with|check with) ${WHO}`,
    `(?:previens|prevenez|prevenir|avertis|avertissez|avertir|avise[rz]?|informe[rz]?|remercie[rz]?|felicite[rz]?) ${SOMEBODY}`,
    `(?:invite[rz]?|relance[rz]?|contacte[rz]?|convoque[rz]?) ${WHO}`,
    `(?:dis|dites|dire|rappelle[rz]?|demande[rz]?|annonce[rz]?|confirme[rz]?|(?:ecris|ecrivez|ecrire)(?: en [a-z]+)?|(?:fais|faites|faire|laisse[rz]?) savoir) ${TO_WHOM}`,
    `(?:send|drop) (?:${SOMEBODY} )?${A_FEW}${SENT}`,
    `(?:envoie|envoies|envoyez|envoyer|laisse[rz]?) (?:${TO_WHOM} )?${A_FEW}${SENT}`,
    `(?:write|draft|compose|prepare) ${A_FEW}(?:reminder|update|message|apology|heads[- ]up|follow[- ]up|confirmation|inquiry) (?:to|for) ${SOMEBODY}`,
    `(?:ecris|ecrivez|ecrire|redige[rz]?|prepare[rz]?) ${A_FEW}(?:rappel|message|mise a jour|relance|confirmation|suivi) (?:pour ${WHO}|${TO_WHOM})`,
  ].join("|")})(?![A-Za-z-])`,
);

/** « Tell Marie I am late », « envoie un rappel aux parents »: words for somebody else, whom only a message can reach. */
export function writesToSomeone(request: string): boolean {
  return sentencesOf(request).some((sentence) => {
    const whole = unaccented(sentence.normalize("NFC")).trim();
    // Read with its capitals, for the names, from the first word that is not politeness.
    const said = whole.slice(whole.length - plain(whole).length);
    return TELLS.test(said.charAt(0).toLowerCase() + said.slice(1));
  });
}
