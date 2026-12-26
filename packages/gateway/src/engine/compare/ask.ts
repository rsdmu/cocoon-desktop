import { fold } from "../language.js";
import { PLEASE } from "../orders.js";

const DIFFERENCES = "(?:differences?|changes|changements?|modifications?|ecarts?)";
const DONE = "(?:changed|modified|different|added|removed|deleted|replaced|moved)";
const FAIT = "(?:change|modifie|differente?|ajoute|retire|enleve|supprime|remplace|deplace|nouveau)(?:e?s?)";
const BIG = "(?:(?:the|all|any|every|main|key|major|important|biggest|exact|real|new|little|small|two|les?|la|l'|toute?s|tous|principaux|principales?|grandes?|vraies?|petites?|nouveaux|nouvelles) ?)*";
const WHO = "(?:they|he|she|it|we|you|i|someone|somebody|the \\w+|\\p{L}+)";
const QUI = "(?:ils?|elles?|on|nous|vous|tu|quelqu'un|(?:l'|(?:le|la|les|mon|ma|mes|notre|nos|votre|vos|son|sa) )?\\p{L}+)";
/** « What changes should I make? » asks for an opinion. */
const NOT_ADVICE = "(?! (?:should|would|could|can|must|shall|need|do|to|dois|doit|devrais|devrait|devrions|faut|faudrait|faire|puis|peut)\\b)";

/** « What changed? », « qu'est-ce qui a changé ? », « show me the differences », « compare ces deux contrats ». */
const ASKS: readonly RegExp[] = [
  `what(?:'s| is| are| was| were| has| have)?(?: (?:been|exactly|actually|really|now|all))* ${DONE}`,
  `what(?:'s| is| are| were)? ${BIG}${DIFFERENCES}${NOT_ADVICE}`,
  "what(?:'s| is) new(?= (?:in|with|here|between)\\b|[ ?.!]*$)",
  `what ${WHO} (?:(?:have|has|had) )?${DONE}`,
  `what (?:did|has|have) ${WHO} (?:\\w+ )?(?:change|modify|add|remove|${DONE})`,
  `(?:which|what) (?:parts?|sections?|clauses?|paragraphs?|articles?|sentences?|lines?|things?|words?|numbers?|amounts?) (?:is |are |has |have |was |were |did )?(?:been |they )?(?:change|${DONE})`,
  `(?:qu'est-ce )?(?:ce )?qui (?:a|ont|est|sont|change)(?: (?:ete|vraiment|bien|exactement|encore))*(?: ${FAIT})?(?=$|[ ?.!])(?<=${FAIT}|change)`,
  `(?:qu'est-ce qu|ce qu)(?:e |')${QUI}(?: y)? (?:a|ont|as|avez|avons)(?: \\p{L}+)? ${FAIT}`,
  `qu'(?:a|ont|avez|as)(?:-t)?-${QUI} ${FAIT}`,
  `(?:c'est quoi |quel(?:le)?s? (?:est |sont |ont ete )?)${BIG}${DIFFERENCES}${NOT_ADVICE}`,
  `(?:quoi|qu'est-ce qu'il y a) de (?:change|different|nouveau|neuf)`,
  `(?:show|list|find|spot|highlight|identify|point out|summari[sz]e|sum up|check|check for|look for|track|montre[rz]?|liste[rz]?|trouve[rz]?|indique[rz]?|releve[rz]?|repere[rz]?|signale[rz]?|enumere[rz]?|resume[rz]?|verifie[rz]?|cherche[rz]?|note[rz]?)(?:[- ](?:me|us|moi|nous))? ${BIG}${DIFFERENCES}`,
  `(?:make|do|write|draw up|give|fais|faites|faire|dresse[rz]?|prepare[rz]?|donne[rz]?)?(?:[- ](?:me|us|moi|nous))? ?(?:an?|une?|the|la|le|les) (?:\\p{L}+ ){0,2}(?:list|summary|comparison|liste|resume|comparaison|bilan)(?: (?:of|de|des|du|entre|between)\\b.*)?(?<=comparison.*|comparaison.*|${DIFFERENCES}.*)`,
  `${BIG}${DIFFERENCES}(?! (?:is|are|was|were|look|seem|est|sont|ont|me|you|vous|we|i|je|in|to|a|au|aux)\\b)`,
  `(?:(?:is|are) there|y a[- ]t[- ]il|il y a|est-ce qu'il y a|(?:do|can) you see|vois-tu|voyez-vous) (?:any |some |des |une |un |a |beaucoup de |many )?${BIG}${DIFFERENCES}`,
  `(?:are|is) (?:they|these|those|both|the two|this|it|that)(?: \\p{L}+){0,4} (?:the same(?= (?:text|thing|document|file|version|contract|letter|words?)\\b|[ ?.!]*$)|identical|different)`,
  `(?:est-ce que |est-ce )?(?:c'est|ce sont|sont-(?:ils|elles)|(?:les deux|ils|elles|ces deux|les)(?: \\p{L}+){0,2} sont)(?: \\p{L}+){0,2} (?:la meme chose|les memes|le meme|la meme|identiques?|pareil\\p{L}*|differente?s?)`,
  "compare[rz]?",
].map((form) => new RegExp(`^(?:${form})(?![\\p{L}\\p{N}])`, "u"));

/** « Write her what changed », « … and put it in a table »: something is to be made or done with it. */
const DOES = "(?:write|draft|reply|send|translate|rewrite|update|apply|merge|accept|reject|undo|keep|put|e-?mail|ecri(?:s|re|vez)|redige[rz]?|reponds?|repondre|repondez|envoie|envoye[rz]|traduis\\w*|traduire|applique[rz]?|fusionne[rz]?|accepte[rz]?|refuse[rz]?|rejette|rejete[rz]|annule[rz]?|garde[rz]?|mets|mettre|mettez)";
const ELSE = new RegExp(
  `(?:^|\\b(?:and|then|so i can|to|et|puis|pour) (?:l'|le |la |les |me |lui |leur )?)${DOES}\\b` +
    "|\\b(?:in|into|as|by|dans|en|par|sous forme de|avec) (?:an? |une? )?(?:\\w+ )?(?:tables?|spreadsheet|letter|e-?mail|slides?|report|memo|tableau|chiffrier|lettre|courriel|diapositives?|rapport|note)\\b",
);
/** « The other way round », « c'est l'inverse »: said of the comparison just above. */
const SWAPS = /^(?:(?:it's|it is|its|c'est|this is|that's|you have (?:it|them)|vous les avez|tu les as|sorry|desolee?|oops|oups)[\s,.:]+)*(?:(?:exactly|just|plutot|justement) )?(?:(?:the )?(?:other|wrong) way (?:a?round|about)|(?:the )?(?:opposite|reverse|reversed|backwards)|l'inverse|inverses?|le contraire|a l'envers|dans l'autre sens|(?:swap|switch|reverse|invert)(?: (?:them|the two|it|both|the (?:files|versions|order)))?|inverse[rz]?(?:[- ]les)?(?: (?:les (?:deux|versions|fichiers)|l'ordre))?)[\s.!]*$/;

/** What comes before the thing asked: « could you tell me », « j'aimerais savoir ». */
const TELL = /^(?:(?:to )?(?:know|see|understand|find out)|savoir|voir|connaitre|comprendre|(?:tell|show|give) (?:me|us)|(?:dis|dites|montre[rz]?|explique[rz]?|donne[rz]?)[- ](?:moi|nous)|dire|montrer|(?:explain|expliquer)(?: to me)?|je (?:veux|voudrais|souhaite)|j'aimerais|wondering|exactly|exactement|in short|en bref|(?:find|list|check|spot|highlight|summari[sz]e|liste[rz]?|trouve[rz]?|resume[rz]?|verifie[rz]?|indique[rz]?)(?= (?:what|which|ce qu)))[\s,:]+/;

function bare(request: string): string {
  let text = fold(request).replace(/\s+/g, " ").trim();
  for (let before = ""; before !== text; ) {
    before = text;
    text = text.replace(PLEASE, "").replace(TELL, "").trim();
  }
  return text;
}

/** Is it to compare two versions, and nothing else? */
export function asksToCompare(request: string): boolean {
  const text = bare(request);
  return text.length <= MOST && !ELSE.test(text) && ASKS.some((one) => one.test(text));
}
/** A longer request says more than « compare these ». */
const MOST = 400;

/** « Compare these two offers » may be about two things that are not versions of each other: only a model can weigh them. */
export const saysVersions = (request: string): boolean => !/^compare/.test(bare(request)) || /\bversions?\b/.test(bare(request));

export const asksToSwap = (request: string): boolean => SWAPS.test(bare(request));
