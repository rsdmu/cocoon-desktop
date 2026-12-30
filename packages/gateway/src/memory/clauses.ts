import { createEvidence } from "@cocoon/harness";
import { fold } from "../engine/language.js";
import { asksIn, capital } from "./apart.js";
import { lastingIn } from "./asked.js";
import { isNobodys } from "./unasked.js";
import { serves } from "./life.js";
import { isOnWriting } from "./ways.js";

/**
 * What the daily review may read of a message, sentence by sentence. What is not shown to the model cannot be kept:
 * a request, a question, a quotation, a story, a secret, what is private, and what holds only now or only if.
 */
export interface Clause {
  /** The person's own words; no other word is added, and none moves. */
  text: string;
  /** Where they stand in the message. */
  at: number;
  /** « Choir is not on Wednesdays any more »: it can end a line, never be one. */
  ends: boolean;
}

const LONGEST_MESSAGE = 1500;
const MOST_LINES = 6;
const MOST_WORDS = 18;

/** What is made up, given to be worked on, or said for somebody else: then nothing of the message is read. */
const NOT_THEIRS =
  /\b(?:story|stories|poem|novel|characters?|role-?play|pretend|imagine|suppose|dialogue|fiction\w*|fake|made-up|invent\w*|imaginary|jokes?|songs?|lyrics|scene|examples?|for instance|such as|something like|like this|e\.g\.?|(?:that|which|to) says?|saying|par exemple|du genre|comme (?:ceci|cela|ca)|quelque chose comme|qui dit|disant|exercise|homework|on behalf of|as if|act as|let's say|you are (?:an?|the|my)|you're (?:an?|the|my)|translat(?!es? for\b|ors?\b)\w+|proofread\w*|correct(?:ed|ion|ions)?|rewrit\w+|rewrite|rephras\w+|reword\w*|paraphras\w+|grammar|how (?:do|would) (?:you|i|we) say|tense|conjugat\w+|histoires?|poemes?|romans?|personnages?|fais semblant|fai(?:s|tes) comme|jeu de role|imagine[rz]?|imaginaires?|fictif|fictive|faux|suppose(?:r|z|ns)|supposons|disons que|mettons que|admettons|blagues?|chansons?|scenes?|exemples?|exercices?|devoirs|au nom de|de la part de|comme si|tu es (?:une?|le|la|mon|ma)|vous etes (?:une?|le|la|mon|ma)|agi(?:s|ssez) comme|tradui(?!(?:s|t|sons|sent) pour\b)\w+|traduction|corrig\w+|correction|reformul\w+|reecri\w+|grammaire|comment (?:dit-on|on dit|dire|dis-tu)|a l'imparfait|au passe|au futur|conjug\w+)\b/;
/** « Play the part of a customer », « mets-toi à la place d'un proprio »: from there to the end of the conversation, somebody made up may be speaking. */
const PLAYS = new RegExp(
  String.raw`\b(?:role-?play\w*|pretend\w*|(?:play|take|act)(?:s|ing)? (?:out )?(?:the|an?|my|this) (?:part|role)s? of|(?:you|you'll|you will|you can) (?:play|be|act) (?:an?|the|my|as|like) (?!bit\\b|little\\b)|act(?:ing)? (?:as|like) (?:an?|the|my|if|you)|in character|put yourself in(?:to)?|in(?:to)? the shoes of|mock (?:\w+ )?(?:interview|trial|exam|call|meeting|debate|negotiation)s?|simulat\w+|simulons|simule[rz]?` +
    String.raw`|jeux? de roles?|jou(?:e|es|ez|er|ons) (?:(?:le|un|ton|votre) )?(?:roles?|personnages?)|tu (?:joues|seras|fais) (?:une?|le|la|mon|ma)|vous (?:jouez|serez|faites) (?:une?|le|la|mon|ma)|fai(?:s|tes|sons) (?:comme si|semblant)|(?:mets-toi|mettez-vous) (?:a la place|dans)|dans la peau d|incarne[rz]?|agi(?:s|ssez) comme)\b` +
    String.raw`|(?:^|[.!?]\s+)(?:(?:ok|okay|now|please|then|alors|maintenant|svp)[\s,]+)*(?:(?:play|be) (?:an?|the|my)|(?:joue|jouez|sois|soyez) (?:une?|le|la|mon|ma))\b`,
);
export const playsIn = (message: string): boolean => PLAYS.test(fold(message));
/** The same, when it is in what is asked: « make it shorter », « a letter for my sister ». */
const WORK_ON =
  /\b(?:shorter|longer|simpler|clearer|(?:more|less) \w+|summar\w+|polish|improve|fix|edit|plus (?:court|long|simple|clair|formel|poli|chaleureu)\w*|moins \w+|resum\w+|amelior\w+|(?:for|as|pour|comme) (?:my|our|an?|mon|ma|mes|notre|une?) (?:friends?|sisters?|brothers?|mother|mom|father|dad|sons?|daughters?|cousins?|aunts?|uncles?|neighbou?rs?|grand\w+|wife|husband|boss|colleagues?|clients?|students?|niece|nephew|partner|amie?s?|soeurs?|freres?|mere|pere|fils|filles?|cousine?s?|tantes?|oncles?|voisine?s?|femme|mari|patronn?e?|collegues?|cliente?s?|eleves?|niece|neveu|conjointe?))\b/;
/** « Write a note to the parents. My class starts at 8. »: what stands after may be the words of the note, true or not. */
const A_TEXT = /\b(?:writ(?:e|ing)|draft|compose|prepare|make|create|do me|help me with|ecri\w*|redig\w*|compose\w*|prepar\w*|fai(?:s|tes)|cree\w*)\b/;
/** What is asked is for one day: the hours beside it are of that day. */
const ONE_DAY = /\b(?:today|tonight|tomorrow|this (?:week|weekend|month|morning|afternoon|evening|year|summer|winter|mon|tues|wednes|thurs|fri|satur|sun)\w*|next (?:week|month|mon|tues|wednes|thurs|fri|satur|sun)\w*|storm|party|event|sale|strike|aujourd'hui|ce soir|demain|cette (?:semaine|annee|fois)|ce (?:week-end|mois|matin|midi|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)|(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|semaine|mois) prochaine?|tempete|fete|evenement|vente|greve)\b/;
/** « The plant sale is the first weekend of June »: it comes back each year. */
const COMES_BACK = /\b(?:every|each|chaque|tou(?:s|tes) les|(?:first|second|third|fourth) \w+ (?:of|in) (?:the month|each|every|january|february|march|april|may|mai|june|july|august|september|october|november|december)|(?:premiere?|deuxieme|troisieme) \w+ (?:du mois|de (?:chaque|janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)|d'(?:avril|aout|octobre)))\b/;
const HOURS = /\d|\b(?:opens?|closes?|closed|starts?|begins?|ends?|noon|midnight|ouvr\w+|ferm\w+|commence\w*|debute\w*|finit|midi|minuit|(?:mon|tues|wednes|thurs|fri|satur|sun)days?|lundis?|mardis?|mercredis?|jeudis?|vendredis?|samedis?|dimanches?)\b/;
/** Not now, not sure, not for good: a part of the truth is no fact. */
const HALF =
  /\b(?:if|unless|maybe|perhaps|probably|might|may|would|could|should|hope|think|guess|wish|believe|wonder|will|was|were|had|did|been|this|that|next|last|today|tonight|tomorrow|yesterday|currently|temporar\w+|for now|right now|at the moment|these days|lately|used to|former\w*|previously|once|while|during|exceptionally|apparently|supposedly|seems?|looks? like|i heard|they say|rumou?r|i'd like|i want|let us|let's|except|but|until (?!\d|noon|midnight)|si|sauf|peut-etre|probablement|serai(?:t|s|ent)|pourrai\w+|devrai\w+|voudrai\w+|aimerai\w+|etai(?:t|s|ent)|avai(?:t|s|ent)|ete|sera|fera|aura|ce|cet|cette|ces|prochaine?|derniere?|aujourd'hui|demain|hier|actuellement|temporaire\w*|provisoire\w*|en ce moment|pour (?:l'instant|le moment)|ces temps-ci|ancien\w*|autrefois|avant|pendant|exceptionnel\w*|apparemment|parait|semble\w*|on dirait|soi-disant|il parait|selon|je (?:pense|crois|veux)|mais)\b|\bqu'|\bjusqu'(?:a|au|en) (?!\d|midi|minuit)/;
const DENIES = /\b(?:not|no longer|any ?more|never|no|pas|plus|jamais|aucune?)\b|n't\b/;
/** « The board stopped meeting on Thursdays », « le club est dissous »: the end of a thing is no fact either. « The class ends at 5 » is one. */
const IS_OVER = /\b(?:stopped|ceased|quit|gave up|given up|disbanded|dissolved|discontinued|(?:is|are|'s|got) (?:over|cancell?ed|finished|gone|done)|(?:has|have) (?:ended|finished|closed|shut|folded|left|moved)|(?:a|ai|ont|avons) (?:arrete|cesse|fini|ferme|quitte|abandonne|lache|demenage)|(?:est|sont) (?:finie?s?|terminee?s?|annulee?s?|abolie?s?|dissou\w+)|n'existe\w*)\b/;
/** « There is no parking », « il n'y a pas d'ascenseur »: it denies nothing that was said. */
const THERE_IS = /^(?:there (?:is|are|isn't|aren't)|il (?:y|n'y) a|on a|we have|nous avons)\b/;
/** « He lives upstairs »: read alone, nobody knows who. */
const OF_WHOM = /^(?:he|she|it|they|this|that|these|those|there|here|his|her|their|its|il|elle|ils|elles|ca|cela|c'est|ce|cet|cette|ces|son|sa|ses|leurs?|y)\b(?!.* qui )/;
const LEADS = /^(?:(?:by the way|btw|fyi|for your information|for info|just so you know|so you know|(?:please )?note that|also|au fait|en passant|d'ailleurs|pour info(?:rmation)?|a noter|notez que|sache que|sachez que|aussi)[\s,:]+)+/;
/** « My landlord is Paul and he is kind »: two things are said. « Paul and Ana are … » is one. */
const AND = /,? (?:and|et) (?=(?:i|we|he|she|they|it|you|je|j'|nous|il|elle|ils|elles|vous|tu)\b)/;
/** « Always write “client” »: a word or two between quotation marks are the wish itself. */
const A_WORD = /[«“"]\s?[^«»“”".!?\n]{1,30}\s?[»”"]/g;
const FROM_NOW_ON = /^(?:from now on|always|never|in future|henceforth|a partir de maintenant|dorenavant|desormais|a l'avenir|toujours|jamais)\b/;
/** « I like short letters », « signe Ana, toujours »: how all the texts are wanted, and not this one. */
const LASTS = /\b(?:always|never|usually|every|all|like|love|prefer|hate|dislike|toujours|jamais|chaque|tous|toutes|aime|prefere|deteste|d'habitude)\b/;

const evidence = createEvidence();

/** Without what introduces it, its capital put, its last point taken off. */
export function lineOf(said: string): string {
  const text = said.normalize("NFC").replace(/\s+/g, " ").trim();
  const folded = fold(text);
  return capital(text.slice(folded.length === text.length ? (LEADS.exec(folded)?.[0].length ?? 0) : 0).replace(/(?<!\b[ap]\.m)[.!\s]+$/i, ""));
}

/** A standing wish on how to write reads like an order: it is none for the text at hand. */
const isStanding = (said: string): boolean => isOnWriting(said) && (lastingIn(said) !== null || (LASTS.test(fold(said)) && !/\b(?:this|cette?|ce)\b/.test(fold(said))));
/** « In May », « May 3 »: the month, and not « may ». */
const withMonth = (said: string): string => said.replace(/(?<=\S )May\b|\bMay(?= \d)/g, "Mai");
/** « Was founded in 1987 », « a été fondé en 1987 »: true for good, though it is said of the past. */
const sinceThen = (folded: string): string => folded.replace(/\b(?:was|were) (?=(?:founded|established|created|started|opened|built) in (?:19|20)\d\d\b)/, "is ").replace(/\b(?:a|ont) ete (?=(?:fonde|cree|etabli|construit|ouvert)e?s? en (?:19|20)\d\d\b)/, "est ");
const shouts = (said: string): boolean => /\p{Lu}{3,}\P{L}+\p{Lu}{2,}/u.test(said) && !/\p{Ll}{2}/u.test(said);

function mayBeRead(said: string): boolean {
  const folded = sinceThen(fold(withMonth(lineOf(said))));
  const count = folded.split(" ").length;
  if (count < 3 || count > MOST_WORDS || shouts(said)) return false;
  if (isOnWriting(said)) return isStanding(said) && !isNobodys(said);
  return (!OF_WHOM.test(folded) || THERE_IS.test(folded)) && !HALF.test(folded) && !isNobodys(said) && (serves(lineOf(said)) || (FROM_NOW_ON.test(folded) && lastingIn(said) !== null));
}

/** The sentences of a message that may be read, in order. Up to a colon or a quotation: what stands after is of a text. */
export function clausesOf(message: string): Clause[] {
  if (message.length > LONGEST_MESSAGE || message.split("\n").length > MOST_LINES || NOT_THEIRS.test(fold(message)) || playsIn(message)) return [];
  const own = message.replace(A_WORD, (word) => "_".repeat(word.length)).split(/(?<!\d):|:(?!\d)|[«“"]/)[0]!.length;
  const said = evidence.sentences(message.slice(0, own));
  // The sentence that a colon or a quotation cuts is not whole.
  if (own < message.length) said.pop();
  const asked = said.filter((one) => asksIn(one) && !isStanding(one)).map(fold);
  if (asked.some((one) => WORK_ON.test(one))) return [];
  const isOfOneDay = said.some((one) => ONE_DAY.test(fold(one)));
  let [from, isInText] = [0, false];
  return said.flatMap((sentence) => {
    const at = message.indexOf(sentence, from);
    if (at < 0) return [];
    from = at + sentence.length;
    const folded = fold(sentence);
    if (asksIn(sentence) && !isStanding(sentence)) {
      isInText ||= A_TEXT.test(folded);
      return [];
    }
    if (isInText && !LEADS.test(folded) && !isStanding(sentence)) return [];
    const second = folded.length === sentence.length ? AND.exec(folded) : null;
    const parts = second ? [{ text: sentence.slice(0, second.index), at }, { text: sentence.slice(second.index + second[0].length), at: at + second.index + second[0].length }] : [{ text: sentence, at }];
    return parts
      .filter(({ text }) => mayBeRead(text) && !(isOfOneDay && !COMES_BACK.test(fold(withMonth(text))) && (HOURS.test(fold(text)) || ONE_DAY.test(fold(text)))))
      .map((part) => ({ ...part, ends: (DENIES.test(fold(part.text)) || IS_OVER.test(fold(part.text))) && !isOnWriting(part.text) && !THERE_IS.test(fold(part.text)) }));
  });
}
