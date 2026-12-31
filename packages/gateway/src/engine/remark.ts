import { fold } from "./language.js";

const HOW = "(?:long|lengthy|wordy|short|brief|formal|informal|familiar|casual|warm|cold|friendly|stiff|dry|harsh|hard|soft|polite|direct|blunt|heavy|vague|simple|complicated|complex|serious|clear|personal|longue?s?|courte?s?|formel\\w*|famili\\w*|chaleureu\\w*|froide?s?|amica\\w*|raides?|sec|secs|seches?|dure?s?|dou(?:x|ce|ces)|polie?s?|directe?s?|lourde?s?|vagues?|simples?|complique\\w*|serieu\\w*|claire?s?|personnel\\w*)";
const SOME = "(?:(?:it's|it is|this is|that's|c'est|ca reste|still|really|much|way|far|a bit|a little|quite|rather|encore|toujours|vraiment|beaucoup|bien|un peu) )*";
/** The open text itself. « The contract is more than one page » speaks of another. */
const TEXT = "(?:e-?mail|letter|text|draft|note|message|reply|document|version|notice|lettre|texte|courriel|brouillon|mot|reponse|avis)";
const IT = `(?:it|this|that|(?:the|this|my) ${TEXT}|ca|cela|elle|il|(?:la|le|cette|ce|ma|mon) ${TEXT})`;
const PAGE = "(?:(?:one|a|a single|half a|1|une|une seule|une demi)[ -]page)";
/** « Too long », « still not warm enough », « trop sec »: of the text that is open, and it is to be put right. */
const TOO = new RegExp(`^${SOME}(?:(?:too|trop) (?:\\w+ )?${HOW}|not (?:\\w+ )?${HOW} enough|pas (?:encore |vraiment )?assez ${HOW})(?: yet| still| encore| pour le moment)?$`);
/** « One page at most », « it has to fit on one page », « il faut que ça tienne sur une page ». */
const MOST = new RegExp(`^(?:(?:in|on|en|sur) )?${PAGE} (?:at (?:the )?most|max|maximum|or less|no more|pas plus|au (?:plus|maximum)|tout au plus|maxi)$|^(?:no more than|not more than|maximum|max|at most|pas plus d'|au plus|maximum) ?${PAGE}$`);
const FITS = new RegExp(`^(?:${IT} )?(?:(?:has|needs|ought) to|must|should|doit|devrait) (?:fit|hold|be|tenir|entrer|faire) (?:(?:on|in|into|within|en|sur|dans) )?${PAGE}(?: (?:at most|max|maximum|au plus))?$|^il faut que (?:ca|cela|ce|elle|la lettre|le texte|le courriel) (?:tienne|entre|fasse|soit) (?:(?:en|sur|dans) )?${PAGE}(?: (?:au plus|maximum))?$`);
/** « It doesn't fit on one page », « ça dépasse une page ». */
const OVER = new RegExp(
  `^(?:${IT} )?(?:still |toujours )?(?:(?:does not|doesn't|doesnt|do not|don't|will not|won't) (?:fit|hold) (?:on|in|into) |(?:is|runs|goes|takes) (?:still )?(?:over|more than|longer than|beyond) |(?:ne )?(?:tient|rentre|entre) (?:toujours |encore )?pas (?:sur|en|dans) |(?:depasse|deborde)(?: encore| toujours)? (?:de |d')?|(?:fait|prend|est) (?:encore |toujours )?plus (?:long\\w* )?(?:d'|qu'|que ))${PAGE}$|^(?:it's|c'est) (?:still |encore |toujours )?(?:over|more than|longer than|plus d'|plus long\\w* qu')\\s?${PAGE}$`,
);
/** « Half a page, not more »: one limit, cut in two by its comma. */
const NO_MORE = /page\s*,\s*(?:and )?(?:not?(?: any)? (?:more|longer)|nothing more|pas (?:davantage|plus(?: longue?)?)|max(?:imum)?|at (?:the )?most|au (?:plus|maximum))\b/g;
/** « Much too long, half a page »: only beside one of the others. */
const ALONE = new RegExp(`^${PAGE}$`);
const KIND = /^(?:please|thanks|thank you|svp|s'il (?:te|vous) plait|merci|sorry|desolee?|hmm+|mmh?|ok|okay|no|non)$/;

/**
 * « Too long, one page at most », with nothing else in the message: a remark on the open text is an order to change it.
 * A question is none, and neither is a remark on something else (« the meeting was too long »).
 */
export function isRemark(text: string): boolean {
  if (text.includes("?")) return false;
  const clauses = fold(text).replace(NO_MORE, "page at most").split(/[,;:.!…\n]+/).map((one) => one.replace(/\b(?:please|svp|s'il (?:te|vous) plait)\b/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean);
  const said = clauses.filter((one) => !KIND.test(one));
  const remarks = said.filter((one) => [TOO, MOST, FITS, OVER].some((remark) => remark.test(one)));
  return remarks.length > 0 && said.every((one) => remarks.includes(one) || ALONE.test(one));
}
