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
/** « My account is 815-30800-1234567 ». */
const ACCOUNT = /\b(?:accounts?|acct|comptes?)\b[^.!?\d]{0,24}(\d(?:[ .\u00a0\u202f-]?\d){6,})/;
/** « Le Québec compte 8 900 000 habitants », a phone, a day. */
const NO_ACCOUNT = /^(?:\d{1,3}(?:[ .\u00a0\u202f]\d{3})+|(?:1[ .-])?\d{3}[ .-]\d{3}[ .-]\d{4}|\d{4}-\d{2}-\d{2})$/;
/** What a login writes after « pass »: letters and figures in one word. */
const PASS = /\bpass(?:\s*[:=]|\s+is)?\s+(?=\S*\d)(?=\S*[a-z])\S{5,}/;
/** « The code of the door is 4821 »: a code opens something, unless it names a place, a thing or a colour. */
const CODE = /\b(?:(\p{L}+)[ -])?(?:code|combination|combinaison)\b(?:([^.!?\d]{0,40}?)(?:[:=]|\b(?:is|est|c'est|it's)\b)|( (?:for|of|to|d'|de |du )[^.!?\d]{0,30}?))?\s*(?:le |the |now )?[«“"#*]?\s*(?:(?:\d[ -]?){4,10}|(?=[a-z]*\d)[a-z\d]{4,10})(?![a-z\d])/gu;
const NO_LOCK = /\b(?:postal|zip|area|regional|region|country|pays|city|ville|project|projet|product|produit|item|article|stock|part|colou?r|couleur|paint|peinture|course|cours|class|classe|budget|cost|tax|taxe|job|poste|emploi|department|service|order|commande|invoice|facture|error|erreur|flight|vol|promo|promotion|discount|rabais|coupon|sort|activity|activite|conduct|conduite|ethics|ethique|deontologie)\b/;
const opens = (said: string): boolean => [...said.matchAll(CODE)].some(([, of = "", more = "", whose = ""]) => !NO_LOCK.test(`${of} ${more} ${whose}`));
/** « The safe opens with 12-34-56 », « pour ouvrir le garage : 7319 », « dial 4821 at the gate »: a code, without the word. */
const LOCK = "\\b(?:safe|vault|(?:pad)?lock|doors?|gates?|garage|alarm|locker|cabinet|coffre(?:-fort)?|cadenas|serrure|portes?|portail|barriere|alarme|casier|entrance|entree)\\b";
const KEY = "(?:\\d[ -]?){3,7}\\d(?![ -]?[\\d:]|[.,]\\d)";
const DIAL = "\\b(?:dial|type|enter|press|punch(?: in)?|key in|use|compose[rz]?|tape[rz]?|fai(?:s|tes|re)|entre[rz]?|utilise[rz]?)";
const OPENED = new RegExp(
  `${LOCK}[^.!?\\d]{0,40}\\b(?:with|using|avec)\\b[^.!?\\d]{0,8}${KEY}|\\b(?:open|unlock|disarm|ouvrir|deverrouiller|desarmer)\\b[^.!?\\d]{0,20}${LOCK}[^.!?\\d]{0,12}(?:[:=,]|${DIAL}) ?(?:the |le )?${KEY}` +
    `|${DIAL} (?:the |le )?${KEY} (?:at|for|to|on|in|a|au|aux|pour|sur|dans)\\b[^.!?\\d]{0,24}${LOCK}`,
);
/** « Accès au wifi : tulipe88 »: one word after the colon, or one that holds letters and figures. */
const WIFI = /\b(?:wi-?fi|sans[- ]fil)\b(?:[^.!?:=]{0,30}[:=]\s*[«“"]?\s*\S{5,}\s*[»”"]?\s*[.!]?$|[^.!?]{0,30}\s(?!\d+(?:[mg]b|[mg]hz))(?=\S*\d)(?=\S*[a-z])[a-z\d_-]{6,}(?=[\s.,!?]|$))/;
/** « My password is … », « NIP : … »: the thing itself comes. « I forget my password » tells nothing. */
const COMES = /^[^.!?]{0,40}?(?::|=|\b(?:is|are|est|sont|c'est|it's)\b|\d)/;

export function isSecret(text: string): boolean {
  const said = fold(text);
  if (IBAN.test(said) || HEALTH_CARD.test(said)) return true;
  if ([...text.matchAll(RUNS)].map(([run]) => digits(run)).some((run) => (run.length === 9 || (run.length >= 13 && run.length <= 19)) && checks(run))) return true;
  const account = ACCOUNT.exec(said)?.[1];
  if ((account && !NO_ACCOUNT.test(account)) || PASS.test(said) || opens(said) || OPENED.test(said) || WIFI.test(said)) return true;
  const named = BY_NAME.exec(said);
  return named !== null && COMES.test(said.slice(named.index + named[0].length));
}
