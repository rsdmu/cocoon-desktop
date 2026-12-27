import { courtesy, story } from "../compare/told.js";
import { filesNamed, marked } from "../compare/said.js";
import { PLEASE } from "../orders.js";
import { factsSaid, type Fact } from "./facts.js";

const FILL = /^(?:(?:help (?:me|us) (?:to )?|aide[rz]?(?:[- ](?:moi|nous))? a |(?:j'aimerais|je voudrais|j'aurais besoin) que (?:tu|vous) (?:me |nous )?|i (?:want|need|have) to |je (?:veux|dois|voudrais|souhaite|vais) |j'(?:aimerais|ai besoin de|ai a) |il (?:me |nous )?faut )?(?:(?:(?:auto-?|pre-?)?(?:fill|filling)(?: (?:in|out|up|this in|this out|it in|it out))?|populate|(?:pre-?)?remplis(?:se[rsz]|siez)?|remplir|remplissez)|(complete[rz]?|completer|finish|finis(?:se[rz])?|termine[rz]?))(?:[- ](?:moi|nous|le|la|les|for me|for us))*)(?![a-z0-9])/;
/** What is filled, and nothing else: « a table », « a glass » are not here. */
const FORM = "(?:forms?|formulaires?|fiches?|questionnaires?|applications?|registrations?|enrolments?|blanks?|fields?|blank fields|empty fields|spaces?|gaps?|champs?|cases?|espaces?|blancs?|trous|templates?|gabarits?|modeles?|@[01])";
const LITTLE = "(?:the|this|that|these|my|our|a(?! (?:partir|l'aide|ma place))|an|it|in|on|of|all|out|every|empty|missing|remaining|other|rest|attached|open|above|below|here|word|pdf|document|file|request|claim|permit|school|camp|job|le|la|les|l'|ce|cet|cette|ces|mon|ma|mes|notre|nos|un|une|de|du|des|d'|vides?|manquante?s?|restante?s?|autres?|joints?|jointe|ci-jointe?|ouverte?|demande|fichier|inscription|adhesion|ecole|emploi|tout|toute|tous|toutes|ici)";
const OBJECT = new RegExp(`^(?: ?(?:[dl]')?(?:${FORM}|${LITTLE})(?![a-z0-9]))+`);
/** « Fill in what you can », « remplis ce que tu peux ». */
const ALL_YOU_CAN = /^ (?:(?:what(?:ever)?|everything|all|as much as)(?: that)? you (?:can|know|find)|(?:tout )?ce que (?:tu|vous) (?:peux|pouvez|sais|savez|trouves|trouvez))(?: (?:in|of|on|from|dans|de|sur)(?= ))?/;
/** « I need this form filled out », « peux-tu me rendre ce formulaire rempli ». */
const FILLED = /^(?:i (?:need|want|would like)|i'd like|we need|get|have|can i (?:get|have)|j'ai besoin (?:de|que)|je (?:veux|voudrais)|j'aimerais(?: avoir)?)(?= )/;
const DONE = /^ (?:to be |be |soit |entierement )?(?:filled|completed|rempli|complete)(?: (?:in|out|up))?(?![a-z0-9])/;
/** « Fill in as much of the form as you can », « remplis le plus de champs possible ». */
const AS_MUCH = /^ (?:as much|as many|(?:le )?(?:plus|maximum)(?: possible)?)(?= (?:d'|(?:of|fields|blanks|de|ce|cette|le|la|les)(?![a-z])))/;
const AS_CAN = /^ (?:as you can|as possible|possible)(?![a-z0-9])/;
/** « Use my CV to fill in the form », « put my details in this form ». */
const USE = /^(?:use|using|take|utilise[rz]?|prend(?:s|re|ez)|avec|with|from|a partir de)(?![a-z0-9])/;
const PUT = /^(?:put|enter|write|copy|add|insert|mets|met(?:s|tre|tez)|inscri(?:s|re|vez)|entre[rz]?|copie[rz]?|reporte[rz]?|ajoute[rz]?|ecri(?:s|re|vez))(?![a-z0-9])/;
/** What is done anyway. */
const REST = /^(?:,? ?(?:and|but|et|mais) )?,? ?(?:(?:please )?leave (?:the (?:rest|others?)|(?:what|anything) (?:you )?(?:don't know|do not know|can't find|is missing)) (?:empty|blank|alone)|(?:laisse[rz]?) (?:le reste|les autres|ce qui manque|ce que (?:tu|vous) ne (?:sais|savez|trouves|trouvez) pas) (?:vides?|en blanc)|(?:for me|for us|pour moi|pour nous|a ma place|avec|with it|on my behalf|as (?:much|many|best|well|far) as (?:you can|possible)|autant que possible|le plus possible|le mieux possible|du mieux que (?:tu peux|vous pouvez)))(?![a-z0-9])/;
const NAMES_FORM = new RegExp(`(?<![a-z0-9@])${FORM}(?![a-z0-9])`);
const WITH = /^,? ?(?:with|using|from|based on|out of|according to|thanks to|and use|avec|a partir de|d'apres|selon|en utilisant|en te basant sur|en vous basant sur|a l'aide de|grace a|et utilise[rz]?)(?![a-z0-9])/;
const SOURCES = "(?:cv|resume|curriculum|vitae|info|infos|information|informations|details?|data|facts?|answers?|notes?|profile?|profil|renseignements?|coordonnees|donnees|reponses?|files?|fichiers?|documents?|letters?|lettres?|emails?|e-mails?|courriels?|pieces?|jointes?|passport|licen[cs]e|card|carte|sheets?|feuilles?|others?|what|is|you|have|found|find|know|ce|que|qui|tu|as|sais|vous|avez|savez|est|se|trouve|dans|in|there|il|y|a|@[01]|personal|personnel(?:le)?s?|contact|below|above|following|suivante?s?|ci-dessous|ci-dessus|i|gave|give|sent|send|here|about|me|you|sur|moi|j'ai|t'ai|donne|donnee?s|envoyee?s?)";
const FROM = new RegExp(`^(?: ?(?:[dl]')?(?:${SOURCES}|${LITTLE}|and|et|\\+|,)(?![a-z0-9]))+`);
const END = /^[\s.!?,;:]*(?:(?:please|pls|svp|stp|s'il (?:te|vous) plait|for me|pour moi|now|maintenant|today|aujourd'hui)[\s.!?,;:]*)*$/;
const MOST = 1500;

/** One sentence that asks to fill a form, and says no more than with what. `sure`: it names a form. */
function asks(text: string): { sure: boolean } | null {
  let rest = text.slice(courtesy(text)).replace(/^[\s,!.]+/, "").replace(PLEASE, "").trim();
  const put = PUT.exec(rest);
  if (put) {
    const what = FROM.exec(rest.slice(put[0].length))?.[0] ?? "";
    // The words of a source hold « in this »: the form is what comes after the last « in ».
    const at = /^(.*) (?:in|into|on|onto|dans|sur)( .*)$/.exec(rest.slice(put[0].length));
    const form = at && OBJECT.exec(at[2]!)?.[0];
    return what && form && NAMES_FORM.test(form) && /@|(?:info|detail|data|donnee|renseignement|coordonnee|answer|reponse|cv)/.test(what) && END.test(at[2]!.slice(form.length)) ? { sure: true } : null;
  }
  const use = USE.exec(rest);
  if (use) {
    const from = FROM.exec(rest.slice(use[0].length))?.[0] ?? "";
    const then = /^ ?,? ?(?:to|and|pour|et)? ?/.exec(rest.slice(use[0].length + from.length))![0];
    if (!from) return null;
    rest = rest.slice(use[0].length + from.length + then.length);
  }
  const wish = FILLED.exec(rest)?.[0].length ?? 0;
  const thing = wish ? OBJECT.exec(rest.slice(wish))?.[0] ?? "" : "";
  const done = DONE.exec(rest.slice(wish + thing.length))?.[0];
  if (done && NAMES_FORM.test(thing)) return endsWell(rest.slice(wish + thing.length + done.length)) ? { sure: true } : null;
  const fill = FILL.exec(rest);
  if (!fill) return null;
  rest = rest.slice(fill[0].length).replace(AS_MUCH, "");
  rest = rest.replace(ALL_YOU_CAN, "");
  const object = OBJECT.exec(rest)?.[0] ?? "";
  const sure = NAMES_FORM.test(object);
  // « Complete my letter » is to write.
  if (fill[1] && !sure) return null;
  return endsWell(rest.slice(object.length)) ? { sure } : null;
}

/** After « fill in this form »: with what, and nothing else but polite words. */
function endsWell(after: string): boolean {
  let rest = after.replace(/^ (?:for (?:me|us)|pour (?:moi|nous))(?![a-z0-9])/, "").replace(AS_CAN, "");
  for (let from = WITH.exec(rest); from; from = WITH.exec(rest)) {
    const what = rest.slice(from[0].length);
    const length = Math.max(FROM.exec(what)?.[0].length ?? 0, filesNamed(what));
    if (!length) break;
    rest = what.slice(length);
  }
  rest = rest.replace(REST, "");
  rest = rest.slice(/^[ ,]*/.exec(rest)![0].length);
  rest = rest.slice(courtesy(rest));
  return END.test(rest);
}

export const mayAskToFill = (request: string): boolean => request.length <= MOST && /\b(?:fill|filling|populate|compl[eèé]t|(?:pr[ée])?rempli[rs]|autofill|prefill|finish|fini|termin|(?:put|enter|write|copy|add|insert|me[ts]|mettre|mettez|inscri|entre|copie|reporte|ajoute|[ée]cri)\w*\b.{1,200}\b(?:form|formulaire|fiche|questionnaire))/i.test(request);

/** The sentences of a request, and what is said of oneself after a comma: « Fill in this form, my phone is … ». */
const SENTENCES = /\n+|(?<=[.!?;])\s+|,\s+(?=(?:my|our|mon|ma|mes|notre|nos|i am called|je m['’]appelle)\s)|\s+(?:and|et)\s+(?=(?:my|our|mon|ma|mes|notre|nos)\s)|,\s+(?=\p{L}[\p{L} ]{1,30}\s?:\s)/iu;

/** « My phone is 514 555-0199. »: only answers, perhaps to what a form left empty. */
export const maySayMore = (request: string): boolean => request.length <= MOST && factsSaid(request).length > 0;

export interface Filling {
  /** It names a form. */
  sure: boolean;
  /** It asks to fill; else it only gives answers. */
  asked: boolean;
  said: Fact[];
}

/**
 * Is it to fill in a form, and nothing else? The rest may only be polite, say where the files come from, or give answers
 * that the form asks for (`wanted`). « … and send it to the school » asks for more, and gets the ordinary answer.
 */
export function asksToFill(request: string, names: readonly string[], wanted: (fact: Fact) => boolean): Filling | null {
  if (request.length > MOST) return null;
  let [filled, sure] = [false, false];
  const said: Fact[] = [];
  for (const sentence of request.split(SENTENCES)) {
    const text = marked(sentence, names);
    if (!/[a-z0-9@]/.test(text)) continue;
    const ask = asks(text);
    if (ask) {
      filled = true;
      sure ||= ask.sure;
      continue;
    }
    const facts = factsSaid(sentence).filter(wanted);
    const told = Math.max(courtesy(text), story(text));
    if (facts.length) said.push(...facts);
    else if (!told || !END.test(text.slice(told))) return null;
  }
  return filled || said.length ? { sure, asked: filled, said } : null;
}
