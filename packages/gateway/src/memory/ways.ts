import { fold } from "../engine/language.js";

/** Of the lines of the memory, those that say how to write: they go with each text, and only they are offered. */

/** A text, and what it is made of. */
const TEXTS = /\b(?:e-?mails?|letters?|messages?|texts?|reports?|notes?|repl(?:y|ies)|answers?|sentences?|paragraphs?|lists?|bullets?(?: points?)?|headings?|titles?|subjects?|greetings?|closings?|signatures?|sign (?:off|as|with)|tone|emojis?|exclamation (?:marks?|points?)|abbreviations?|jargon|spelling|wording|words?|pages?|courriels?|lettres?|textes?|rapports?|reponses?|phrases?|paragraphes?|listes?|puces|titres?|objets?|salutations?|signe[rz]? (?:avec|comme|de|du)|ton|points? d'exclamation|abreviations?|orthographe|mots?|tu|vous|tutoie\w*|vouvoie\w*|tutoiement|vouvoiement)\b/;
/** What can be put in more ways than one. */
const FORMS = /\b(?:units?|metric|imperial|temperatures?|distances|weights|celsius|fahrenheit|kilomet\w+|miles|kilos?|dates?|24[- ]hour|clock|prices?|amounts?|figures?|numbers?|numerals|decimals?|currenc(?:y|ies)|dollars?|euros?|tax(?:es)?|percent\w*|capitals?|capital letters|(?:upper|lower) ?case|bold|italics?|underlin\w+|fonts?|columns|headers?|quotes|quotation marks|commas?|semi-?colons?|dash(?:es)?|hyphens?|brackets|parenthes[ei]s|contractions?|slang|anglicisms?|acronyms?|metaphors?|humou?r|jokes?|cliches?|compliments?|apolog(?:y|ies)|small talk|introductions?|conclusions?|examples?|sources|first names?|last names?|surnames?|(?:first|second|third) person|pronouns?|inclusive|gender-neutral|active voice|passive voice|format|unites?|metrique|imperiales?|prix|montants?|chiffres?|nombres?|decimales?|devises?|taxes?|pour ?cents?|majuscules?|minuscules?|gras|italique|soulign\w*|polices?|colonnes|guillemets?|virgules?|points?-virgules?|tirets?|argot|anglicismes?|acronymes?|sigles?|metaphores?|humour|blagues?|excuses?|exemples?|prenoms?|noms? de famille|(?:premiere|deuxieme|troisieme) personne|pronoms?|inclusi(?:f|ve|vement)|voix active|h(?:eures)? sur 24)\b/;
const LANGUAGE = /\b(?:in|en|into|to|use|utilis\w+|prefer\w*|not|pas|jamais|toujours|always|never|no) (?:(?:canadian|british|american|plain|simple|quebec|bon|francais|anglais) )?(?:english|french|spanish|quebecois|joual|anglais|francais|espagnol)\b/;
const ADVERB = "(?:(?:from now on|in future|henceforth|a partir de maintenant|dorenavant|desormais|a l'avenir),? )?";
const EVER = "(?:always |never |usually |toujours |jamais |ne jamais )";
/** What one does with words. */
const PUT = "(?:use|write|sign|say|put|keep|give|show|start|begin|end|close|finish|make|be|sound|stay|spell|round|format|abbreviate|capitali[sz]e|include|add|mention|cite|quote|explain|answer|reply|respond|address|call|avoid|skip|leave|drop|limit|stick|prefer|utilise[rz]?|emplo(?:ie|yer|yez)|ecri(?:s|re|vez)|redige[rz]?|signe[rz]?|di(?:s|re|tes)|met(?:s|tre|tez)|garde[rz]?|donne[rz]?|montre[rz]?|commence[rz]?|debute[rz]?|termine[rz]?|fini(?:s|r|ssez)|fai(?:s|re|tes)|sois|soyez|etre|reste[rz]?|arrondi(?:s|r|ssez)|inclu(?:s|re|ez)|ajoute[rz]?|mentionne[rz]?|explique[rz]?|repond(?:s|re|ez)|appelle|appelez|evite[rz]?|saute[rz]?|laisse[rz]?|limite[rz]?|tuto(?:ie|yer|yez)|vouvo(?:ie|yer|yez)|parle[rz]?|adresse[rz]?|prefere[rz]?)";
const I_PUT = "(?:use|write|answer|reply|respond|repond\\w*|sign|say|put|start|begin|end|close|finish|keep|include|avoid|like|love|prefer|want|hate|dislike|utilis\\w+|emplo[iy]\\w*|ecri\\w+|redige\\w*|sign(?:e|es|ons)|dis|disons|mets?|mettons|aim\\w+|prefer\\w*|veux|voulons|detest\\w+|evit\\w+|tuto[iy]\\w*|vouvo[iy]\\w*|commenc\\w+|termin\\w+|finis\\w*)";
const WISH = new RegExp(
  `^${ADVERB}(?:please )?(?:${EVER}|to |de |d')*(?:don't |do not |ne |n')?${PUT}\\b` +
    `|^${ADVERB}${EVER}(?:in|en|with|avec|without|sans|more|less|plus|moins|an?|the|une?|les?|la|d'|de|short|long|formal|plain|simple|[«“"])` +
    "|^(?:no|pas d(?:e\\b|')|zero|aucune?|sans|without)(?! ?(?:reply|answer|response|letter|message|e-?mail|report|word|note|reponse|lettre|courriel|rapport|mot|nouvelle)\\b)" +
    `|^(?:i|we|je|j'|on|nous) ?(?:(?:always|never|usually|mostly|only|don't|do not|ne|n') ?)*${I_PUT}\\b`,
);
const MANNER = /\b(?:short|long|brief|concise|direct|clear|formal|informal|casual|warm|friendly|simple|plain|polite|positive|neutral|one page|two pages|at most|maximum|court\w*|bref\w*|brieve\w*|concise?s?|directe?s?|claire?s?|longs?|longues?|formel\w*|chaleureu\w*|poli\w*|neutres?|une page|deux pages|au plus)\b/;
/** « Be brief », « keep it simple »: no text is named, and none need be. */
const BE = new RegExp(`^${ADVERB}(?:please )?${EVER}?(?:be|sound|stay|keep (?:it|things|everything)|sois|soyez|reste[rz]?|fais|faites)\\b`);
/** « Prices always include tax »: what is written, and how it always is. */
const RULE = new RegExp(`^(?:(?:my|our|the|all(?: my| our| the)?|mes|nos|les|tou(?:s|tes) (?:mes|nos|les)) )?(?:${TEXTS.source}|${FORMS.source})[^.]*?\\b(?:always|never|toujours|jamais|must|should|doi(?:t|vent))\\b`);
const CALL_ME = /^(?:(?:[Aa]lways|[Pp]lease|[Tt]oujours) )?(?:(?:[Cc]all|[Aa]ddress) me (?:as |by )?|(?:[Aa]ppelle|[Aa]ppelez|[Nn]omme|[Nn]ommez)(?:-moi)?(?: toujours)?(?:-moi)? )(?:[«“"]|(?!(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day)\p{Lu}|(?:by )?my (?:first|last) name|(?:par )?mon prenom|madam|sir|madame|monsieur)/u;
/** « My email is … », « the letter to the city was sent in May »: a fact, though it names a text. */
const STATES = /^(?:my|our|the|mon|ma|mes|notre|nos|le|la|les|l')\s?.{1,60}? (?:is|was|were|has|had|costs?|est|etait|a|ont|coute\w*) /;
const NEWS = /\b(?:i|we|they|he|she|just|was|were|never|always|ai|avons|a|ont|jamais|toujours) (?:got|get|gets|receive[ds]?|sent|saw|see|heard|arrived?|come|came|lost|lose|read|forgot|forget|recu\w*|envoye\w*|lu|vu|arrive\w*|perdu\w*|oublie\w*)\b|^(?:always|never|toujours) (?:mind|a pleasure|rien|pas|aucune?)\b/;

export function isOnWriting(line: string): boolean {
  const said = fold(line).trim();
  if (CALL_ME.test(line)) return true;
  if (NEWS.test(said)) return false;
  if ((BE.test(said) && MANNER.test(said)) || (RULE.test(said) && !/^\S+ (?:always|never) (?:go|come|change|rise)\b/.test(said))) return true;
  // « Always "client" »: a word to use.
  const ofTexts = TEXTS.test(said) || FORMS.test(said) || LANGUAGE.test(said) || /[«“"]/.test(line);
  return ofTexts && (WISH.test(said) || (TEXTS.test(said) && MANNER.test(said))) && !(STATES.test(said) && !/\b(?:are|sont|should|must|doivent|doit)\b/.test(said));
}
