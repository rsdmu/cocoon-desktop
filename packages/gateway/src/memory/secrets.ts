import { fold } from "../engine/language.js";

/** What is never kept, whatever the person asks: a list that comes back in each conversation is no place for it. */

const digits = (text: string): string => text.replace(/\D/g, "");

/** The last digit of a card number and of a social insurance number answers for the others. */
function checks(number: string): boolean {
  const sum = [...number].reverse().reduce((all, one, i) => {
    const twice = Number(one) * (i % 2 ? 2 : 1);
    return all + (twice > 9 ? twice - 9 : twice);
  }, 0);
  return sum % 10 === 0;
}

const RUNS = /\d(?:[ .\u00a0\u202f-]?\d){7,}/g;
const IBAN = /\b[a-z]{2}\d{2}(?: ?[a-z0-9]{4}){3,7}(?: ?[a-z0-9]{1,3})?\b/;
/** « ROYM 8803 1412 »: a health card of Québec. */
const HEALTH_CARD = /\b[a-z]{4} ?\d{4} ?\d{4}\b/;
const BY_NAME = new RegExp(
  "\\b(?:pass ?(?:word|code|phrase)s?|pwd|p\\.?i\\.?n\\.?(?: (?:code|number))?|(?:access|security|secret|recovery) (?:code|key)s?|api keys?|cvv|cvc|mots? de passe|mdp|nip|code (?:secret|d'acces|de securite)|cles? secretes?" +
    "|(?:credit|debit|bank) cards?|cartes? (?:de credit|de debit|bancaires?)|(?:bank )?account (?:number|no)|bank account|(?:transit|routing) number|numeros? de (?:compte|carte|transit)|compte (?:bancaire|en banque)" +
    "|social (?:insurance|security)(?: (?:number|no))?|s\\.?i\\.?n\\.? (?:number|is)|ssn|assurance sociale|securite sociale|n\\.a\\.s\\.?|nas)\\b",
);
/** « My password is … », « NIP : … »: the thing itself comes. « I forget my password » tells nothing. */
const COMES = /^[^.!?]{0,40}?(?::|=|\b(?:is|are|est|sont|c'est|it's)\b|\d)/;

export function isSecret(text: string): boolean {
  const said = fold(text);
  if (IBAN.test(said) || HEALTH_CARD.test(said)) return true;
  if ([...text.matchAll(RUNS)].map(([run]) => digits(run)).some((run) => (run.length === 9 || (run.length >= 13 && run.length <= 19)) && checks(run))) return true;
  const named = BY_NAME.exec(said);
  return named !== null && COMES.test(said.slice(named.index + named[0].length));
}

/** Kept when the person asks for it, and never offered. */
const PRIVATE = /\b(?:health|sick|ill|illness|disease|cancer|diabet\w*|depress\w*|anxi\w*|pregnan\w*|medic\w*|therap\w*|allerg\w*|disab\w*|hiv|religio\w*|church|mosque|synagogue|temple|muslim|christian|jew\w*|catholic|god|pray\w*|gay|lesbian|trans|sexual\w*|vote\w*|politic\w*|union member|immigra\w*|refugee|criminal|arrest\w*|debts?|sante|malad\w*|enceinte|medec\w*|handicap\w*|eglise|mosquee|musulman\w*|chretien\w*|juif|juive|catholique|dieu|pri(?:er|ere)s?|homosexuel\w*|lesbienne|politique|syndi\w*|refugiee?|criminel\w*|dettes?)\b/;
export const isPrivate = (text: string): boolean => PRIVATE.test(fold(text));
