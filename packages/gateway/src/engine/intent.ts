import { asksOfReplying, orderAlone, understand, writesToSomeone, type TaskKind } from "@cocoon/harness";
import type { Attachment, CanvasDoc, DocKind, Selection, TaskShortcut } from "@cocoon/shared";
import { isRemark } from "./remark.js";
import { besidesEnsuring } from "./ensure.js";
import { fold } from "./language.js";
import { isAbout, saidOf } from "./orders.js";

/**
 * What the person wants, decided by code: a small model is asked one simple thing at a time.
 * `send` and `upload` are never read from a document, only from the person's own words.
 */
export type Job =
  | "answer"
  | "write"
  | "edit_text"
  | "new_sheet"
  | "edit_sheet"
  | "new_slides"
  | "edit_slides"
  | "new_email"
  | "send"
  | "upload";

const POLITE = /^(?:(?:please|ok|okay|hi|hello|bonjour|cocoon|now|then|and|et|alors|maintenant|merci de|svp|s'il (?:te|vous) plait|(?:can|could|would|will) you|(?:peux|pourrais)[- ]tu|(?:pouvez|pourriez)[- ]vous|i (?:want|need|would like)(?: you)? to|je (?:veux|voudrais|souhaite)|j'aimerais|tu peux|vous pouvez)\b[\s,:.!]*)+/;

const HELLO = /^(?:(?:please|ok|okay|hi|hello|hey|bonjour|salut|cocoon|now|then|and|et|alors|maintenant|svp)\b[\s,:.!]*)+/;

const SEND = /^(?:send|envoie|envoies|envoyez|envoyer|expedie[rz]?)\b/;
// « Send a note… » asks for a new one: only the French « à » may follow the verb.
const SEND_THIS = /^(?!send an? )(?:send|envoie|envoyez|envoyer|expedie[rz]?)(?:[- ](?:it|le|la|now|maintenant)|\s+(?:this|that|the|ce|cet|cette|le|la|mon|my)\s+(?:e-?mail|mail|message|courriel|reply|answer|reponse|draft|brouillon))?(?:[\s,]+(?:(?:now|maintenant|to|a|aux?|with|avec|from|depuis|using|via|please|svp|b?cc|cci|en copie|in copy|copie|copy)\b|\S+@).*)?[\s.!]*$/;
const UPLOAD = /^(?:upload|televerse[rz]?|depose[rz]?|(?:save|put|enregistre[rz]?|mets|mettez|envoie|envoyez|send)\b.*\b(?:to|on|in|into|sur|dans|vers|a) (?:(?:my|our|the|mon|notre|le|google|microsoft) ?)*(?:drive|onedrive|sharepoint)\b)/;

const QUESTION = /^(?:what|who|whom|whose|when|where|why|how|which|is|are|was|were|do|does|did|has|have|should|am|qui|que|qu'|quoi|quand|ou|pourquoi|comment|combien|quel|quelle|quels|quelles|lequel|laquelle|lesquels|lesquelles|est-ce|est-il|y a-t-il|a quoi|explain|explique[rz]?|summari[sz]e|sum up|resume[rz]?|find|cherche[rz]?|trouve[rz]?|compare[rz]?|list|liste[rz]?|tell|dis|dites|know|understand|savoir|comprendre|check|verifie[rz]?)\b/;
const SUMMARY = /^(?:make|give|write|do|fais|faites|donne[rz]?)(?:[- ]moi| me)?\s+(?:an?|un|une|the|le)\s+(?:\w+\s+)?(?:summary|resume)\b/;
const EDIT = /\b(?:rewrite|rephrase|reword|shorten|shorter|condense|expand|longer|improve|fix|correct|proofread|translate|simplify|simpler|clearer|friendlier|warmer|formal|polish|tighten|revise|clarify|smooth|change|replace|remove|take (?:out|off|away)|delete|add(?! up\b)|insert|edit|update|adjust|make (?:it|this|that|the)|turn (?:it|this)|reecri\w*|reformul\w*|raccourci\w*|court|courte|abreg\w*|allong\w*|developp\w*|amelior\w*|corrige\w*|revis(?:e[rz]?|ez)|resserr\w*|clarifi\w*|adouci\w*|traduis\w*|traduire|simplifi\w*|simple|clair|claire|change[rz]?|remplace[rz]?|supprime[rz]?|retire[rz]?|enleve[rz]?|ajoute[rz]?|insere[rz]?|modifie[rz]?|rends|rendez|mets|mettez|formel|formelle|chaleureu(?:x|se))\b/;
/** « Set the subject to Skating »: with an email open. */
const SET_SUBJECT = /\b(?:set|rename|switch|renomme[rz]?) (?:(?:the|this|its) |l')(?:e-?mail(?:'s)? )?(?:subject|objet)\b/;
/** « Find a better subject », « trouve-lui un objet »: one is wanted, and there is one place for it. */
const FIND_SUBJECT = /^(?:find|think (?:of|up)|come up with|give|trouve[rz]?|cherche[rz]?|donne[rz]?)(?:[- ](?:me|it|this|moi|lui|nous))? (?:an?|une?) (?:[\w'-]+ ){0,3}(?:subject(?: line)?|objet)(?: [\w'-]+){0,3}[\s.!?]*$/;
/** « … and tell me if it is safe to sign »: an opinion is asked for, wherever it stands in the request. */
const OPINION = /\b(?:tell (?:me|us)|let (?:me|us) know|dis[- ]moi|dites[- ]moi|(?:me|nous) dire|(?:i|we|i'd|we'd|i would|we would) (?:want|need|like) to know|(?:veux|voudrais|aimerais) savoir)\b/;
/** « Make this letter shorter » names what is there; « make a letter » does not. */
const CHANGE_THIS = /^(?:make|turn|rends|rendez|fais|faites) (?:this|that|the|my|ce|cet|cette|la|le|l'|ma|mon)\b/;
/** « Too long », said of the open text. */
const COMPLAINT = /^(?:(?:it|this|that|c')(?: is|'s|est)? ?)?(?:(?:much|way|a bit|a little|beaucoup|bien|un peu) )?(?:too|trop) \w+[\s.!]*$/;
const PAGE = /\b(?:one|two|1|2|une|deux)[- ]pages?\b/;
const MAKE = /(?:\b(?:write|draft|compose|create|make|prepare|generate|build|redige\w*|ecris|ecrire|ecrivez|prepare[rz]?|cree[rz]?|creer|fais|faites|faire|genere[rz]?|compose[rz]?|monte[rz]?|type up|bati(?:s|r|ssez)|pond(?:s|re|ez))\b|(?:^|[.;!]\s*)(?:set up|put together|draw up|lay out|dresse[rz]?|etabli(?:s|r|ssez)|elabore[rz]?)\b)/;
/** « I need a flyer… », « il me faut une lettre… »: the thing named first is asked for, as with « make a… ». */
const NEED = String.raw`(?:^|[.;:!,]\s*|\b(?:mais|but|so|donc|alors)\s+)(?:(?:i|we)(?:'d(?: also)? like|'d(?: also)? love| would(?: also)? like| would(?: also)? love|(?: also| still)? need|(?: also)? want| could(?: also)? use)|(?:can|could|may) (?:i|we)(?: also)? (?:have|get)|(?:j'ai|on a|nous avons|on aurait|j'aurais)(?: aussi| encore)? besoin|il (?:(?:me|nous) )?(?:faut|faudrait)(?: aussi| encore)?|(?:j'|on |nous )(?:aimerais|aimerait|aimerions)|(?:puis-je|pourrais-je|peut-on|pourrait-on|je peux|on peut) avoir|(?:ca|cela) (?:me|nous) (?:prend|prendrait|faut|faudrait)|(?:je|on|nous) (?:veux|veut|voulons|voudrais|voudrait|voudrions|souhaite|souhaitons|souhaiterais))\s+`;
const COUNT = String.raw`(?:an?|some|\d+|two|three|four|five|six|seven|eight|une?|des|d'une?|de|d'|quelques|de quelques|deux|trois|quatre|cinq|sept|huit)\s*`;
/** At most three words between the count and the thing: « a summary of the report » asks for a summary. */
const DESCRIBED = String.raw`(?:(?!(?:of|for|from|about|on|in|with|and|to|de|du|des|pour|sur|dans|avec|et)\b)[\w'-]+\s+){0,3}`;
const naming = (things: RegExp, count = COUNT): RegExp => new RegExp(`${NEED}${count}${DESCRIBED}${things.source}`);
/** « Write my answer » to the letter that is open, and not « the answer to question 3 » inside it. */
const REPLY = /\b(?:reply|respond|(?:write|writing|get) back to (?:him|her|them|this|the)|write back|(?:write|draft|prepare|compose) (?:me )?(?:my|an?|our) (?:\w+ )?(?:answer|response)|answer (?:this|the|that|to|him|her|them)|repond\w*|reponse)\b(?! (?:to |a |au |a la |aux )?(?:the |la |les )?(?:questions?|number|no|numero)\b)/;

const N_EMAIL = /\b(?:e-?mail|mail|courriel|courriels)\b/;
const N_DECK = /\b(?:slide ?show|deck|presentation|powerpoint|pptx?|diaporama)\b/;
const N_SLIDES = /\b(?:slides?|slide ?show|deck|presentation|powerpoint|pptx?|diapos?|diapositives?|diaporama)\b/;
const N_SHEET = /\b(?:spreadsheet|excel|xlsx|sheet|workbook|budget|feuille de calcul|classeur|tableur|chiffrier)\b/;
const N_WORKBOOK = /\b(?:spreadsheet|excel|xlsx|workbook|feuille de calcul|classeur|tableur|chiffrier)\b/;
const N_DOC = /\b(?:letter|memo|report|document|proposal|minutes|agenda|contract|policy|notice|article|summary document|word|docx|lettre|note de service|rapport|proposition|proces-verbal|ordre du jour|contrat|politique|avis|compte rendu)\b/;
const ON_PAPER = /\b(?:letters?|lettres?|memos?|note de service|cards?|cartes?|posters?|affiches?|signs?|flyers?)\b/;
/** What stands in rows and columns, when nothing says in which program. */
const N_TABLE = /\b(?:tables?|tableaux?|horaires?|schedules?|timetables?|rosters?|inventory|inventaires?|grids?|grilles?|trackers?|(?<!\b(?:flow|org|organi[sz]ation|organizational)[- ])charts?)\b/;
/** « A weekly plan in a table »: the thing is named by what it holds. */
const AS_TABLE = /\b(?:in|as|into|dans|en|sous forme de)\s+(?:(?:an?|une?)\s+)?(?:\w+\s+)?(?:tables?|grid|spreadsheet|tableau|grille|chiffrier|tableur)\b/;
const GIVE = /^(?:give|show|put|donne[rz]?|montre[rz]?|mets|mettez)\b/;
const TALE = /\b(?:poems?|story|stories|songs?|poemes?|histoires?|contes?|chansons?)\b/;
/** « Ten tables and forty chairs », « write to the hall »: tables to sit at, or a message to write. */
const NOT_A_TABLE = /\b(?:chairs?|chaises?|seats?|nappes?|tablecloths?)\b|\b(?:write|ecris|ecrivez|ecrire) (?:to|a|aux?) /;
const MAKE_TABLE = new RegExp(`${MAKE.source}(?:[- ](?:moi|nous|me|us))? ${COUNT}${DESCRIBED}${N_TABLE.source}`);
/** « Make a spreadsheet: rent 950, food 420. What is left? »: the question is one that the sheet answers. */
const SHEET_FIRST = new RegExp(`^(?:${MAKE.source})(?:[- ](?:moi|nous|me|us))? ${COUNT}${DESCRIBED}(?:${N_SHEET.source}|${N_TABLE.source})(?! (?:of contents|des matieres|reservations?|bookings?|cloths?|settings?|runners?|for \\d+ (?:people|persons|guests)|pour \\d+ (?:personnes|convives)))[^?]*[:,.;][^?]*\\?\\s*$`);
/** « Split it », « show it »: something is asked to be made of the figures. */
const WORKS_OUT = new RegExp(
  String.raw`^(?:with|avec)\b|(?:^|[,;:]\s*|\b(?:and|then|et|puis)\s+)(?:(?:split|divide|share|add|ajoute[rz]?|calculate|work out|partage[rz]?|divise[rz]?|reparti(?:s|r|ssez)|calcule[rz]?)\b` +
    // « Give me a shorter version », « put this in plain words »: only the figures, or « it », are put in a table.
    String.raw`|(?:show|give|put|list)(?: me| us)? (?:it|them|these|those|everything|all of (?:it|them)|(?:the|our|my|these|those|all(?: the)?) (?:amounts?|figures?|numbers?|shares?|costs?|prices?|hours?|items?|expenses?|sums?|results?|discounts?))\b` +
    String.raw`|(?:montre[rz]?|donne[rz]?|mets|mettez|presente[rz]?|affiche[rz]?)(?:[- ](?:moi|nous))?[- ](?:les?|la|ca|cela|tout|(?:les|ces|nos|mes) (?:montants?|chiffres?|parts?|couts?|prix|heures?|depenses?|sommes?|resultats?|rabais))(?=[\s,.;:]|$)(?! (?:texte|phrase|lettre|courriel|message|paragraphe|liste)))`,
);
/** « Split 90 $ between Ana and Ben, show it with a total line »: only a table has such a line. */
const TOTAL_LINE = /\b(?:with|and|add|includ(?:e|ing)|avec|et|ajoute[rz]?|inclu\w*) (?:an? |the |une |la )?(?:totals? (?:line|row)|(?:line|row) (?:for|with|of) the totals?|(?:ligne|rangee) (?:de |du |des |pour le |avec le )?tota(?:l|ux))\b/;
/** « Draft an invitation: … », « make a poster », beside a letter: a text of its own. A list, a title or a line is for the letter. */
const OWN = String.raw`(?:(?:invitations?|speech|toast|flyers?|posters?|signs?|cards?|posts?(?!-scriptum)|ads?|biography|bio|recipes?|discours|affiches?|cartes?|annonces?|publications?|recettes?|poems?|story|stories|songs?|poemes?|histoires?|contes?|chansons?)\b|(?:message|note|text|mot|texte)(?: (?:de|d'|of|in|en) ${COUNT}(?:lines?|sentences?|words|lignes?|phrases?|mots))?(?: (?:to|for|a|aux?|pour|that says|saying|qui dit|disant) | ?: )|thank[- ]you(?: note| message| card)? (?:to|for) )`;
const OWN_TEXT = new RegExp(`^(?:${MAKE.source})(?:[- ](?:moi|nous|me|us))? ${COUNT}${DESCRIBED}${OWN}`);
/** « I need a poster for the open house » asks for the same thing. */
const NEED_OWN = new RegExp(`^${naming(new RegExp(OWN)).source}`);
/** « Turn the prices into a table »: another shape for what the letter says. */
const TURNS = /^(?:turn|transforme[rz]?) [^.;:!?]*\b(?:into|en) (?:an? |une? |des )?(?:[\w'-]+ )?(?:tables?|lists?|bullets?|bullet points|tableaux?|listes?|puces)\b/;
const OWN_TABLE = new RegExp(`^${MAKE_TABLE.source}(?=\\s*:|\\s+\\w)`);
const THE_TEXT = String.raw`(?:the|this|my|la|le|ce|cette|mon|ma|l')\s?(?:\w+ )?(?:letter|text|e-?mail|document|doc|page|paragraph|signature|title|lettre|texte|courriel|paragraphe|titre)\b`;
/** « In this letter », « at the end »: it is for the open text. « At the end of May » is not. */
const INSIDE = new RegExp(String.raw`\b(?:in|into|to|for|under|after|before|below|above|dans|a|pour|sous|apres|avant) ${THE_TEXT}`);
const INSIDE_AT = new RegExp(String.raw`\b(?:at the (?:top|end|bottom|start|beginning|very end)|a la (?:toute )?fin|au (?:tout )?debut|en (?:haut|bas))\b(?! (?:of|de|d')(?! ?${THE_TEXT})| du (?!(?:\w+ )?(?:texte|courriel|document|paragraphe|titre)\b))|\b(?:here|ici)[\s.!]*$`);
const goesInside = (t: string): boolean => INSIDE.test(t) || INSIDE_AT.test(t);
/** « A table of these dates », « un tableau des coûts »: made of what the letter says, unless the request gives it. */
const MADE_OF_IT = /\b(?:of|with|from|de|avec) (?:the|these|those|this|all|both|ces|cette|ce|tou(?:s|tes)|la|les|l')\b|\b(?:des|du)\b/;
const ONE_MORE_TABLE = /\b(?:first|second|third|last|other|another|premiere?|deuxieme|troisieme|derniere?|autre)\b/;

/** What is asked for beside the open letter, and the words that ask for it; null when it is a part of the letter. */
export function besideOpen(text: string): { job: "write" | "new_sheet"; asked: string } | null {
  const t = plain(text);
  const [order = "", ...given] = t.split(/ ?: /);
  if (goesInside(order)) return null;
  const own = OWN_TEXT.exec(t) ?? NEED_OWN.exec(fold(text).trim().replace(HELLO, ""));
  if (own) return { job: "write", asked: own[0] };
  const table = N_DOC.test(t) || ONE_MORE_TABLE.test(order) || (MADE_OF_IT.test(order) && !given.length) ? null : OWN_TABLE.exec(t);
  return table && { job: "new_sheet", asked: table[0] };
}

const NEED_SHEET = naming(new RegExp(`(?:${N_SHEET.source}|${N_TABLE.source})(?!\\s+(?:\\w+ed|back|from)\\b)`), String.raw`(?:${COUNT}|(?:the|le|la|l'|mon|my|our|notre)\s*)`);
const NEED_ANY = new RegExp(`${NEED}${COUNT}`);
/** Texts of every day. « I want an invitation » asks for one; « thank you for the invitation » does not. */
const N_TEXT = /\b(?:invitation|speech|toast|flyer|poster|sign|card|post|ad|biography|bio|recipe|message|text|note|plan|discours|affiche|carte|annonce|publication|texte|recette|mot)\b/;
const NEED_DOC = naming(N_DOC);
const NEED_TEXT = naming(new RegExp(`(?:${N_DOC.source}|${N_TEXT.source}|${TALE.source})`));
const NEED_SLIDES = naming(N_SLIDES);
const NEED_EMAIL = naming(/(?<!\badresses? )\b(?:e-?mails?|courriels?)\b(?! (?:address|from)\b)/);
/**
 * Beside an open text, a wish is a change only when it says what becomes of the text. « I need the
 * date of the hearing » names something to find in it: in doubt, Cocoon answers.
 */
const WANT = "(?:(?:i|we)(?:'d like| would like| want| need)|(?:je|on|nous) (?:veux|veut|voulons|voudrais|voudrait|souhaite|souhaitons)|j'aimerais|nous aimerions)";
const BECOMES = String.raw`(?:removed|deleted|taken out|left out|gone|changed|shortened|softened|toned down|moved|added|replaced|corrected|fixed|translated|rewritten|updated|inserted|(?:short|long|soft|warm|clear|simpl|friendli|kind|strong|light|bold|nic|firm|gentl|calm|polit)er|(?:more|less|plus|moins) (?!d[e']|than\b|time\b|information\b|details?\b)[\w-]+|in (?:french|english|capitals|bold|italics)|en (?:francais|anglais|majuscules|gras|italique))`;
/** « I want the second paragraph removed », « je veux que la date soit changée », « I'd like no mention of money ». */
const WANT_DONE = new RegExp(String.raw`^${WANT} (?:(?!to (?:know|see|understand|ask|learn)\b)[^.?!]*\b${BECOMES}\b|que\b[^.?!]*\b(?:soit|soient)\b|(?:no|fewer|less|moins de|aucune?)\b)`);
/** What is only ever added to a text. A list or a table may be asked for in the conversation, unless its place is said. */
const PIECE = String.raw`(?:titles?|headings?|paragraphs?|sentences?|sections?|conclusion|intro\w*|signature|greeting|closing|titres?|paragraphes?|phrases?|salutations?)\b`;
const PLACE = String.raw`(?:at the (?:top|end|bottom|start|beginning|very end)|somewhere|quelque part|a la (?:toute )?fin|au (?:tout )?debut|en (?:haut|bas))\b`;
const NEED_PART = naming(new RegExp(String.raw`\b${PIECE}`));
const NEED_PLACED = new RegExp(String.raw`${NEED}${COUNT}[^.?!]*\b${PLACE}`);
/** « The letter needs a closing sentence », « il manque une phrase », « this needs more detail ». */
const LACKS = new RegExp(String.raw`^(?:il (?:y )?manque ${COUNT}${DESCRIBED}${PIECE}|(?:the|this|it|le|la|l'|ce|cette)\b[^.?!]*\b(?:needs?|lacks?|(?:is|are) missing|manque|a besoin)\s+(?:${COUNT}${DESCRIBED}${PIECE}|(?:more|less|fewer|plus de|moins de|no)\b|to be [^.?!]*\b${BECOMES}\b))`);
/** « Don't mention the price », « ne mets pas de décimales ». « Don't worry » changes nothing. */
const DONT = /^(?:do not|don't|dont|never|ne|n')\s*(?:(?:ever|le|la|les|l'|me|y|en)\s*)*(?:mention|use|put|write|say|includ|add|chang|remov|delet|call|name|sign|start|end|repeat|round|sort|translat|shorten|mentionn|utilis|met[st]|ecri[st]|ecriv|di[st]|parle|inclu|ajout|enlev|retir|supprim|effac|nomm|sign|commenc|termin|repet|arrondi|tri|tradui|raccourci)\w*\b/;
/** « Which one costs most? Put it in the file »: a question that ends in work on the file. */
const INTO_FILE = /\b(?:put|write|add|mets|mettez|mettre|inscri\w*|ecris|ecrivez|ajoute[rz]?)\b[^.?!]*?\b(?:in|into|to|dans|au|a) (?:the|my|this|le|la|mon|ma|ce|cette) (?:\w+ )?(?:file|sheet|table|spreadsheet|fichier|feuille|tableau|classeur|tableur)\b/;
/** « Do not … », « no need to … », « sans … », then a verb that changes a file, up to the end of what is said. */
const REFUSED = new RegExp(
  String.raw`(?:\b(?:do not|don't|dont|never|without|no need to)\s+(?:(?:want|need) (?:you )?to\s+)?(?:\w+\s+)?|\b(?:ne|sans|pas besoin d[e'])\s*(?:\w+\s+){0,2}(?:l')?|\bn'(?:y\s+)?|\b(?=\w+[- ](?:(?:le|la|les|ca)\s+)?(?:pas|rien)\b))` +
    String.raw`(?:put|sav|writ|add|chang|modif|edit|touch|updat|alter|delet|met[st]|enregistr|ecri|inscri|ajout|effac)\w*\b(?:(?!\b(?:but|mais|just|juste)\b)[^.?!;,])*`,
  "g",
);
const FILE = "(?:the|my|this|your|le|la|mon|ma|ce|cette|au|a la|a ce) (?:\\w+ )?(?:file|sheet|table|spreadsheet|workbook|fichier|feuille|tableau|classeur|tableur|chiffrier)";
const RESULT = "(?:the|le|la) (?:totals?|sums?|averages?|results?|answers?|numbers?|somme|moyenne|resultats?|reponses?|chiffres?)";
/** Nothing, « it », the file itself or the result: « don't put decimals in the table » is a change like another. */
const LEAVE = new RegExp(String.raw`\b(?:anything|nothing|rien)\b|\b(?:it|this|that|ca|cela)\b(?=\s*(?:$|(?:in|into|to|on|down|dans|au|sur)\b))|(?:\bl'|\b(?:ne|sans) l[ea] )(?:\w+)|\b(?:chang|modif|edit|touch|updat|alter)\w* (?:pas )?${FILE}|${RESULT}\b.*${FILE}`);
/** « Here, not in the file », « keep the sheet as it is ». */
const AS_IT_IS = new RegExp(String.raw`\b(?:not|pas) (?:in|into|to|dans) ${FILE}\b|\b(?:leave|keep|laisse[rz]?|garde[rz]?) ${FILE} (?:alone|as|untouched|unchanged|the same|comme|tel|intact|tranquille)\w*(?: (?:it )?(?:is|est|il est|elle est|quel\w*))?`, "g");
const NEW = /\b(?:new|another|nouveau|nouvelle|nouvel|autre)\b/;
/** Something beside what is open, not a part of it: « a separate reminder », « un document à part ». */
const APART = /\b(?:separate|second|another|separee?|deuxieme|autre)\b|\ba part\b|\bto go with\b/;
const A_PART = new RegExp(String.raw`\b(?:${PIECE}|tables?|tableaux?|lists?|listes?|images?|photos?|slides?|diapo\w*)`);
const MORE = String.raw`(?:(?:a (?:bit|little|lot)|much|even|sound|look|read|un peu|beaucoup|encore) )*(?:(?:short|long|simpl|clear|warm|soft|friendli|kind|strong|light|nic|firm|gentl|calm|polit|funni|bett|small|bigg|tight|smooth)er|(?:more|less|plus|moins) \w+|short|simple|courte?|simple)\b`;
const HOW = String.raw`(?:${MORE}|(?:again|in|without|one|two|three|\d+|en|sans|a nouveau|deux|trois)\b)`;
/** « Make it rhyme », « fais-le en trois lignes », « make the last one warmer »: said of the answer above, when nothing is open. */
const AGAIN = new RegExp(
  [
    String.raw`^make it (?!(?:for|by|before|from)\b)\w`,
    String.raw`^make (?:this|that) (?:an?|rhyme|flow|fit|work)\b`,
    String.raw`^(?:make|write|say) (?:it|them|this|that|these|those) ${HOW}`,
    String.raw`^(?:make|fais|faites) (?:the|each|both|all|my|le|la|les) (?:[^.;:]{2,40} )?${MORE}[^.;:]{0,20}$`,
    String.raw`^(?:fais|faites|ecris|ecrivez|redige[rz]?)[- ](?:le|la|les|ca|cela) ${HOW}`,
    String.raw`\b(?:shorter|simpler|longer|warmer|softer|clearer|friendlier) versions?\b`,
    String.raw`\bversions? (?:un peu )?(?:plus|moins)\b`,
  ].join("|"),
);
const N_REMINDER = /\b(?:follow-?up|reminder|rappel|relance)\b/;
const TOTAL = /\b(?:totals?|totaux|sums?|somme|sommes|subtotals?|sous-total|sous-totaux|average|averages|moyennes?|formulas?|formules?|calculate|calcule[rz]?|column|colonne|row|ligne|cell|cellule)\b/;

/** « Redo » alone gives back what was undone; with the sums, it is work. */
const REDO_SUMS = "(?:redo|rework|rerun) (?:(?:the|these|those|all|my|its) ){0,2}(?:math|maths|numbers|figures|calculations?|amounts?)";
const REDOES_SUMS = new RegExp(`(?:^|[.,;:!]\\s*|\\b(?:and|then)\\s+)(?:now,? )?${REDO_SUMS}\\b`);

/** What is only ever done to rows and columns: « sort by date », « arrondis les prix », « garde seulement les impayées ». */
const SHEET_WORK = new RegExp(String.raw`(?:^|[.,;:!]\s*|\b(?:and|then|et|puis)\s+)(?:(?:now|maintenant),? )?(?:${[
  "(?:re)?sort(?! of)", "alphabeti[sz]e", "order (?:the|these|those|this|them|it|by|my|rows|from)", "(?:rank|round|group)(?! \\d)", "multiply", "divide", "subtract", "deduct", "convert", "fill(?! me)", "rename(?! (?:the |this |my )?(?:file|folder)s?\\b)", "split", "separate", "swap", "merge", "combine", "duplicate", "filter", "(?:keep|show|leave) only", "only (?:keep|show)",
  "(?:re)?tri(?:e[rz]?)", "(?:re)?classe[rz]?", "(?:arrondi|converti|rempli|multipli|interverti)(?:[rst]?|ssez|e[rz]?|ssons)", "divise[rz]?", "soustra(?:i[st]|ire|yez)", "complete[rz]?", "renomme[rz]?(?! (?:le |ce |mon |les |mes )?(?:fichier|dossier)s?\\b)", "(?:re)?groupe[rz]?", "separe[rz]?", "inverse[rz]?", "fusionne[rz]?", "combine[rz]?", "duplique[rz]?", "filtre[rz]?", "(?:garde|laisse|montre|affiche)[rz]? (?:seulement|uniquement|juste)",
  // « Redo the math for 55 people », « now mark the ones under 30% ». « Mark is late » and « Marc est en retard » are about somebody.
  "(?:re-?calculate|re-?compute)", REDO_SUMS, "(?:mark|flag) (?:the|those|these|all|every|each|them|rows|lines|cells)",
  "recalcule[rz]?", "(?:refai(?:s|re)|refaites) (?:(?:tous|toutes|les|le|mes|ces|ses) ){0,2}(?:calculs?|chiffres|montants?|comptes?)", "(?:marque|signale)[rz]?(?:-moi)? (?:les|la|le|ceux|celles|celui|celle|tous|toutes|chaque)",
].join("|")})\b`);

export interface IntentInput {
  text: string;
  shortcut?: TaskShortcut;
  selection?: Selection;
  doc: CanvasDoc | null;
  attachments: Attachment[];
}

/** « Do a quick message to Paul »: it is written. « Do a check » is not. */
const DO_WRITE = /^do (?:me |us )?(?=(?:an?|some) (?:[\w'-]+ ){0,3}(?:messages?|notes?|texts?|e-?mails?|letters?|cards?|speech|posts?|posters?|flyers?|reminders?|invitations?|lists?|drafts?|memos?)\b)/;
export function plain(text: string): string {
  return fold(text).trim().replace(POLITE, "").trim().replace(DO_WRITE, "write ");
}

/** What is asked once the orders to leave the file alone are off, or null when there is none. */
function besidesTheFile(t: string): string | null {
  const rest = t.replace(AS_IT_IS, " ").replace(REFUSED, (order) => (LEAVE.test(order) ? " " : order));
  return rest === t ? null : rest.trim();
}

/** An opinion or a summary, whatever the form of the request. */
function wantsWords(t: string): boolean {
  const opinion = t.search(OPINION);
  // « Shorten this and tell me what you removed » is first a change. « Révisez » may be either, so it does not count.
  return SUMMARY.test(t) || (opinion >= 0 && !EDIT.test(t.slice(0, opinion).replace(/\brevis\w*/g, "")) && !MAKE.test(t.slice(0, opinion)));
}

/** A request that ends in « ? » or starts like one, once the politeness is off. */
function isQuestion(text: string): boolean {
  const t = plain(text);
  return wantsWords(t) || QUESTION.test(t) || (/\?\s*$/.test(t) && t === fold(text).trim());
}

function decided(input: IntentInput): Job {
  const t = plain(input.text);
  const kind: DocKind | null = input.doc?.content.kind ?? null;
  const file = !kind && input.attachments.length === 1 ? editableKind(input.attachments[0]!) : null;
  if ((kind ?? file) === "sheet") {
    const rest = besidesTheFile(t);
    const other = rest !== null && MAKE.test(rest) && [N_EMAIL, N_SLIDES, N_SHEET, N_TABLE, N_DOC].find((thing) => thing.test(rest));
    if (other === N_SHEET || other === N_TABLE) return "new_sheet";
    if (rest !== null && !other && !EDIT.test(rest) && !INTO_FILE.test(rest)) return "answer";
    if (INTO_FILE.test(rest ?? t) && !UPLOAD.test(t)) return "edit_sheet";
  }
  // Read with its first words: « I need » is no politeness when a thing follows.
  const whole = fold(input.text).trim().replace(HELLO, "");
  const onText = kind === "text" || kind === "email";
  const asks = /\?\s*$/.test(whole);
  const retitles = kind === "email" && FIND_SUBJECT.test(t);
  const wished = retitles || ((kind ?? file) === "sheet" && !asks && REDOES_SUMS.test(t) && !wantsWords(t)) || (Boolean(kind ?? file) && !asks && (WANT_DONE.test(whole) || DONT.test(whole) || (onText && (LACKS.test(whole) || NEED_PLACED.test(whole)))));
  // « Could we have a title on this? » is asked politely. « Il faut une signature ? » is a question.
  const part = onText && NEED_PART.test(whole) && (!asks || /^(?:can|could|may|puis-je|pourrais-je|peut-on|pourrait-on|on peut|je peux)\b/.test(whole));
  const said = kind && kind !== "source" ? saidOf(input.text) : null;
  const question = !wished && !part && (said === null ? isQuestion(input.text) : said === "question" || said === "command" || wantsWords(t) || (said === "tell" && !input.shortcut && !EDIT.test(t)));
  const edits = wished || part || EDIT.test(t) || (kind === "email" && SET_SUBJECT.test(t)) || (onText && TURNS.test(t)) || (Boolean(kind ?? file) && !asks && /^put\b/.test(t));
  // « Ne t'en fais pas » makes nothing.
  const makes = MAKE.test(t) && !/^ne (?:t'|vous )en fai/.test(t);

  if (UPLOAD.test(t)) return "upload";
  if (SEND.test(t) && SEND_THIS.test(t)) return "send";
  // « Tell Marie I am late »: only a message can reach her. « Write to the bank, a formal letter » says which kind.
  if (!kind && !input.shortcut && writesToSomeone(input.text) && !(makes && ON_PAPER.test(t))) return "new_email";
  // « I need the budget by Friday. I want to know what is left »: the thing named comes before the question.
  const asTable = AS_TABLE.test(t) && !TALE.test(t) && (makes || GIVE.test(t) || NEED_ANY.test(whole));
  const table = !kind && !N_DOC.test(t) && !NOT_A_TABLE.test(t) && (NEED_SHEET.test(whole) || asTable);
  const email = NEED_EMAIL.test(whole);
  const replies = REPLY.test(t) && !asksOfReplying(input.text);
  if (question && !table && !email && !replies) return "answer";
  if ((kind === "text" || kind === "email") && COMPLAINT.test(t)) return "edit_text";

  if (N_SLIDES.test(t) && (makes || !kind || NEED_SLIDES.test(whole)) && !(kind === "slides" && !(NEW.test(t) && N_DECK.test(t)))) return "new_slides";
  if (replies || (N_EMAIL.test(t) && (makes || email || SEND.test(t)) && !(kind === "email" && !NEW.test(t)))) return "new_email";
  // « Put the budget and the steps on the same slide »: said of the deck, not of a file of numbers.
  const inDeck = kind === "slides" && N_SLIDES.test(t) && !N_WORKBOOK.test(t);
  if (N_SHEET.test(t) && makes && kind !== "sheet" && !inDeck) return "new_sheet";
  // With a sheet attached, a table beside the data is worked out from the data itself.
  if (table || (!kind && !N_DOC.test(t) && MAKE_TABLE.test(t))) return file === "sheet" ? "edit_sheet" : "new_sheet";

  if (input.selection && onText && (edits || makes)) return "edit_text";
  const own = onText ? besideOpen(input.text) : null;
  if (own) return own.job;
  if (file === "text" && edits && CHANGE_THIS.test(t)) return "edit_text";
  // A note to the people of a list, a text beside the slides: nobody writes those inside.
  const beside = makes && N_TEXT.test(t) && ((kind === "sheet" && !TOTAL.test(t)) || (kind === "slides" && !N_SLIDES.test(t)));
  const apart = kind && !wished && !part && (makes || said === "wish") && APART.test(t) && !A_PART.test(t) && !TOTAL.test(t);
  if (beside || apart) return N_REMINDER.test(t) ? "new_email" : "write";
  const named = !wished && !part && (kind ? NEED_DOC : NEED_TEXT).test(whole);
  // « Write a poem in this letter » names the letter, and asks for no other.
  if (named || (N_DOC.test(t) && makes && !(edits && kind === "text") && !(onText && goesInside(t)))) return "write";

  if (kind === "sheet" && (edits || makes || TOTAL.test(t) || SHEET_WORK.test(t) || asksColour(t))) return "edit_sheet";
  if (kind === "slides" && (edits || makes || DECK_ANEW(t))) return "edit_slides";
  if ((kind === "text" || kind === "email") && (edits || makes)) return "edit_text";

  // A PDF or a scan is never changed: its new version is a new document.
  if (kind === "source" && edits) return "write";

  switch (input.shortcut) {
    case "email":
      return "new_email";
    case "powerpoint":
      return "new_slides";
    case "excel":
      return "new_sheet";
    case "word":
      return kind === "text" ? "edit_text" : "write";
    case "documents":
      return "answer";
  }
  // « Translate this file » with nothing open: the file is opened on the left, then changed there.
  if (file === "sheet" && (edits || TOTAL.test(t) || SHEET_WORK.test(t) || asksColour(t))) return "edit_sheet";
  if (file === "slides" && edits) return "edit_slides";
  if (file === "text" && edits) return "edit_text";
  return makes && (input.attachments.length || !AGAIN.test(t)) ? "write" : "answer";
}

/**
 * « Answer » for want of a verb that code knows: « thin it out », « our office moved to the third floor ».
 * The change it may be, for the model to say; null when there is no doubt. `open` is the text of the document.
 */
export function doubtOf(job: Job, input: IntentInput, open: string): Job | null {
  const kind = input.doc?.content.kind;
  if (job !== "answer" || !kind || kind === "source" || input.shortcut) return null;
  const t = plain(input.text);
  if (wantsWords(t) || besidesTheFile(t) !== null) return null;
  const said = saidOf(input.text);
  if (said !== "order" && !(said === "fact" && isAbout(input.text, open))) return null;
  return changeOf(kind);
}

/**
 * What would only be answered in the conversation, though a table is ordered: « Make a spreadsheet: … What is left? »,
 * « … show it with a total line ». Whatever is another work stays that work.
 */
function ordersTable({ text, doc, attachments, shortcut }: IntentInput): boolean {
  if (doc || attachments.length || shortcut) return false;
  const t = plain(text);
  if (/\b(?:remember|souviens|souvenez|retiens|retenez|rappelle-toi)\b/.test(t) || N_DOC.test(t) || N_SLIDES.test(t) || N_EMAIL.test(t) || TALE.test(t)) return false;
  if (SHEET_FIRST.test(t) && /\d/.test(t)) return true;
  // The sentence with the total line is an order, and no question about it.
  return /\d/.test(t) && t.split(/(?<=[.!?])\s+/).some((one) => TOTAL_LINE.test(one) && !/\?\s*$|^(?:how|what|why|where|when|comment|pourquoi|ou|quand|qu')\b/.test(one) && (WORKS_OUT.test(plain(one)) || MAKE.test(one)));
}

export function decideJob(input: IntentInput): Job {
  const job = decided(input);
  // « Make sure the hours are in it »: the open text is changed, unless the message asks for something else first.
  if (["text", "email"].includes(input.doc?.content.kind ?? "") && !input.shortcut) {
    if (isRemark(input.text)) return "edit_text";
    const rest = besidesEnsuring(input.text);
    // « Sum it up. Make sure to keep the dates »: that is how to sum it up.
    if (rest !== null) return !rest || ["fact", "talk"].includes(saidOf(rest)) ? "edit_text" : decided({ ...input, text: rest });
  }
  // « Translate « make a table of the costs » into French »: the text that was brought gives no order.
  const order = job !== "answer" && !input.doc && !input.attachments.length && !input.selection ? orderAlone(input.text) : null;
  if (order !== null && decided({ ...input, text: order }) === "answer") return "answer";
  return job === "answer" && ordersTable(input) ? "new_sheet" : job;
}

/** The work that changes a document of this kind. */
export const changeOf = (kind: CanvasDoc["content"]["kind"]): Job => (kind === "sheet" ? "edit_sheet" : kind === "slides" ? "edit_slides" : "edit_text");

const CHANGES: ReadonlySet<TaskKind> = new Set(["rewrite", "shorten", "simplify", "correct", "translate"]);
const JOBS: Partial<Record<TaskKind, Job>> = { email: "new_email", reply: "new_email", letter: "write", report: "write", summary: "answer", docqa: "answer", ask: "answer", slides: "new_slides" };

/**
 * With a file attached and nothing open, the words are read once more, by the harness that will do
 * the work: « write to the team » is an email even when no one says « email ».
 */
export function jobWithFiles(job: Job, input: IntentInput, ui: "en" | "fr"): Job {
  if (input.doc || input.selection || input.shortcut || !input.attachments.length || !REREAD.has(job)) return job;
  const sources = input.attachments.map((a, i) => ({ id: `a${i}`, name: a.name, kind: "text" as const, paragraphs: [""] }));
  const t = plain(input.text);
  if (isQuestion(input.text) || (EDIT.test(t) && CHANGE_THIS.test(t)) || (job === "write" && PAGE.test(t))) return job;
  const { kind, sure } = understand({ request: input.text, ui, sources, today: "" });
  if (sure < UNSURE) return job;
  if (!CHANGES.has(kind)) return JOBS[kind] ?? job;
  const file = input.attachments.length === 1 ? editableKind(input.attachments[0]!) : null;
  if (file === "slides" || file === "sheet") return job;
  return file === "text" ? "edit_text" : "write";
}
/** Under this, the reading is a guess, and a guess does not replace a job. */
const UNSURE = 0.25;
const REREAD: ReadonlySet<Job> = new Set<Job>(["answer", "write", "edit_text", "new_email", "new_slides"]);

export function editableKind(attachment: Attachment): "text" | "sheet" | "slides" | null {
  if (attachment.kind !== "file" && attachment.kind !== "upload") return null;
  const ext = attachment.name.toLowerCase().split(".").pop() ?? "";
  if (["xlsx", "xlsm", "csv"].includes(ext)) return "sheet";
  if (ext === "pptx") return "slides";
  return ["docx", "txt", "md"].includes(ext) ? "text" : null;
}

const INSERT = /\b(?:add|insert|continue|append|ajoute[rz]?|insere[rz]?|continue[rz]?|poursui\w*)\b/;
const DELETE = /^(?:delete|remove|supprime[rz]?|retire[rz]?|enleve[rz]?|efface[rz]?)(?=\s)(?:\s+(?:this|that|these|the selection|it|ce|cet|cette|ces|la selection|le|ca))?(?:\s+(?:paragraphs?|passages?|sections?|blocks?|lines?|sentences?|text|paragraphes?|blocs?|lignes?|texte))?[\s.!]*$/;
const WHOLE = /\b(?:translate|proofread|simplify|shorten|shorter|condense|rewrite|rephrase|reword|improve|polish|correct|fix|formal|friendlier|warmer|clearer|simpler|longer|traduis\w*|traduire|corrige\w*|simplifi\w*|simple|raccourci\w*|court|courte|abreg\w*|condens\w*|reecri\w*|reformul\w*|amelior\w*|formel|formelle|clair|claire|chaleureu(?:x|se)|allong\w*)\b/;
const PART = /\b(?:first|second|third|last|paragraph|section|title|heading|sentence|intro\w*|conclusion|premier|premiere|deuxieme|troisieme|dernier|derniere|paragraphe|titre|phrase)\b/;

/** « Mention that the hall is heated », « dis-lui que… », « end by asking who comes »: one thing more, and nothing goes. */
const ONE_MORE = /^(?!.*\b(?:instead|rather than|not|plutot|au lieu|a la place|pas)\b)(?:(?:mention|say (?:that|we|i|he|she|they|the|my|our|thanks|thank you|sorry)|tell (?:him|her|them|everyone)|ask (?:him|her|them)|thank (?:him|her|them)|remind (?:him|her|them))\b|(?:mentionn|precis|rajout|gliss)(?:e|es|er|ez)\b|(?:dis|dites|demande[rz]?|rappelle[rz]?)[- ](?:lui|leur)\b|(?:end|finish|close) by\b|(?:termine[rz]?|fini[st]|finissez|conclu[st]?) en\b)/;
const COUNT_OF_SLIDES = /\b(?:\d{1,2}|two|three|four|five|six|seven|eight|nine|ten|deux|trois|quatre|cinq|sept|huit|neuf|dix)\s+(?:slides?|diapos?|diapositives?)\b/;
const SAME_DECK = /\b(?:same|whole|entire|all|every|too long|memes?|toute?s?|chaque|trop long(?:ue)?)\b/;
const IN_LANGUAGE = /\b(?:translat\w*|tradui\w*|in (?:english|french)|en (?:anglais|francais))\b/;
const ORDINAL = "(?:first|second|third|fourth|fifth|sixth|last|next|previous|premieres?|deuxiemes?|secondes?|troisiemes?|quatriemes?|cinquiemes?|sixiemes?|dernieres?|prochaines?|precedentes?)";
const A_SLIDE = "(?:slide|diapo(?:sitive)?)";
/** « Slide 3 », « the last two slides », « the budget slide »: those, and not the others. */
const SOME_SLIDES = new RegExp([
  `\\b${A_SLIDE}s? (?:no\\.? ?|n° ?|number |numero |#)?\\d`,
  `\\b${ORDINAL} (?:\\w+ )?${A_SLIDE}s?\\b`,
  `\\b(?:the|la|this|that|cette) (?:(?!every|each|all|whole|entire|same|one|single|per|chaque|toute|meme|une|seule|slide)[\\w'-]+ ){0,3}${A_SLIDE}\\b(?! (?:deck|show))`,
].join("|"));
export const someSlides = (text: string): boolean => SOME_SLIDES.test(plain(text).replace(/\s+/g, " "));
/** « In English, same slides », « bring it down to 5 slides »: every slide is concerned. */
export function wholeDeck(text: string): boolean {
  const t = plain(text);
  return !someSlides(text) && (IN_LANGUAGE.test(t) || ((COUNT_OF_SLIDES.test(t) || SAME_DECK.test(t)) && !INSERT.test(t) && !/\b(?:rest|others?|reste|autres)\b/.test(t)));
}
/** The deck itself is named, or pointed at, and it is wanted shorter, in so many slides or in the other language. */
const DECK_ANEW = (t: string): boolean => /\b(?:too|trop) (?:long|short|court)|\b(?:same|memes?) (?:slides?|deck|diapos?\w*)/.test(t) || COUNT_OF_SLIDES.test(t) || (IN_LANGUAGE.test(t) && (N_SLIDES.test(t) || /^(?:(?:and|now|et|maintenant),? )*(?:in|en) \w+\b|\b(?:it|this|that|them|everything|ca|cela|tout)\b/.test(t)));

/** How a change to a text is asked of the model. */
export function editShape(text: string): "insert" | "delete" | "whole" | "points" {
  const t = plain(text);
  if (DELETE.test(t)) return "delete";
  if (INSERT.test(t) || ONE_MORE.test(t)) return "insert";
  return WHOLE.test(t) && !PART.test(t) ? "whole" : "points";
}

const INK = "(?:red|green|yellow|orange|blue|pink|purple|gr[ae]y|rouges?|verte?s?|jaunes?|bleue?s?|roses?|violet(?:te)?s?|gris(?:es?)?)";
const PAINTS = new RegExp(`(?:^|[.,;!?]\\s*|\\b(?:and|then|et|puis|please|you|to|peux-tu|pouvez-vous|de)\\s+)(?:highlight|colou?r|surlign|colori|color)\\w*\\b|\\b(?:mark|show|put|make|turn|flag|paint|set|have|want|mets?|mettre|mettez|marque[rz]?|affiche[rz]?|veux|voudrais)\\b[^.!?]*\\b(?:in|en) ${INK}\\b|\\b(?:make|turn|paint)\\b[^.!?]*\\b${INK}(?=\\s*(?:$|[.,;!?)]|and\\b|if\\b|when\\b|where\\b|please\\b))`);
/** « Mark the late ones in red », and not « the price of the red lamp ». */
export const asksColour = (request: string): boolean => PAINTS.test(plain(request));
/** A colour that a cell cannot have. */
export const namesInk = (request: string): boolean => /\b(?:orange|blue|pink|purple|gr[ae]y|bleue?s?|roses?|violet(?:te)?s?|gris(?:es?)?)\b/.test(plain(request));

const TOTAL_ONLY = /\b(?:please|add|insert|calculate|compute|make|put|give|show|me|us|the|an?|and|of|in|to|for|at|on|under|below|all|each|every|this|that|these|my|it|numbers?|amounts?|figures?|columns?|rows?|lines?|sheets?|tables?|files?|bottom|end|totals?|sums?|averages?|(?:s'il|svp|ajoute|insere|calcule|fai|met|donne|montre)(?:[rzs]|tes|tez)?|(?:te|vous) plait|moi|nous|les?|la|l'|des?|du|d'|une?|et|en|au|aux|a|sur|sous|pour|dans|chaque|tou(?:te)?s|ce(?:s|tte)?|mon|mes|ca|nombres?|montants?|chiffres?|colonnes?|lignes?|feuilles?|tableaux?|fichiers?|bas|fin|totaux|sommes?|moyennes?)(?![\w'])/g;

/** « Add the totals » and nothing else: code does it alone. « Sort it and add a total » is for the model. */
export const wantsTotals = (text: string): "SUM" | "AVERAGE" | null => {
  const t = plain(text);
  if (/[^\s.,;:!?-]/.test(t.replace(TOTAL_ONLY, " "))) return null;
  if (/\b(?:averages?|moyennes?)\b/.test(t)) return /\b(?:totals?|totaux|sums?|sommes?)\b/.test(t) ? null : "AVERAGE";
  return /\b(?:totals?|totaux|sums?|sommes?)\b/.test(t) ? "SUM" : null;
};
