import { fold } from "../language.js";
import { PLEASE } from "../orders.js";
import { ageTold, filesNamed, marked, olderSaid } from "./said.js";
import { courtesy, story, THANKS } from "./told.js";

const DIFFERENCES = "(?:differences?|changes|changements?|modifications?|ecarts?)";
const DONE = "(?:changed|modified|different|added|removed|deleted|replaced|moved)";
const FAIT = "(?:change|modifie|differente?|ajoute|retire|enleve|supprime|remplace|deplace|nouveau)(?:e?s?)";
const BIG = "(?:(?:the|all|any|every|main|key|major|important|biggest|exact|real|new|little|small|two|les?|la|l'|toute?s|tous|principaux|principales?|grandes?|vraies?|petites?|nouveaux|nouvelles) ?)*";
const WHO = "(?:they|he|she|it|we|you|i|someone|somebody|the \\w+|[a-z]+)";
const QUI = "(?:ils?|elles?|on|nous|vous|tu|quelqu'un|(?:l'|(?:le|la|les|mon|ma|mes|notre|nos|votre|vos|son|sa) )?[a-z]+)";
const SHOW = "(?:show|list|find|spot|highlight|identify|point out|summari[sz]e|sum up|check|check for|look for|track|give|tell|montre[rz]?|liste[rz]?|trouve[rz]?|indique[rz]?|releve[rz]?|repere[rz]?|signale[rz]?|enumere[rz]?|resume[rz]?|verifie[rz]?|cherche[rz]?|note[rz]?|donne[rz]?|dis|dites)(?:[- ](?:me|us|moi|nous))?";

/** « What changed? », « qu'est-ce qui a changé ? », « show me the differences », « compare ces deux contrats ». */
const ASKS: readonly RegExp[] = [
  `what(?:'s|s| is| are| was| were| has| have)?(?: (?:been|exactly|actually|really|now|all))* ${DONE}`,
  `what(?:'s|s| is| are| were)? ${BIG}${DIFFERENCES}(?: (?:are there|did (?:they|he|she|you) make|(?:were|was|have been) made))?`,
  "what(?:'s|s| is) new",
  `what ${WHO} (?:(?:have|has|had) )?${DONE}`,
  `what (?:did|has|have) ${WHO} (?:\\w+ )?(?:change|modify|add|remove|${DONE})`,
  `(?:which|what) (?:parts?|sections?|clauses?|paragraphs?|articles?|sentences?|lines?|things?|words?|numbers?|amounts?) (?:is |are |has |have |was |were |did )?(?:been |they )?(?:change|${DONE})`,
  `(?:has|have|did) (?:anything|something) (?:else )?(?:been )?(?:change|${DONE})`,
  `(?:qu'est-ce )?(?:ce )?qui (?:a|ont|est|sont|change)(?: (?:ete|vraiment|bien|exactement|encore))*(?: ${FAIT})?(?<=${FAIT}|change)`,
  `(?:qu'est-ce qu|ce qu)(?:e |')${QUI}(?: y)? (?:a|ont|as|avez|avons)(?: [a-z]+)? ${FAIT}`,
  `qu'(?:a|ont|avez|as)(?:-t)?-${QUI} ${FAIT}`,
  `(?:est-ce que )?(?:quelque chose|quelque-chose) a (?:ete )?${FAIT}`,
  `(?:c'est quoi |quel(?:le)?s? (?:est |sont |ont ete )?)${BIG}${DIFFERENCES}(?: (?:ont ete (?:faite?s?|apportee?s?)|y a-t-il|(?:${QUI} )?(?:a|ont)-(?:t-)?(?:il|elle|on|ils|elles) (?:faite?s?|apportee?s?)))?`,
  "(?:quoi|qu'est-ce qu'il y a) de (?:change|different|nouveau|neuf)",
  `(?:${SHOW} )?${BIG}${DIFFERENCES}`,
  `(?:(?:make|do|write|draw up|fais|faites|faire|dresse[rz]?|prepare[rz]?|${SHOW})(?:[- ](?:me|us|moi|nous))? )?(?:an? |une? |the |la |le |les )?(?:[a-z]+ )?(?:list|summary|liste|resume|bilan) (?:of |de |des |du )${BIG}${DIFFERENCES}`,
  `(?:(?:make|do|fais|faites|faire|${SHOW})(?:[- ](?:me|us|moi|nous))? )?(?:an?|une?|the|la) (?:[a-z]+ )?(?:comparison|comparaison)`,
  `(?:(?:is|are) there|y a[- ]t[- ]il|il y a|est-ce qu'il y a|(?:do|can) you see|vois-tu|voyez-vous) (?:any |some |des |une |un |a |beaucoup de |many )?${BIG}${DIFFERENCES}`,
  `(?:are|is) (?:(?:these|those|both|the|two|this|that|my|our|files?|versions?|documents?|contracts?|texts?|leases?|letters?|ones?) ){1,5}(?:exactly |really |still )?(?:the same(?: (?:text|thing|document|file|version|contract|letter|words?))?|identical|different)`,
  "(?:are|is) (?:they|it)(?: (?:both|all|exactly|really|still))* (?:the same(?: (?:text|thing|document|file|version|contract|letter|words?))?|identical|different)",
  `(?:est-ce que |est-ce )?(?:c'est|ce sont|sont-(?:ils|elles)|(?:(?:les|ces|deux|mes|nos|ils|elles|fichiers?|versions?|documents?|textes?|contrats?|baux|lettres?) ){1,4}sont)(?: (?:bien|vraiment|exactement|encore|toujours|tous|toutes|les deux))* (?:la meme chose|le meme (?:texte|document|fichier|contrat)|la meme version|les memes?|identiques?|pareil(?:le)?s?|differente?s?)`,
  "compare[rz]?(?:-les)?",
].map((form) => new RegExp(`^(?:${form})(?![a-z0-9])`));

/** Words that ask for nothing more. */
const ALSO = /^[ ,]*(?:please|pls|exactly|exactement|here|ici|now|maintenant|today|thanks?|thank you|merci|svp|stp|s'il (?:te|vous) plait|in detail|en detail|briefly|brievement|in short|en bref|word (?:for|by) word|mot (?:a|pour|par) mot|line by line|ligne par ligne|point by point|point par point|overall|au juste|for me|pour moi)(?![a-z0-9])/;
const DONE_TOO = new RegExp(`^ ?(?:,|and|or|et|ou)(?: (?:and|or|et|ou))?(?: (?:what|which|ce qui|qui))?(?: (?:was|were|is|has|have|been|a|ont|ete|est|sont))* (?:${DONE}|${FAIT})(?![a-z0-9])`);
const NEXT = /^(?: ?[.?!,;:]+ ?(?:and|then|et|puis)?| (?:and|then|et|puis|&))(?: |$)/;

/** What comes before the thing asked: « could you tell me », « j'aimerais savoir ». */
const TELL = /^(?:(?:to )?(?:know|see|understand|find out)|savoir|voir|connaitre|comprendre|(?:tell|show|give) (?:me|us)|(?:dis|dites|montre[rz]?|explique[rz]?|donne[rz]?)[- ](?:moi|nous)|dire|montrer|explain|expliquer|(?:explain|expliquer)(?: to me)?|je (?:veux|voudrais|souhaite)|j'aimerais|i(?:'d| would) like|i want|we want|wondering|exactly|exactement|in short|en bref|(?:find|list|check|spot|highlight|summari[sz]e|liste[rz]?|trouve[rz]?|resume[rz]?|verifie[rz]?|indique[rz]?)(?= (?:what|which|ce qu|si |if )))[\s,:]+/;
/** « These are two versions of our lease », said before or after the question. */
const GIVES = /^(?:here (?:is|are)|voici|voila|(?:these|this|those|they) (?:is|are)|ce sont|c'est|j'ai|i have)(?: (?:an?|une?|des|of))?(?= )/;
const filesGiven = (text: string): number => {
  const start = GIVES.exec(text)?.[0].length ?? 0;
  const thing = start && filesNamed(text.slice(start));
  return thing && start + thing;
};

function bare(request: string): string {
  let text = request.trim();
  for (let before = ""; before !== text; ) {
    before = text;
    text = text.slice(courtesy(text)).replace(/^[\s,.!?;:-]+/, "").replace(PLEASE, "").replace(TELL, "").trim();
  }
  return text;
}

/** A longer request says more than « compare these ». */
const MOST = 300;

/**
 * Is it to compare two versions, and nothing else? Every word of the request has to be known: « … and tell me which to
 * take », « … in the law » ask for more than a list, and get the ordinary answer. So does what is in doubt.
 */
export function asksToCompare(request: string, names: readonly string[] = []): boolean {
  if (request.length > MOST) return false;
  let rest = marked(request, names);
  let asked = false;
  for (;;) {
    rest = bare(rest);
    const ask = Math.max(...ASKS.map((form) => form.exec(rest)?.[0].length ?? 0));
    const known = ask || ageTold(rest) || Math.max(filesGiven(rest), story(rest));
    if (!known) return asked && !rest;
    asked ||= ask > 0;
    rest = rest.slice(known);
    for (let before = ""; before !== rest; ) {
      before = rest;
      const gap = /^[ ,]*/.exec(rest)![0].length;
      const polite = courtesy(rest.slice(gap));
      rest = rest.slice(polite && gap + polite).replace(asked ? DONE_TOO : "", "").replace(ALSO, "");
      rest = rest.slice(filesNamed(rest));
    }
    if (/^[\s.?!,;:]*$/.test(rest)) return asked;
    const next = NEXT.exec(rest);
    if (!next) return false;
    rest = rest.slice(next[0].length);
  }
}

/** « Compare these two offers » may be about two things that are not versions of each other: only a model can weigh them. */
export const saysVersions = (request: string): boolean => {
  const text = bare(fold(request).replace(/\s+/g, " "));
  return !/^compare/.test(text) || /\bversions?\b/.test(text);
};

/** « The other way round », « you got it backwards », « c'est l'inverse »: said of the comparison just above. */
const TURN = "(?:(?:exactly|just|plutot|justement) )?(?:(?:the )?(?:other|wrong|opposite) way(?: (?:a?round|about))?|(?:the )?(?:opposite|reverse|reversed|backwards?|inverted|swapped)|l'inverse|inverses?|le contraire|a l'envers|dans (?:l'autre|le mauvais) sens)";
const REGRETS = new RegExp(`(?:[ ,.!]+(?:sorry|please|desolee?|svp|stp|${THANKS}))?[ .!]*$`);
const TURNS = [
  new RegExp(`^(?:(?:it's|it is|its|c'est|this is|that's) )?${TURN}$`),
  new RegExp(`^(?:i think |je crois que )?(?:you|tu|vous)(?:'ve|'re)?(?: (?:have|has|are|as|avez|les|l'))*(?: ?(?:got|had|did|put|read|took|mis|pris|fait|compris))?(?: (?:it|them|this|that|les|ca|cela))? ${TURN}$`),
  /^(?:you(?:'ve| have)? (?:swapped|reversed|inverted|switched)(?: (?:them|it|the (?:two|files|versions)))?|(?:tu|vous)(?: (?:les|as|avez))+ inversee?s?(?: les (?:deux|versions|fichiers))?)$/,
  /^(?:swap|switch|reverse|invert|turn)(?: (?:them|the two|it|both|the (?:files|versions|order)))?(?: (?:a?round|over))?$/,
  /^inverse[rz]?(?:[- ]les)?(?: (?:les (?:deux|versions|fichiers)|l'ordre))?$/,
];
const NO = /^(?:(?:no|non|nope|sorry|desolee?|oops|oups|actually|en fait|wait|attends?|attendez|hmm+|mais|but)[\s,.:!]+|(?:wrong|faux)[,.!]+\s*)+/;

/** After a comparison: which of its two versions is the older, when that is all the person says. */
export function turned(request: string, names: readonly [string, string]): 0 | 1 | null {
  if (request.length > MOST) return null;
  const text = bare(marked(request, names).replace(NO, "")).replace(NO, "");
  if (TURNS.some((form) => form.test(text.replace(REGRETS, "")))) return 1;
  const told = ageTold(text);
  return told && /^[ .!,]*$/.test(text.slice(told)) ? olderSaid(request, names) : null;
}
