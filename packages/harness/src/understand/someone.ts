import { sentencesOf } from "./demands.js";
import { plain, unaccented } from "./words.js";

const THING =
  "story|stories|truth|time|difference|jokes?|tale|fortune|future|weather|facts?|names?|dates?|prices?|files?|texts?|documents?|lists?|tables?|sheets?|slides?|notes?|letters?|e-?mails?|messages?|reports?|titles?|totals?|questions?|answers?|readers?|audience|world|points?|" +
  "main|fin|suite|place|moins|plus|besoin|debut|haut|bas|propre|heure|fichiers?|textes?|listes?|tableaux?|feuilles?|lettres?|courriels?|rapports?|titres?|verite|histoires?|blagues?|reponses?|lecteurs?|radio|television|tele|micro";
/** Whoever stands here is spoken to already, or is not somebody. */
const NOBODY = "me|us|you|him|her|them|it|one|yourself|myself|a|an|and|or|if|what|when|where|who|which|why|how|whether|about|more|again|all|anything|something|nothing|this|that|these|those|to|for|in|on|at|from|with|by|as|is|are|not|no|yes|moi|nous|toi|vous|lui|leur|eux|un|une|des|du|de|ce|cet|cette|ces|ca|cela|qui|que|quoi|quand|si|ou|et|en|dans|pour|par|sur|avec|sans|pas|rien|tout|goodness|god|cocoon|siri|google|chatgpt";
/** « My landlord », « the parents », « l’équipe ». */
const PEOPLE = `(?:(?:my|our|the|all(?: the)?|every|each|both|mon|ma|mes|notre|nos|le|la|les|tous les|toutes les|chaque) |l')(?!(?:${THING})\\b)[A-Za-z][A-Za-z-]+`;
const NAMED = `(?!(?:${NOBODY}|Cocoon|Siri|Google|ChatGPT)\\b)[A-Z][A-Za-z'.-]+`;
const WHO = `(?:${PEOPLE}|${NAMED})`;
/** What follows a name when a message does: « that… », « if… », « I… », « que… », a comma or a colon. */
const MESSAGE = "(?= (?:that|to|if|whether|about|not to|[Ii]|[Ii]'(?:m|ll|ve|d)|we|we're|we'll|he|she|they|it's|my|our|the|her|his|que|qu'|de|d'|si|pour|je|j'|on|nous)(?![A-Za-z-])|[,:]| :)";
/** Without its capital any word could be a name: « tell marie I am late », but not « ask better questions », « à voix haute ». */
const SMALL = `(?!(?:${NOBODY}|${THING}|children|kids|people|learn|my|our|the|mon|ma|mes|notre|nos|le|la|les|combien)\\b)(?![a-z]+(?:er|ir) ?[,:])[a-z][a-z'.-]+${MESSAGE}`;
const SOMEBODY = `(?:${PEOPLE}|${NAMED}|${SMALL})`;
const TO_WHOM = `(?:a ${SOMEBODY}|aux? (?!(?:${THING})\\b)[a-z][a-z-]+)`;
const SENT = "(?:notes?|reminders?|updates?|messages?|invitations?|invites?|notice|apology|apologies|thank[- ]you|thanks|confirmation|request|inquiry|heads[- ]up|congratulations|condolences|follow[- ]up|mots?|rappels?|mise a jour|avis|relance|demande|suivi|remerciements?|excuses|felicitations|condoleances)";
const A_FEW = "(?:(?:an?|some|another|my|our|une?|des|mon|ma|mes|nos|notre) )?(?:[a-z-]+ ){0,2}";

/** One rule for each way to say it: all in one, the first two requests of the day waited three seconds for it to be prepared. */
const TELLS = [
  `(?:tell|remind|ask|inform|notify|warn|thank|congratulate|write(?: in [A-Z][a-z]+)? to|apologi[sz]e to) ${SOMEBODY}`,
  `let (?:${WHO}|(?!(?:${NOBODY})\\b)[a-z]+) know`,
  `text ${WHO}`,
  `say (?:thanks|thank you|sorry|hello|hi|congratulations|goodbye|yes|no) to ${WHO}`,
  `wish ${WHO} (?:an?|all|good|happy|luck|well)`,
  `souhaite[rz]? (?:[a-z-]+ ){1,4}${TO_WHOM}`,
  `(?:advise|invite|e-?mail|message|contact|confirm (?:with|to)|follow up with|check with) ${WHO}`,
  `(?:previens|prevenez|prevenir|avertis|avertissez|avertir|avise[rz]?|informe[rz]?|remercie[rz]?|felicite[rz]?) ${SOMEBODY}`,
  `(?:invite[rz]?|relance[rz]?|contacte[rz]?|convoque[rz]?) ${WHO}`,
  `(?:dis|dites|dire|rappelle[rz]?|demande[rz]?|annonce[rz]?|confirme[rz]?|(?:ecris|ecrivez|ecrire)(?: en [a-z]+)?|(?:fais|faites|faire|laisse[rz]?) savoir) ${TO_WHOM}`,
  `(?:send|drop) (?:${SOMEBODY} )?${A_FEW}${SENT}`,
  `(?:envoie|envoies|envoyez|envoyer|laisse[rz]?) (?:${TO_WHOM} )?${A_FEW}${SENT}`,
  `(?:write|draft|compose|prepare) ${A_FEW}(?:reminder|update|message|apology|heads[- ]up|follow[- ]up|confirmation|inquiry) (?:to|for) ${SOMEBODY}`,
  `(?:ecris|ecrivez|ecrire|redige[rz]?|prepare[rz]?) ${A_FEW}(?:rappel|message|mise a jour|relance|confirmation|suivi) (?:pour ${WHO}|${TO_WHOM})`,
].map((way) => new RegExp(`^(?:${way})(?![A-Za-z-])`));

/** « Ask Marie what she wants, or should I decide? »: this one is for Cocoon. */
const WONDERS = /\b(?:or|ou) (?:should|shall|can|must|do|is it|est-ce|dois-je|je|bien je)\b[^.!]*\?\s*$/i;

/** « Tell Marie I am late », « envoie un rappel aux parents »: words for somebody else, whom only a message can reach. */
export function writesToSomeone(request: string): boolean {
  return sentencesOf(request).some((sentence) => {
    const whole = unaccented(sentence.normalize("NFC")).trim();
    if (WONDERS.test(whole)) return false;
    // Read with its capitals, for the names, from the first word that is not politeness.
    const said = whole.slice(whole.length - plain(whole).length);
    const words = said.charAt(0).toLowerCase() + said.slice(1);
    return TELLS.some((way) => way.test(words));
  });
}
