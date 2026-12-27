import { evened } from "./whom.js";

/** The name that the maker of a form gave to a field may be long: « Child 1. Date of birth. Year, 4 digits. Month, 2 digits. » */

/** « No. ass. maladie », « Apt. No. »: a dot that ends no sentence. */
const SHORT = /(?:^|[\s.(/])(?:no|num|t[ée]l|cell?|bur|trav|dom|r[ée]s|apt|app|ass|soc|ext|st|mr|mrs|ms|dr|mme|prov|adr|ex|exp|dept|u\.s|e\.g|p\.\s?ex)$/i;

function sentences(label: string): string[] {
  const out: string[] = [];
  let from = 0;
  for (const end of label.matchAll(/[.:;]+,?\s+(?=\(?[\p{Lu}\d«"])/gu)) {
    const said = label.slice(from, end.index);
    if (SHORT.test(said)) continue;
    out.push(said);
    from = end.index + end[0].length;
  }
  return [...out, label.slice(from)];
}

/** « Year, 4 digits », « if any »: how to write it, and not what. */
const HINT = new RegExp(
  "^(?:(?:(?:the )?(?:year|month|day)|(?:l')?annee|(?:le )?(?:mois|jour))s?,? \\d.*|(?:up to|jusqu'a|maximum|max|minimum) .*|\\d+ (?:digits?|chiffres?|characters?|caracteres?|letters|lettres)\\b.*|if any|if applicable|s'il y a lieu|si applicable|le cas echeant" +
    "|optional|facultatif|required|obligatoire|(?:see|read|voir|lire|consulte[rz]) .*|(?:pa(?:r )?exemple|for example)\\b.*|remaining .*|(?:an? )?(?:entry|answer|reponse) (?:is |est )?(?:required|requise|obligatoire))$",
);
/** « First name, 20 characters », « Date of birth as 2-digit month … », « State from the drop-down list ». */
const HOW_IT_IS_WRITTEN = new RegExp(
  ",? (?:if|si) (?:(?:it|elle|il) (?:is|est) )?different.*$|,? (?:up to |jusqu'a |maximum |max )?\\d+ (?:digits?|chiffres?|characters?|caracteres?)\\b.*$|,? as (?:a )?\\d.*$|,? if (?:any|applicable)$|,? s'il y a lieu$|,? if outside .*$" +
    "| (?:from|in) the (?:drop.?down|list|menu)\\b.*$| (?:a partir (?:de la|du)|dans (?:la|le)) (?:liste|menu)\\b.*$|,? (?:from|de la) section \\d+$" +
    "| inscrite?s? (?:dans|sur) (?:le|votre) passeport$| (?:as )?(?:it appears|shown|written) (?:in|on) (?:the |your )?passport$",
);

export const bare = (text: string): string =>
  evened(text)
    // « Phone (work) » is the phone at work.
    .replace(/\b((?:tele)?phone(?: number)?) \((home|work|business|cell|mobile|other)\)/g, "$2 $1")
    .replace(/\((travail|bureau|maison|domicile|residence|cellulaire|mobile|autre)\)/g, " $1 ")
    // One that never ends is a sentence of the page.
    .replace(/\([^()]{0,300}\)/g, " ")
    .replace(/\([^)]{0,300}\)|\([^)]{0,40}$/g, " ")
    // « ☐ Mr ☐ Mrs Name »
    .replace(/[☐□❏❑] ?\S+/gu, " ")
    .replace(/^(?:\(?(?:\d{1,2}(?:\.\d{1,2})*|[a-z])[.)]\s+)+/, "")
    .replace(/\s+/g, " ")
    .replace(/^[\s:;,.?!…_/)}-]+|[\s:;,.?!…_/-]+$/g, "");

/** « 4a Mailing address », « 1 a Your name », and not « 2e contact ». */
const LINE_NUMBER = /^\d{1,2}(?:\.\d{1,2})?(?: ?[a-df-z])?\s+(?=[a-z]{3})/;
/** A paragraph that explains: what it asks is said first. */
const PROSE = 90;

export interface Pieces {
  /** What is asked: the last thing said. */
  own: string;
  /** What was said before it: « Child 1 », « Mailing address ». */
  about: string;
}

/** What a label asks, apart from what it is about and from how to write it. */
export function piecesOf(label: string): Pieces {
  const said = sentences(label.replace(/\s+/g, " ").trim())
    .map(bare)
    .filter((one) => !HINT.test(one))
    .map((one) => one.replace(LINE_NUMBER, "").replace(HOW_IT_IS_WRITTEN, "").trim())
    // « Section 1. », « 3. »: a number, and nothing asked.
    // « Address. If you have a P.O. box, see page 2. », and not « If yes, give the name of the club. Town ».
    .filter((one, i, all) => i === 0 || (i < all.length - 1 && /\bn(?:ame|om)s?\b/.test(one)) || !/^(?:if|si|s'il) /.test(one))
    .filter((one) => one && !/^(?:\d{1,2}(?:\.(?:\d{1,2}|[a-z]))?|(?:section|step|part|option|etape|partie|line|ligne|list) ?[a-z\d]{0,2})$/.test(one));
  if (said.some((one) => one.length > PROSE)) return { own: said[0]!.split(/ [–—] /)[0]!, about: "" };
  return { own: said.at(-1) ?? "", about: said.slice(0, -1).join(". ") };
}

const DAY = /(?:yyyy|aaaa|yy|aa|dd|jj|mm) ?([./ -]?) ?(?:yyyy|aaaa|dd|jj|mm) ?\1 ?(?:yyyy|aaaa|yy|aa|dd|jj|mm)/i;
const IN_WORDS = /\b(year|annee|month|mois|day|jour) ?([/-]) ?(year|annee|month|mois|day|jour) ?\2 ?(year|annee|month|mois|day|jour)\b/;
const IN_DIGITS = /(?:year|annee)\W{1,3}4\b.{1,30}(?:month|mois)\W{1,3}2\b.{1,30}(?:day|jour)\W{1,3}2\b/;
/** How the form wants its dates, in one of the names of a field: « (jj/mm/aaaa) », « Year, 4 digits. Month, 2 digits … ». */
export function dayForm(label: string): string {
  const said = DAY.exec(label)?.[0].replace(/ ?([./-]) ?/g, "$1");
  // « (month / day / year) »
  const words = IN_WORDS.exec(evened(label));
  const letters = (word: string): string => (/^[ya]/.test(word) ? "yyyy" : /^m/.test(word) ? "mm" : "dd");
  return said ?? (words ? [words[1]!, words[3]!, words[4]!].map(letters).join(words[2]) : IN_DIGITS.test(evened(label)) ? "yyyymmdd" : "");
}
