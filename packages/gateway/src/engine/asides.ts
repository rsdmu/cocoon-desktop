import { marked } from "@cocoon/harness";
import { fold as folded } from "./language.js";

/** « Vœux », « sœur »: one letter for the eye, and none that « \w » knows. */
const fold = (text: string): string => folded(text).replace(/œ/g, "oe").replace(/æ/g, "ae");

/**
 * With a text open on the left, much of what is asked has nothing to do with it: how a word is spelled, ideas for
 * something else, a sentence brought to be made shorter. Read with the open text, such a request is answered « the
 * document does not say », or changes a letter that nobody spoke of.
 */

const ANY_QUOTE = /[«“"][^«»“”"\n]+[»”"]|(?<=^|\s)['‘][^'‘’\n]{2,40}['’](?=[\s,.?!]|$)/g;
/** « Thanks! By the way, … »: what comes before a question. */
export const LEAD = /^(?:(?:(?:thanks|thank you|thx|great|perfect|merci|parfait|super|hey|hi|hello|ok|okay|so|and|also|now|by the way|(?:just an? )?(?:quick|random|silly|small|unrelated|dumb|stupid) (?:question|one)|(?:it )?has nothing to do with (?:this|it),? but|nothing to do with (?:this|it),? but|(?:off topic|unrelated),? but|i (?:always|never|can never|keep)(?: can)? (?:forget|forgetting|remember|mix (?:it|them|these) up|know)|remind me|please|bonjour|salut|allo|sinon|(?:(?:petite|une petite) )?question (?:rapide|bete|niaiseuse|en passant)|(?:ca n'a )?rien a voir,? mais|j'oublie (?:toujours|tout le temps)|je (?:ne )?(?:me souviens|me rappelle|sais) (?:jamais|plus)|je me trompe toujours|rappelle[- ]moi|en passant|au fait|alors|dis|et|maintenant)[,:! ]+)|(?:(?:can|could|would) you (?:please )?|(?:peux-tu|pourrais-tu|pouvez-vous|pourriez-vous|tu peux|vous pouvez) (?:me )?|(?:in general|en general|par curiosite|just wondering),? ))+/;
/** The request folded, its politeness off, with « x » in the place of what stands between marks. */
const bareOf = (request: string): string => fold(request.replace(ANY_QUOTE, "«x»")).trim().replace(LEAD, "");

const ASK_FOR = "(?:(?:what(?:'s| is| are| would be)|give(?: me| us)?|find(?: me| us)?|suggest|i need|is there|do you (?:have|know)|donne[rz]?|trouve[rz]?|propose[rz]?|cherche[rz]?|suggere[rz]?|quel(?:le)? (?:est|serait)|c'est quoi|y a-t-il|as-tu|avez-vous|connais-tu|connaissez-vous)(?:[- ](?:moi|nous))? )?";
/** Of the words themselves, and not of what a text says with them. */
const OF_WORDS = new RegExp(
  `^(?:${[
    "how (?:do|does|would|should|can|is|are) (?:(?:i|you|we|one|people) )?(?:spell|pronounce|hyphenate|conjugate|write|say)\\b",
    "how (?:is|are) .{1,40} (?:spelled|spelt|pronounced|written)\\b",
    `${ASK_FOR}(?:(?:an?|the|some|another|any|two|three|un|une|des|le|la|l'|d'autres|deux|trois|quelques) ?)?(?:(?:good|better|other|simple|simpler|short|nice|nicer|more formal|bon|autre|autres|meilleur|simple) ){0,2}(?:synonyms?|antonyms?|opposites?|plurals?|words?|spelling|past tense|past participle|infinitive|participe passe|infinitif|abbreviations?|synonymes?|antonymes?|contraires?|pluriel|feminin|masculin|mots?|abreviations?|orthographe) (?:of|for|de|d'|du|pour|a) ?`,
    "(?:(?:think of|do you know|need|give(?: me| us)?|find(?: me| us)?|what(?:'s| is)|i need|donne[rz]?-moi|trouve[rz]?-moi|connais-tu|quel est) )?(?:an?|the|another|un|une|le|un autre) (?:[a-z-]+ ){0,2}(?:word|mot) (?:[a-z]+ ){0,2}(?:for|than|that means|meaning|pour(?: dire)?|que|qui (?:veut dire|signifie)) ",
    "(?:is|are) «x» (?:correct|right|wrong|proper|good english|well written|grammatical|ok|okay)\\b", "(?:est-ce que )?«x»,? (?:est|est-il|est-ce|c'est|ca se) (?:que c'est )?(?:correct|juste|bon|bien (?:ecrit|dit)|dit|ecrit|du bon francais)\\b",
    "an? (?:accent|hyphen|apostrophe|dash|space|silent [a-z]|double [a-z]) (?:on|in|over|between) (?:the word )?«x»", "un(?:e)? (?:accent|trait d'union|apostrophe|cedille|trema|espace|double [a-z]|[a-z]) (?:sur|a|dans|entre|au mot|a la fin de) (?:le mot )?«x»",
    "(?:does|do) (?:the (?:word|expression) )?«x» (?:even |really |actually )?exist\\b", "(?:est-ce que )?(?:le mot |l'expression |ca )?«x»,? (?:ca |il |elle )?(?:existe|se dit)(?:-t-il|-t-elle|-tu)?\\b", "such an? (?:word|expression) as «x»", "is «x» even\\b", "ca (?:existe|se dit)(?:-t-il|-tu)?,? (?:le mot |l'expression )?«x»",
    "is «x» (?:an? )?(?:real |correct |proper |good )?(?:word|verb|noun|adjective|expression|english|french)\\b", "(?:est-ce que )?«x» (?:est|est-il|est-ce) (?:bien )?(?:une? )?(?:vrai )?(?:mot|verbe|nom|adjectif|expression|francais|anglais)\\b",
    "comment (?:est-ce qu(?:e |'))?(?:(?:on|je|j'|tu|ca) ?)?(?:s'|se )?(?:ecri\\w*|epelle\\w*|prononce\\w*|dit|dit-on)\\b",
    "(?:is it(?: (?:better|right|correct) to (?:say|write))?|do (?:you|we|i) (?:say|write|spell)|should (?:i|we|one) (?:say|write)|which is (?:right|correct)[:,]?|(?:est-ce(?: qu'on (?:dit|ecrit))?|c'est|dit-on|ecrit-on|on (?:dit|ecrit)|faut-il (?:dire|ecrire)|doit-on (?:dire|ecrire))) ?«x» (?:or|ou) «x»",
  ].join("|")})`,
);
/** « What does « RSVP » mean? »: a file may say what its own words mean. */
const OF_MEANING = /^(?:what (?:does|do) .{1,40} (?:mean|stand for)\b|what(?:'s| is) the (?:meaning|definition) of |que (?:veut dire|veulent dire|signifie\w*) |qu'est-ce que (?:ca )?(?:veut dire|signifie) |(?:que|qu'est-ce que) .{1,40} (?:veut dire|signifie)\b|define |definis )/;

/** Something that is there already, or somebody spoken of: said of the open text, or of what came before. */
const POINTS = /\b(?:the|this|that|these|those|it|its|here|there|my|our|your|his|her|hers|their|theirs|he|she|him|they|them|we|us|mine|ours|ones|ce|cet|cette|ces|ca|cela|ceci|celui|celle|ceux|celles|ici|la-dedans|la-dessus|mon|ma|mes|ton|ta|tes|son|sa|ses|notre|nos|votre|vos|leurs?|(?<!-t-|-)(?:il|elle|ils|elles)|lui|eux|nous|y)\b|\b[jtsmn]'en\b/;
/** Of any text: « any typos? », « too long? ». */
const OF_A_TEXT = /\b(?:words?|letters?|pages?|paragraphs?|sentences?|lines?|typos?|mistakes?|errors?|spelling|grammar|tone|wording|missing|unclear|text|draft|version|mots?|lettres?|paragraphes?|phrases?|lignes?|fautes?|erreurs?|coquilles?|orthographe|grammaire|ton|(?<=^|\b(?:it|this|est-ce|c'est) )(?:too|trop) [a-z]+|formulation|manque\w*|texte|brouillon|requests?|purpose|clear|convincing|persuasive|demandes?|but principal|claire?|convaincante?|part|passages?|partie)\b/;
/** Somebody or something of before, which has no name here. « How long does it take », « this summer » point at nothing. */
const REFERS = /\b(?:this(?! (?:year|month|week|morning|afternoon|evening|spring|summer|fall|winter|christmas)\b)|that|these|those|its|it(?! takes?\b)(?<!\bwhat time is it)(?!(?<=\bis it) (?:ok|okay|better|best|safe|true|possible|legal|rude|polite|normal|necessary|worth|bad|good|healthy|correct|right|too late)\b.* (?:to|that|if)\b)|here|there(?<!\b(?:is|are) there)|his|her|hers|their|theirs|he|she|him|they|them|we|us|ours|(?<!-)ce(?! qu)|cet|cette(?! (?:annee|semaine)\b)|ces|ca|cela|ceci|celui|celle|ceux|celles|ici|la-dedans|la-dessus|(?<!\b(?:my|our|a|and) )son|sa|ses|leurs?|(?<!-t-|-)(?:elle|ils|elles)|lui|eux|nous)\b/;
/** Of what one wrote, and whether it is right: « who signed? », « did I forget something? », « is anything repeated? ». */
const OF_WRITING = /\b(?:sign(?:s|ed|ing)?|forg[eo]t\w*|mention\w*|sa(?:y|ys|id)|tells?|told|written|wrote|address(?:ed)?|sent|sounds?|reads?|repeat\w*|includ\w*|attach\w*|enclos\w*|explain(?:s|ed)|ask(?:s|ed)|remove|delete|cut|signe\w*|oubli\w*|mentionn\w*|di[st]|ecri(?:s|t|te|ts|tes|vez)|adress\w*|envoy\w*|repet\w*|inclu\w*|joint\w*|explique|enleve\w*|retire\w*|tout y est)\b|\b(?:did|have|am|was) i\b|\b(?:ai-je|suis-je|j'ai|je suis)\b(?! besoin)/;
/** « Je suis allergique aux noix, que puis-je… »: said of oneself, and then the question. */
const OF_ONESELF = /^(?:je suis|j'ai|i am|i'm|i have) [^?]{3,}?[,.;:] (?=.{8,}$)/;
/** « Who pays? », « how many are coming? »: only the text can know, unless it is asked of any person, any egg, or a country. */
const OF_AN_EVENT = /^(?:is|was|were|will|who|whom|whose|by whom|when|where|which|how (?:long|big|far|old|large|hard|tall|wide|heavy|busy|late|early|loud|strict|crowded) (?=will|is|are|was)|how (?:many|much)|what (?:time|day|date|year)|qui|par qui|a qui|quand|ou|combien(?! de temps (?:se|ca|cela|faut-il|faut|peut-on|met|prend) )|quel(?:le)?s?|a quelle|de quelle|en quelle)\b/;
const OF_ANY = /\b(?:the (?:\w+est|most|first)|l[ea]s? plus|quel(?:le)?s? (?:est|sont) (?:l[ea]s? |l')\w+ (?:de|du|des|d')|une?|should|could|can|would|usually|normally|generally|in general|peut|peut-on|doit-on|faut-il|d'habitude|normalement|en general|world|monde|combien d\S* ?[a-z]+ (?:y a-t-il|il y a) (?:en|dans une?))\b/;
/** « How many days are in a year? ». « À », without its accent, is no « a ». */
const OF_ANY_ONE = /^(?:is|was|were|will|who|whom|whose|by whom|when|where|which|how|what)\b.*\ban?\b/;
/** What comes back every year, or that anybody does: « when do the clocks change? », « quand plante-t-on les tomates? ». */
const EVERY_YEAR = /\b(?:clocks|daylight saving|easter|christmas|thanksgiving|halloween|hanukkah|ramadan|diwali|lent|new year|leap year|(?:mother|father|valentine|labou?r|canada|family|remembrance|boxing)'?s?'? day|equinox|solstice|tax(?:es)? (?:due|season)|changement d'heure|l'heure (?:d'ete|d'hiver|avancee|normale)|change\S* l'heure|paques|noel|action de grace|carnaval|careme|jour de l'an|fete d(?:es (?:meres|peres|patriotes)|u (?:travail|canada))|saint-(?:jean|valentin)|equinoxe|impots)\b|^when (?:do|does) (?:[a-z]+ ){1,3}(?:bloom|flower|hatch|migrate|ripen|hibernate|sprout|nest|fall|rise|set)\b|^quand (?:est-ce que )?(?:l[ea]s? )?(?:[a-z]+ )?(?:fleuri\w*|eclo\w*|migre\w*|muri\w*|pousse\w*|tombe\w*|hiberne\w*)\b|^quand (?:est-ce qu'on [a-z]+|[a-z]+(?:-t)?-on) (?:l[ea]s? |l'|des |du )/;
/** What people arrange among themselves: who comes, what is brought, what is allowed. Only the text can know it, and it may be silent. */
const ARRANGED = /\b(?:allowed|provided|permitted|included|welcome|needed|required|necessary|available|invited|expected|coming|attending|going|registered|booked|reserved|confirmed|cancell?ed|postponed|open|closed|free|paid|due|in charge|responsible|(?:is|are) left|remaining|restent?|reste-t-il|brings?|(?<!\b(?:quels?|les|des|un|ce|de|du|le) )pays?|meet|starts?|begins?|leaves?|(?<!n')arrives?(?! pas| a )|register|sign up|attend|wears?|worn|dress(?:ed)?|plays?|serve[ds]?|accept\w*|access\w*|wheelchairs?|parking|tickets?|part(?:y|ies)|food|dessert|snacks?|lunch|dinner|breakfast|repas|souper|dejeuner|doors?|rooms?|(?:which|what) (?:day|bus|form|time (?!zone|is it))|seats?|chairs?|guests?|volunteers?|permise?s?|autorisee?s?|fournie?s?|inclu(?:s|ses?)|comprise?s?|bienvenue?s?|necessaires?|requise?s?|disponibles?|invitee?s?|attendue?s?|inscrite?s?|reservee?s?|confirmee?s?|annulee?s?|reportee?s?|(?:est|sont|sera|seront|reste|restent)(?:-(?:il|elle|ils|elles|ce))? (?:ouverte?s?|fermee?s?)|gratuite?s?|payante?s?|responsables?|apport\w*|pai\w+|pay(?:er|ez|ons)|rencontr\w*|commence\w*|fini(?:t|ssent|ra)|(?<!n')(?<!pas )arriv\w*\b(?! pas| a )|(?<!d'ou )vien(?:t|s|nent|dra|dront)|s'inscri\w*|habill\w*|port(?:e|er|ons|ez)|joue\w*|servi\w*|sert|fauteuil|aura(?:-t-il)?|stationnement|billets?|fetes?|a (?:manger|boire)|collations?|portes?|salles?|quels? (?:jour|autobus|bus|formulaire)|places?|chaises?|benevoles?)\b/;
/** « How many chairs do we need? »: of us, or of the very thing. « Le », « la » say nothing: « combien de pattes ont les araignées? ». */
/** A question that « yes » or « no » would answer. */
const YES_OR_NO = /^(?:(?:and|et|but|mais),? )?(?:(?:is|are|am|was|were|do|does|did|can|could|may|might|must|should|shall|will|would|has|have|had|est-ce|est-il|est-elle|sont-|peut|peuvent|puis-je|pouvons|pourra\w*|pourrait\w*|pourrons|doit|dois|doivent|devons|devra\w*|faut-il|faudra\w*|y a-t|y aura|il y a(?:ura)?|a-t-on|ont-|avons|aurons|sera|seront|serons)\b|(?!(?:pourquoi|quand|comment|combien|quel\w*|ou|a (?:quel\w*|quoi|qui)|qui|que|de (?:quel\w*|quoi)|d'ou|depuis|jusqu'a|en quel\w*)\b)(?:(?:l[ea]s? |l'|une? |mon |ma |mes |notre |nos )?[\w'-]+ ){1,6}[\w']+-(?:t-)?(?:il|elle|ils|elles|on)\b)/;
/** « Les voisins ont un rôle ? », « the pool is open? »: a statement, and only the mark makes it a question. */
const A_STATEMENT = /^(?:et |and |mais |but |donc |so )?(?:l[ea]s? |l'|un |une |des |du |mon |ma |mes |notre |nos |votre |vos |ce |cet |cette |ces |on |il |elle |ils |elles |tu |vous |nous |je |j'|c'est |ca |tout |chacun |personne |the |my |our |your |this |these |we |they |you |it |it's |there |everyone |nobody )/;
const ASKS_WHAT = /\b(?:who|whom|whose|what|when|where|why|how|which|qui|quoi|quand|ou|comment|combien|pourquoi|quel\w*|lequel|laquelle)\b|\bque\b.*\?|[a-z]-(?:t-)?(?:il|elle|ils|elles|on)\b/;
/** « S'il fait froid, on annule ? »: what is asked comes after. « If a plant has yellow leaves, … » is of any plant. */
const IN_CASE = /^(?:s'(?:ils?)?|si|if|when|in case|au cas ou) (?![^,?]*\b(?:an?|une?)\b)[^,?]+, /;
/** `whole`: the same request before « it » and « il » were taken out of it. */
function answersYesOrNo(text: string, whole = text): boolean {
  const said = whole.replace(IN_CASE, "");
  const states = /\?\s*$/.test(said) && A_STATEMENT.test(said) && !ASKS_WHAT.test(said) && !/, (?!(?:ils?|elles?|on|c'est|ca|it|they|he|she) )/.test(said);
  return states || YES_OR_NO.test(text.replace(IN_CASE, ""));
}
export const isYesOrNo = (request: string): boolean => answersYesOrNo(bareOf(request));
const PEOPLE = "(?:i|we|you|they|people|everyone|anyone|someone|somebody|anybody|kids?|child(?:ren)?|adults?|guests?|members?|parents?|friends?|seniors?|teens?|on|je|tu|nous|vous|gens|enfants?|adultes?|invites?|membres|amis?|aines|ados|quelqu'un)";
/**
 * « Do cats dream? », « is a tomato a fruit? », « can I freeze rice? », « is it rude to…? »: true or false wherever it is
 * asked. Any other yes or no is taken to be of the open text: « are bikes ok? », « is there live music? ».
 */
const OF_THE_WORLD = new RegExp(
  `^(?:(?:do|does|can) (?!(?:an? )?${PEOPLE}\\b)(?:an? )?[a-z-]+ (?!need|have|cost)[a-z]+|(?:is|are) (?:an? )?[a-z-]+ (?:really |actually )?an? (?!(?:good |bad |real )?(?:idea|problem|must|requirement|option|issue)\\b)[a-z]+` +
    `|(?:is|are) (?:an? )?[a-z-]+ (?:really |actually )?(?:good|bad|healthy|safe|toxic|poisonous|dangerous) (?:for|to) (?!(?:us|me|our|my|the|kids?|children)\\b)[a-z]+|est-ce (?!(?:possible|permis|autorise|necessaire|obligatoire|prevu)\\b)[a-z]+ (?:de |d')[a-z]+(?:er|ir|re)\\b|est-ce qu'on (?:met|ecrit|dit|prononce|accorde) (?:un |une )?[^ ]{1,8} (?:a|au|avec|dans) «x»` +
    `|(?:can|may|should|could) (?:i|you|we|one) (?:still |safely |also )?(?:freeze|refreeze|boil|bake|cook|fry|grill|roast|reheat|microwave|thaw|defrost|melt|peel|clean|wash|iron|sew|paint|glue|recycle|compost|grow|plant|prune|eat raw|eat|swallow|mix) (?!(?:the|our|my|there|here|at|in|inside|outside)\\b)[a-z]` +
    `|(?:(?:est-ce qu'on )?peut(?:-on)?|puis-je|est-ce que je peux|faut-il|doit-on) (?:congeler|recongeler|bouillir|cuire|frire|griller|rechauffer|fondre|eplucher|laver|nettoyer|repasser|peindre|coller|recycler|composter|planter|tailler|melanger|manger) (?!sur|la-bas|ici)` +
    `|(?:est-ce qu(?:e (?:l[ea]s? |l')|'une? ))(?!${PEOPLE}\\b)[\\w'-]+ (?!a |ont |aura|va |vont )[a-z]+|(?:l[ea]s? |l'|une? )(?!${PEOPLE}\\b)[\\w'-]+ [a-z]+-(?:t-)?(?:il|elle|ils|elles)\\b)`,
);
/** « Faut-il un visa pour aller au Japon ? », and not « can Marie come? ». */
const OF_A_PLACE = /(?<=[^\s.!?]\s)(?:in|au|aux|en|(?:fly|travel|move|go|aller|voyager) (?:to|à)) \p{Lu}\p{Ll}{2,}/u;
/** « Can Marie come too? » */
const OF_SOMEBODY = /^\W*(?:[Cc]an|[Cc]ould|[Mm]ay|[Dd]oes|[Dd]id|[Ww]ill|[Ii]s|[Hh]as|[Ss]hould|[Ee]st-ce qu(?:e |['’]))\s*\p{Lu}\p{Ll}/u;
/** « Which band plays first? »: one of those that are named there. */
const IN_LINE = /\b(?:first|second|third|next|last|premiere?|deuxieme|troisieme|prochaine?|derniere?)[\s?]*$/;

/** « Is there a dress code? », « who should I contact? » */
const OF_THE_DAY = /^(?:how many [a-z' -]+ are there|combien (?:de |d')[a-z' -]+ y a-t-il|il y a combien (?:de |d')[a-z' -]+)[\s?]*$|^c'est (?:combien|quand|ou|qui) (?:l[ea]s? |l')|^(?:and )?(?:what if|what happens if|et si|que se passe-t-il si) (?:i|we|it|je|j'|on|nous|il|the|my|our|l[ea]s? |l'|mon|ma)|^(?:(?:is|are|will) there (?:be )?(?:an?|any|some)|(?:y a(?:ura)?-t-il|est-ce qu'il y (?:a|aura)) (?:une?|des|du)) [\w'-]+(?: [\w'-]+)?[\s?]*$|^(?:who|whom|qui)\b.*(?:\b(?:i|we|nous)\b|-(?:je|on)\b)/;
const OF_OURS = /\b(?:the(?! (?:first|last|world|moon|sun|earth|sky|sea|ocean|human|alphabet|olympics|\w+est|most)\b)|our|my|your|we|you|i|notre|nos|mon|ma|mes|nous|(?<=-|qu'|quand |ou |que )on|je|tu|vous)\b/;
const FRENCH = /\b(?:le|y|aura|ont|la|les|des|du|est|sont|quand|quels?|quelles?|combien|qui|dans|elles?|je|vous|comment|pourquoi|lieu)\b/;
/** « À » and « il a » are no « a ». */
const isOfOne = (text: string): boolean => /\bune?\b/.test(text) || (/\ban?\b/.test(text) && !FRENCH.test(text));

/** « What's the problem? », « c'est quoi le problème? »: the one that is there. */
const THE_ONE = /^(?:c'est quoi|what(?:'s| is| are)) (?:the |le |la |les |l')[\w-]+[\s?]*$/;
const A_NAME = /(?<=[^\s.!?]\s)\p{Lu}[\p{Ll}'’-]{2,}/gu;

/** What a letter or a notice says of a thing: when the text is silent on it, nobody else knows. */
const OF_A_FACT = /\b(?:(?:the|our|my|le|la|les|notre|nos|mon|ma|mes) |l')(?:[\w'-]+ )?(?:deadlines?|dates?|days?|time|hours?|prices?|costs?|fees?|amounts?|totals?|sums?|budget|address|places?|locations?|rooms?|hall|meetings?|appointments?|names?|numbers?|phone|rent|deposit|payments?|invoices?|bills?|orders?|sender|recipient|subject|guests?|members?|people|echeance|delais?|jours?|heures?|prix|couts?|frais|montants?|sommes?|adresse|lieu|endroit|salles?|reunions?|rendez-vous|noms?|numeros?|telephone|loyer|depot|paiements?|factures?|commandes?|objet|invites?|membres|gens|signature)\b/;
const OF_THEIR_OWN = new RegExp(OF_A_FACT.source.replace("the|our|my|le|la|les|notre|nos|mon|ma|mes", "the|le|la|les"));
const ADVICE = /\b(?:que (?:faire|puis-je|dois-je|devrais-je|pourrais-je)|quoi faire|comment (?:faire|puis-je|dois-je|l[ea]s? |l')|what (?:should|can|could|do) i (?:do|say|try)|how (?:can|do|should|could) i|any (?:advice|ideas?|tips?)|(?:un|des|quelques) (?:conseils?|idees?|trucs?))\b/;

const THE_HOUR = /\bit(?:'s| is| was| gets?| will be)?(?= (?:[a-z]+ )?(?:noon|midnight|\d|morning|afternoon|evening|night|day(?:time|light)|dark|light out|cold|hot|warm|cool|rain\w*|snow\w*|sunny|windy|cloudy|spring|summer|fall|autumn|winter)\b)|\bil (?=(?:pleut|neige|fait|gele|vente)\b)/g;
/** « Is it safe or risky to reheat rice? »: « it » is what follows. « Is it ready to send? » is not. */
const IT_IS_TO = /\b(?:is|was|would) it(?= (?!(?:ready|clear|too|long|short|good|fit|done|time)\b)(?:be )?(?:[a-z]+ ){1,4}?(?:to|if|that) [a-z]+)/g;
/** « Is it affect or effect? », « is it fewer or less people? »: two words, and « it » is the right one. */
const IT_OR = /\bis it (?:an? |the )?([a-z'-]+) or (?:an? |the )?([a-z'-]+)\b/g;
const PAIRS = /^(?:fewer less|who whom|lay lie|i me|me i|good well|which that|much many|between among|like as|can may|bring take)$/;
const A_DATE = /(?:day|^january|^june|^july|^march|^may)$/;
const alike = (one: string, two: string): boolean =>
  PAIRS.test(`${one} ${two}`) || PAIRS.test(`${two} ${one}`) || (!A_DATE.test(one) && one.length > 2 && !one.endsWith(two) && !two.endsWith(one) && Math.abs(one.length - two.length) < 3 && one.at(-1) === two.at(-1) && [...one].filter((letter) => two.includes(letter)).length >= one.length - 1);
/** « Is it i before e or e before i? » */
const TURNED = /\bis it ([a-z' ]{3,40}?) or ([a-z' ]{3,40}?)(?=[?.,]|$)/g;
const inOrder = (text: string): string => text.trim().split(" ").sort().join(" ");
const A_THING = /\b(?:an?|some|my|our|une?|des|du|mon|ma|mes|notre|nos) [a-z][a-z'-]+/;
const SOMEBODY_THEIRS = /\b(?:my|our|mon|ma|mes|notre|nos) [a-z][a-z'-]+/;
/**
 * The request without the small words that point at something it says itself: « my cat sneezes, should I take it to the
 * vet? », « what time is it in Tokyo when it's noon in Montreal? », « ça sert à quoi, un bail? ».
 */
function withoutItsOwn(text: string, request: string): string {
  let left = text.replace(THE_HOUR, " ").replace(IT_IS_TO, " ").replace(IT_OR, (all, one: string, two: string) => (alike(one, two) ? " " : all)).replace(TURNED, (all, one: string, two: string) => (inOrder(one) === inOrder(two) ? " " : all)).replace(/\bhere(?= (?:in|at) [a-z])|\bici(?= (?:a|au|en) [a-z])/g, " ");
  const thing = A_THING.exec(left);
  if (thing || /(?<![\p{L}\d])\p{Lu}{2,6}(?![\p{L}\d])/u.test(request)) left = left.replace(/\bca(?= (?:veut dire|s'|se |sert|signifie|prend|coute|existe|dure|mange))/g, " ");
  if (!thing) return left;
  // « Is there a date on it? »: that « it » is the letter.
  const at = thing.index + thing[0].length;
  const after = left.slice(at).replace(/(?<!\b(?:in|on|about|of|from|with|inside|dans|sur) )\b(?:it|its|they|them|their|ca|cela)\b/g, " ");
  return left.slice(0, at) + (SOMEBODY_THEIRS.test(left.slice(0, at)) ? after.replace(/(?<!-)\b(?:he|she|him|his|her|hers|il|elle|ils|elles|lui|leurs?|son|sa|ses)\b/g, " ") : after);
}

const THINGS = "(?:ideas?|names?|titles?|slogans?|themes?|activit(?:y|ies)|games?|gifts?|presents?|ways?|tips?|tricks?|topics?|questions?|examples?|quotes?|recipes?|jokes?|riddles?|books?|movies?|songs?|idees?|noms?|titres?|activites?|jeux?|cadeaux?|facons?|manieres?|trucs?|conseils?|astuces?|sujets?|exemples?|citations?|recettes?|blagues?|devinettes?|livres?|films?|chansons?)";
/** « Un nom de chat? », « il me faut un titre pour mon bulletin »: a thing that is wanted, whatever was asked before. */
const A_THING_WANTED = new RegExp(`^(?:(?:and|also|now|et|aussi|sinon|maintenant)[, ]+)?(?:(?:i|we)(?:'d like| need| want)|il (?:me |nous )?(?:faut|faudrait)|(?:j'ai|on a) besoin d'?e?|je (?:cherche|veux|voudrais)|looking for|any)? ?(?:an?|some|une?|des|\\d+|two|three|deux|trois|quelques)? ?(?:[\\w'-]+ ){0,2}?${THINGS} (?:for|of|to|about|de|d'|pour|sur) ?[\\w'-]+`);
/** « Ca se mange cru, le navet? »: « ca » is the turnip. */
const ITS_OWN_THAT = /^(?:et )?(?:ca|c'est) [^,?]+, (?:l[ea]s? |l'|une? |des |du )[\w'-]+/;
export function asksItsOwn(request: string): boolean {
  const text = bareOf(request);
  return ITS_OWN_THAT.test(text) || (A_THING_WANTED.test(text) && !POINTS.test(text.replace(/\b(?:mon|ma|mes|my|our|notre|nos)\b|\bil (?=(?:(?:me|nous) )?fau)|\b(?:me|nous|we) (?=fau|need|want)/g, " ")));
}

/** What anybody could ask, of nothing in particular: « three ideas for a team lunch », « how does cc differ from bcc ». */
const OF_ANYTHING = new RegExp(
  `^(?:${[
    `(?:give(?: me| us)?|suggest|find(?: me| us)?|propose|share|i need|do you have|got|name|list|donne[rz]?|trouve[rz]?|propose[rz]?|suggere[rz]?|cherche[rz]?|nomme[rz]?|as-tu|avez-vous)(?:[- ](?:moi|nous))? (?:an?|some|any|a few|\\d+|two|three|four|five|six|ten|une?|des|quelques|deux|trois|quatre|cinq|six|dix) (?:[\\w'-]+ ){0,2}?${THINGS}\\b`,
    "how (?:long )?(?:do|does|did|can|could|should|to)\\b",
    "what (?:does|do|causes?)\\b",
    "what(?:'s| is| are) (?:an? |[a-z]+(?: and [a-z]+)?\\??$)",
    "why (?:do|does|is|are|did)\\b",
    "is an? ", "are (?!(?:guests|members|people|children|kids)\\b)[a-z]+s ",
    "(?:can|may|should|must) (?:i|you|one|people) ",
    "(?:tell me|explain|parle[rz]?-moi|(?:m')?explique[rz]?(?:-moi)?) ",
    "comment\\b", "pourquoi\\b", "c'est quoi (?:une?|des|du|de la|la difference)\\b", "qu'est-ce qu'une? ", "(?:peut|doit)-on ", "est-ce qu'(?:on (?:peut|doit)|une? )",
  ].join("|")})`,
);

const IN_IT = /\b(?:in|from|dans|de) (?:the|this|that|my|our|le|la|les|ce|cet|cette|mon|ma|notre)\b/;
const NAME = /\b(?:names?|noms?|prenoms?)\b/;

/** A question on the words of a language. What a word means may be said by the text that holds it. */
export function isOfWords(request: string, holds: (words: string) => boolean): boolean {
  const text = bareOf(request).replace(/^(?:is there|are there|y a-t-il|est-ce qu'il y a|il y a|does it have|ca prend) /, "");
  // « What does ASAP stand for? »: capitals say as much as marks.
  const quoted = [...request.matchAll(ANY_QUOTE), ...request.matchAll(/(?<![\p{L}\d])\p{Lu}{2,6}(?![\p{L}\d])/gu)].map(([one]) => one).join(" ");
  const rest = text.replace(/«x»/g, " ").replace(/^what(?:'s| is) the /, "").replace(/^qu'est-ce que ca /, "");
  if (OF_MEANING.test(text)) return quoted !== "" && !holds(quoted) && !POINTS.test(rest);
  if (!OF_WORDS.test(text)) return false;
  // « How is the plumber's name spelled? » is asked of the text; « a synonym of « busy » » is not, wherever « busy » stands.
  return quoted ? !IN_IT.test(rest) : !POINTS.test(rest) && !NAME.test(rest) && !holds(request);
}

/** « A good opening for a speech »: a line for another text than this one. */
const FOR_ANOTHER = /^(?:what(?:'s| is| would be)|give(?: me| us)?|suggest|find(?: me)?|i need|quel(?:le)? (?:est|serait)|c'est quoi|donne[rz]?|propose[rz]?|suggere[rz]?|trouve[rz]?|il me faut)(?:[- ](?:moi|nous))? (?:an?|some|une?|\d+|two|three|deux|trois|quelques) (?:[\w'-]+ ){1,4}?(?:for|to (?:start|open|end|close)|pour(?: (?:commencer|ouvrir|finir|terminer))?|d')(?: |(?<='))(?:an?|une?) (?!(?:letter|notice|e-?mail|note|text|lettre|avis|courriel|texte)\b)[\w'-]+/;

/** Of nothing that is there: neither the open draft, nor anybody, nor a text at all. Only beside a draft: a file may well say how. */
export function isOfAnything(request: string, holds: (words: string) => boolean): boolean {
  const text = bareOf(request).replace(/\bce (?=qu)/g, "").replace(/^(?:tell me|(?:donne|trouve|propose|suggere|parle|explique)[rz]?[- ](?:moi|nous))/, (lead) => lead.replace(/moi|nous/, "x"));
  if (FOR_ANOTHER.test(bareOf(request)) && !POINTS.test(text) && !holds(request)) return true;
  // Never before the draft was read: it may say it in other words, « dogs are welcome » for « can I bring my pet? ».
  if (answersYesOrNo(bareOf(request)) || (ARRANGED.test(text) && !isOfOne(text))) return false;
  return OF_ANYTHING.test(bareOf(request)) && !POINTS.test(text) && !OF_A_TEXT.test(text) && !holds(request);
}

const GOES_ON = /^(?:and|et|or|ou|also|aussi|what about|how about|another|more|some more|encore|d'autres|une? autre)\b/;
/** « And for a birthday? »: whatever it goes on with, it is not the open text. */
export function goesOnBeside(request: string, holds: (words: string) => boolean): boolean {
  const text = fold(request).trim();
  return GOES_ON.test(text) && !answersYesOrNo(text.replace(/^(?:or|ou|also|aussi) /, "")) && !POINTS.test(text) && !OF_A_TEXT.test(text) && !holds(request);
}

const SMALL = /^(?:what|which|when|where|how|many|much|long|time|year|do|does|did|is|are|was|were|will|have|has|go|in|on|at|of|to|for|de|du|des|les?|la|en|dans|sur|a|quels?|quelles?|quand|ou|combien|est|sont|ont|y|il|elle|ils|elles|t)$/;
/** « How many? », « which is it? » hold nothing of their own. */
const rootsOfAll = (text: string): number => (text.match(/[a-z]+/g) ?? []).filter((word) => word.length > 1 && !SMALL.test(word)).length;

/**
 * The open text says nothing of it, and it may be asked of nobody in particular: « How many ounces are in a pound? » is then
 * answered as it is without a text. A question on the text itself is not: the model could only make an answer up.
 * `isFile`: a file that somebody wrote, or a table, is held to more: « the documents do not say » is an answer.
 */
export function mayBeOfElsewhere(request: string, isFile: boolean, held: (words: string) => number): boolean {
  const whole = bareOf(request);
  const text = withoutItsOwn(whole, request).replace(OF_ONESELF, "");
  const names = request.match(A_NAME) ?? [];
  // « Could Mr. Roy take offence? », « when do classes start again? »: of somebody, or of the very things, that are there.
  if (names.some((name) => held(name) > 0) || held(request) >= 0.5) return false;
  const yearly = EVERY_YEAR.test(text);
  if (REFERS.test(text) || isOnTheText(text) || (!yearly && (ADVICE.test(whole) ? OF_THEIR_OWN : OF_A_FACT).test(text))) return false;
  if (THE_ONE.test(text) || (!yearly && OF_THE_DAY.test(text)) || IN_LINE.test(text)) return false;
  const yesOrNo = answersYesOrNo(text, whole);
  // The hour and « is it rude to… » are taken out of `text`: what is left of them points at nothing.
  if (yesOrNo && !OF_A_PLACE.test(request) && (OF_SOMEBODY.test(request) || !OF_THE_WORLD.test(text))) return false;
  const ofOne = isOfOne(text);
  if (!yearly && (yesOrNo || !ofOne) && ARRANGED.test(text)) return false;
  // « Who pays? » is asked of the text; « which countries speak Portuguese? » is asked of nobody.
  const general = OF_ANY.test(text) || ofOne || yearly || names.length > 0 || (!OF_OURS.test(text) && !/^(?:who|whom|whose|by whom|par qui|a qui|qui)\b/.test(text) && rootsOfAll(text) > 1);
  if (OF_AN_EVENT.test(text) && (isFile ? !(OF_ANY.test(text) || OF_ANY_ONE.test(text) || yearly || names.length > 0) : !general)) return false;
  return !isFile || (held(request) === 0 && !/\b(?:the|le|la|les|my|our|mon|ma|mes|notre|nos)\b|\bl'/.test(text));
}
const KIND_OF_THING = "(?:an?|une?) [^?.!]{2,60}";
const KEEPS = "(?:keep|last|dry|boil|cook|bake|steep|simmer|roast|freeze|thaw|defrost|rise|hatch|live|good for|stay (?:fresh|good)|ripen|ferment|marinate|soak|chill)";
const SE_GARDE = "(?:se (?:garde|conserve|cuit|cuisent)\\w*|gard(?:er|ent|e-t-\\w+)|conserver|sech\\w+|bouillir|cuire|cui(?:t|sent)|infuse\\w*|vi(?:t|vent|vre)|lever|(?:de)?congel\\w+|marin\\w+|tremp\\w+|muri\\w*)";
/** « Explain in simple words what a mortgage is ». */
const EXPLAINS = `(?:explain|tell me|(?:m'|nous )?expliquer|(?:me|nous) dire|explique[rz]?(?:[- ]moi)?|dis[- ]moi|dites[- ]moi)(?: (?:to me|me))?(?:,? (?:in|en) (?:[a-z]+ )?(?:words|terms|mots|termes)(?: simples)?,?| simply| simplement)? (?:what|ce qu'est|ce que sont) ${KIND_OF_THING}`;
/** What a thing is, what a word means, a name for one's fish, how long milk keeps, the capital of a country: the same answer whatever is open. */
const KNOWN_ANYWHERE = new RegExp(`^(?:${[
  EXPLAINS,
  "qu'est-ce que (?:l'|la |le )[\\w-]+[\\s?]*$",
  "(?:comment s'appelle|what do (?:you|we) call) (?:l[ea]s? |un |une |an? )",
  "(?:ca|cela) (?:veut dire|signifie) quoi\\b", "[^?]{2,40}, (?:ca|cela) (?:veut dire|signifie) quoi", "[^?]{2,40}, what does (?:that|it) mean", "what does it mean (?:when|if|to)\\b", "c'est quoi (?:le sens|la signification) d[eu']",
  `(?:(?:i|we) need|(?:i'm|i am|we're) looking for|il (?:me |nous )?(?:faut|faudrait)|j'ai besoin d'?e?|je cherche|j'aimerais|i(?:'d| would) like) ?(?:an?|une?|some|des|\\d+|two|three|deux|trois) (?:[\\w'-]+ ){0,2}?${THINGS} (?:for|pour) `,
  `how long (?:do|does|can|should|will|would|to|is|are)\\b[^?]*\\b${KEEPS}\\b`,
  `(?:(?:pendant )?combien de temps|en combien de temps)\\b[^?]*\\b${SE_GARDE}(?![a-z])`, `[^?]*\\b${SE_GARDE} (?:pendant )?combien de temps`,
  "(?:what(?:'s| is) |c'est quoi |quelle est )?(?:the |la )?capitale? (?:of|du|de|des|d')",
  "(?:which|what|quel(?:le)?s?) (?:country|countries|planet|continent|ocean|river|mountain|language|currency|pays|planete|fleuve|montagne|langue|monnaie)\\b",
].join("|")})`);
/** « The fridge », « the sun »: the same for all. « The machine » is the one of the file, and « my goldfish » is in no file. */
const THE_OWN = /\b(?:this|that(?! mean)|these|those|our|your|his|her|their|the (?!(?:fridge|freezer|oven|sun|moon|sea|dark|capital|most|\w+est)\b)|ce(?! qu)|cet|cette|ces|notre|nos|votre|vos|son|sa|ses|leurs?)\b/;
const PAPERS_KEPT = /\b(?:receipts?|records?|documents?|papers?|copies|recus?|papiers?|dossiers?|factures?|preuves?|archives?)\b/;
/**
 * Beside a file: it is read first all the same, and asked again without it when it says nothing. Only for what nobody would
 * look for in it: not one word of the question stands there.
 */
export function isKnownAnywhere(request: string, held: (words: string) => number): boolean {
  const text = bareOf(request);
  return KNOWN_ANYWHERE.test(text) && held(request) === 0 && !THE_OWN.test(text) && !PAPERS_KEPT.test(text) && !OF_A_TEXT.test(text.replace(/\b(?:words|mots)\b/g, " ")) && !OF_A_FACT.test(text.replace(/\b(?:the|la) capitale?\b/, " ")) && !ARRANGED.test(text.replace(/\blive\b/, " "));
}

/** « … what a mortgage is », « … ce qu'est une hypothèque », and nothing after it: « what a late payment leads to » is for the file. */
const WHAT_IT_IS = /\bwhat an? (?:[\w'-]+ ){1,4}(?:is|means)[\s.?!]*$|\bce qu'est une? [\w'-]+(?: (?:de |d'|a |en )?[\w'-]+){0,2}[\s.?!]*$/;
/** « … ce qu'est une pénalité ici », « … dans ce règlement »: the one of the file. */
const IN_THIS_ONE = /\b(?:ici|la|here|there|dedans|dessus)[\s.?!]*$|\b(?:dans|selon|d'apres|in|under) /;
/** « Explain what a mortgage is » is no question for the harness: it would explain the file. Nothing of it stands there, so the file is not read. */
export function explainsAThing(request: string, held: (words: string) => number): boolean {
  const text = bareOf(request);
  return new RegExp(`^${EXPLAINS}`).test(text) && WHAT_IT_IS.test(text) && !IN_THIS_ONE.test(text) && isKnownAnywhere(request, held);
}

/** « Any typos? », « who signed? »: of what is written there. */
export function isOnTheText(request: string): boolean {
  const text = bareOf(request).replace(/^(?:tell me|explain(?: to me)?|dis[- ]moi|dites[- ]moi|explique[rz]?(?:[- ]moi)?)\b/, "");
  return OF_A_TEXT.test(text) || OF_WRITING.test(text);
}

const PAPERS = "(?:passages?|documents?|sources?|texts?|textes?|files?|fichiers?|letters?|lettres?|notes?|emails?|courriels?)";
const SILENT = new RegExp(
  `\\b${PAPERS}\\b[^.!?]{0,60}?(?:\\b(?:do|does|did) not\\b|\\b(?:don't|doesn't|didn't|only)\\b|\\bn'|\\b(?:ne|seulement)\\b)` +
    `|\\b(?:not|cannot|can't|pas|aucune?)\\b[^.!?]{0,60}?\\b(?:in|by|from|dans|par|partir de|a partir des) ?(?:(?:the|les?|la|ces) )?(?:(?:provided|given) )?${PAPERS}\\b` +
    "|\\b(?:is|are|was|were) not (?:\\w+ )?(?:stated|mentioned|given|specified|provided|indicated|named|listed|answered|defined)\\b" +
    "|\\bn'(?:est|sont|etait|etaient) pas (?:\\w+ )?(?:indique|mentionne|precise|donne|nomme|defini|fourni|repondu)",
);
/**
 * « The passages do not answer the question. The closest thing they say is… »: an answer that begins so found nothing.
 * So did one that says it anywhere, when nothing else in it comes from a passage: « No. The passages do not mention… ».
 */
export function foundNothing(answer: string): boolean {
  const all = fold(answer).split(/(?<=[.!?])\s+(?!\[\d)/).filter((one) => /[a-z]{2}/.test(one.replace(/^(?:no|non|yes|oui)\b[\W\d]*$/, "")) && !/\?\s*$/.test(one));
  const silent = all.map((one) => SILENT.test(one.replace(/ ?\[\d+\]/g, "")));
  return silent.includes(true) && (silent[0]! || !all.some((one, i) => !silent[i] && /\[\d+\]/.test(one)));
}

const A_SENTENCE = /[«“"]([^«»“”"\n]+)[»”"]/g;
/** « Add « … » at the end », « replace the title by « … » », « tell her « … » »: the words are for the open text. */
const PLACES = /\b(?:add|insert|put|include|mention|replace|swap|use|end|start|begin|finish|close|sign|title|subject|call|name|repl(?:y|ies)|answer|respond|tell|say|quote|cite|remove|delete|keep|ajout\w*|inser\w*|met[st]?|mettez|mettre|inclu\w*|mentionn\w*|remplac\w*|utilis\w*|termin\w*|commenc\w*|sign\w*|titre|objet|repon\w*|dis|dites|dire|cit\w*|enlev\w*|retir\w*|supprim\w*|gard\w*)\b/;
/** « Put « … » in the active voice », « mets « … » au passé »: a way to say it, and no place. */
const A_WAY = /\b(?:in|into|a|au|en|dans)(?: (?:the|la|le|un|une|a))? (?:active|passive|past|present|future|plural|singular|first person|third person|other words|simpler|plainer?|formal|informal|[a-z]+ (?:words|terms|tense|voice)|voix|passe|futur|pluriel|singulier|d'autres (?:mots|termes)|(?:mots|termes)|premiere personne|french|english|spanish|francais|anglais|espagnol)\b/;
const THE_OPEN = /\b(?:(?:the|my|our|this|in|of) (?:letter|notice|e-?mail|text|document|report|draft|note|paragraph)|(?:la|le|ma|mon|cette|ce|du|de la|dans la|dans le) (?:lettre|avis|texte|courriel|document|rapport|brouillon|note|paragraphe)|l'avis)\b/;
/**
 * « Make this shorter: « … » », « is « … » correct? »: the text to work on comes with the request, and is not in what is
 * open. The verbs that can be asked of it have no end; those that put words in a letter do.
 */
export function bringsItsText(request: string, holds: (words: string) => number): boolean {
  const own = marked(request, true)?.text;
  if (own) return holds(own) < 0.5;
  const quoted = [...request.matchAll(A_SENTENCE)].map(([, words]) => words!);
  const order = fold(request.replace(A_SENTENCE, " "));
  // « Change the last line to « See you all on Monday » ».
  if (/\b(?:to|by|for|with|as|pour|par|avec|comme|en)\s+$/.test(fold(request.slice(0, request.search(/[«“"]/))))) return false;
  return quoted.length === 1 && quoted[0]!.trim().split(/\s+/).length > 3 && (!PLACES.test(order) || A_WAY.test(order)) && !THE_OPEN.test(order) && holds(quoted[0]!) < 0.5;
}

const MAKES = "(?:(?:please|now|then|and|also|ok|okay|maintenant|et|puis|alors|svp|(?:can|could|would) you(?: please)?|(?:peux|pourrais)-tu|(?:pouvez|pourriez)-vous)[, ]+)*(?:write|draft|compose|create|make|prepare|do(?= (?:me )?(?:an?|some) )|jot down|ecris|ecrivez|ecrire|redige[rz]?|compose[rz]?|cree[rz]?|fais|faites|prepare[rz]?)(?:[- ](?:me|us|moi|nous))?";
const SOME = "(?:an?|some|\\d+|one|two|three|four|une?|des|deux|trois|quatre|quelques|a few)";
/** What stands inside a text, or is made of it. */
const A_PART = /(?<![-\w])(?:something|quelque chose|changes?|corrections?|edits?|improvements?|adjustments?|changements?|modifications?|ameliorations?|titles?|headings?|headlines?|subject|paragraphs?|sentences?|lines?|sections?|points?|conclusions?|intro\w*|openings?|endings?|closings?|signatures?|beginnings?|ps|postscript|summar(?:y|ies)|versions?|translations?|repl(?:y|ies)|answers?|responses?|cop(?:y|ies)|follow-?up|tables?|spreadsheet|slides?|titres?|objets?|en-tetes?|accroches?|paragraphes?|phrases?|lignes?|debut|fin|formule de politesse|salutations?|resumes?|traductions?|reponses?|copies?|suites?|tableaux?|diapos?\w*|formules?|post-scriptum)$/;
/** « A line to welcome new members », « une phrase pour féliciter une collègue »: said to somebody, and not added to a letter. */
const LINES_TO_SAY = new RegExp(`^${MAKES} ${SOME} (?:[\\w'-]+ )?(?:lines?|sentences?|words|lignes?|phrases?|mots) (?:to|pour) (?!the (?:end|top)\\b)[a-z]{3,} `);
/** « Write a line for a birthday card », « une phrase sur une carte »: a line for another thing than this text. */
const LINE_FOR = new RegExp(`^${MAKES} ${SOME} (?:[\\w'-]+ ){0,2}(?:lines?|sentences?|words|lignes?|phrases?|mots) (?:for|on|to (?:put|go|write) (?:in|on)|pour|sur|dans|a mettre (?:sur|dans)) (?:an?|my|our|une?|mon|ma|notre) (?:[\\w'-]+ ){0,3}?(?:cards?|cakes?|gifts?|banners?|plaques?|t-?shirts?|mugs?|balloons?|tags?|toasts?|posts?|wreaths?|cartes?|gateaux?|cadeaux?|bannieres?|affiches?|ballons?|etiquettes?|couronnes?|publications?)\\b`);
const A_TEXT = new RegExp(`^${MAKES} (?:${SOME} )?(?!(?:the|my|our|your|le|la|les|mon|ma|mes|notre|nos)\\b)((?:[\\w'-]+ ){0,3}?[\\w'-]+)(?= (?:to|for|about|on|of|that|saying|which|from|with|because|at|in|a|au|aux|pour|sur|de|du|d'|des|qui|que|disant|au sujet|asking|telling|thanking|explaining|inviting|warning|reminding|announcing)\\b|d'| ?:|[.!?]?$)`);
/** Of somebody or something that was named before, or one more of what stands there: other rules know what to do with those. */
export const OF_BEFORE = /\b(?:only|seulement|uniquement|instead|rather|plutot|a la place|au lieu|this|these|those|it|here|there|him|her|them|too|also|as well|more|same|separate\w*|second|another|along with|to go with|lui|leur|ca|cela|ceci|ici|aussi|de plus|egalement|memes?|separee?s?|deuxieme|autre|accompagn\w+|celu\w+|celle\w*|ceux\w*|ce (?:texte|courriel|document)|cette (?:lettre|page|note)|(?:pour|de|a) (?:l[ea]s? \w{3,}(?:er|ir)|l'\w{3,}er)|(?:(?:the|my|our|le|la|mon|ma|notre) |l')(?:letter|notice|e-?mail|text|document|report|draft|lettre|avis|texte|courriel|rapport|brouillon))\b/;

/** « J'ai aussi besoin d'un rappel pour les bénévoles »: one more text, beside the open one. */
const NEEDS_ONE = /^(?:(?:and|now|et|maintenant),? )?(?:(?:i|we)(?:'d| would)?(?: also| still)? (?:need|like|want)|(?:j'(?:ai|aurais)|on a(?:urait)?|nous avons)(?: aussi| encore)? besoin|il (?:(?:me|nous) )?(?:faut|faudrait)(?: aussi| encore)?|(?:je voudrais|j'aimerais|on voudrait|on aimerait)(?: aussi)?) (?:an?|some|une?|d'une?|des?) (?:[a-z-]+ ){0,2}?(?:reminder|rappel|note|message|mot|card|carte|invitation|sign|poster|affiche|announcement|annonce|text|texte|petit mot)s? (?=(?:for|to|about|that|saying|pour|sur|de|d'|a|aux?|qui|disant)\b|d')/;

const HOW_IT_READS = /\b(?:tone|wording|spelling|grammar|style|structure|layout|capitals?|bold|italics?|underlined?|ton|formulation|orthographe|grammaire|mise en page|majuscules?|gras|italique|souligne\w*)\b/;

/** « Write a haiku about snow », beside a letter on the heating: a text of its own, of which the letter says nothing. */
export function isTextOfItsOwn(request: string, speaksOf: (text: string) => ReadonlySet<string>, held: (words: string) => number): boolean {
  const text = fold(request).trim();
  const need = NEEDS_ONE.exec(text);
  if (need && !OF_BEFORE.test(text.replace(/\b(?:also|aussi|encore|still)\b/, "")) && !HOW_IT_READS.test(text) && held(text.slice(need[0].length)) === 0) return true;
  const asked = request.replace(new RegExp(MAKES, "i"), " ");
  if (OF_BEFORE.test(text) || HOW_IT_READS.test(text) || held(asked) > 0) return false;
  if (LINES_TO_SAY.test(text) || LINE_FOR.test(text)) return true;
  const thing = A_TEXT.exec(text)?.[1];
  // « Write a conclusion », « write a warm greeting »: nothing says of what, so it is of the open text.
  return thing !== undefined && !A_PART.test(thing.replace(/^.* /, "")) && [...speaksOf(asked)].some((one) => !speaksOf(thing).has(one));
}
