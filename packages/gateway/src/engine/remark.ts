import { fold } from "./language.js";

const HOW = "(?:long|lengthy|wordy|short|brief|formal|informal|familiar|casual|warm|cold|friendly|stiff|dry|harsh|hard|soft|polite|direct|blunt|heavy|vague|simple|complicated|complex|serious|clear|personal|longue?s?|courte?s?|formel\\w*|famili\\w*|chaleureu\\w*|froide?s?|amica\\w*|raides?|sec|secs|seches?|dure?s?|dou(?:x|ce|ces)|polie?s?|directe?s?|lourde?s?|vagues?|simples?|complique\\w*|serieu\\w*|claire?s?|personnel\\w*)";
const SOME = "(?:(?:it's|it is|this is|that's|c'est|ca reste|still|really|much|way|far|a bit|a little|quite|rather|encore|toujours|vraiment|beaucoup|bien|un peu) )*";
const PAGE = "(?:(?:one|a|a single|half a|1|une|une seule|une demi)[ -]page)";
/** « Too long », « still not warm enough », « trop sec »: of the text that is open, and it is to be put right. */
const TOO = new RegExp(`^${SOME}(?:(?:too|trop) (?:\\w+ )?${HOW}|not ${HOW} enough|pas assez ${HOW})$`);
/** « One page at most », « it has to fit on one page », « il faut que ça tienne sur une page ». */
const MOST = new RegExp(`^(?:(?:in|on|en|sur) )?${PAGE} (?:at (?:the )?most|max|maximum|or less|no more|pas plus|au (?:plus|maximum)|tout au plus|maxi)$|^(?:no more than|not more than|maximum|max|at most|pas plus d'|au plus|maximum) ?${PAGE}$`);
const FITS = new RegExp(`^(?:(?:it|this|that|(?:the|this|my) \\w+|ca|cela|elle|il|(?:la|le|cette|ce|ma|mon) \\w+) )?(?:(?:has|needs|ought) to|must|should|doit|devrait) (?:fit|hold|be|tenir|entrer|faire) (?:(?:on|in|into|within|en|sur|dans) )?${PAGE}(?: (?:at most|max|maximum|au plus))?$|^il faut que (?:ca|cela|ce|elle|la lettre|le texte|le courriel) (?:tienne|entre|fasse|soit) (?:(?:en|sur|dans) )?${PAGE}(?: (?:au plus|maximum))?$`);
/** « Much too long, half a page »: only beside one of the others. */
const ALONE = new RegExp(`^${PAGE}$`);
const KIND = /^(?:please|thanks|thank you|svp|s'il (?:te|vous) plait|merci|sorry|desolee?|hmm+|mmh?|ok|okay|no|non)$/;

/**
 * « Too long, one page at most », with nothing else in the message: a remark on the open text is an order to change it.
 * A question is none, and neither is a remark on something else (« the meeting was too long »).
 */
export function isRemark(text: string): boolean {
  if (text.includes("?")) return false;
  const clauses = fold(text).split(/[,;:.!…\n]+/).map((one) => one.replace(/\b(?:please|svp|s'il (?:te|vous) plait)\b/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean);
  const said = clauses.filter((one) => !KIND.test(one));
  const remarks = said.filter((one) => TOO.test(one) || MOST.test(one) || FITS.test(one));
  return remarks.length > 0 && said.every((one) => remarks.includes(one) || ALONE.test(one));
}
