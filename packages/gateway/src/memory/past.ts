import type { ChatMessage, SessionDetail } from "@cocoon/shared";
import { fold, stem } from "../engine/language.js";
import { subjectsOf, topicsOf } from "./choice.js";

/** « What did we say about the deposit? »: what is asked of the conversations of before, and where it was said. By code. */

export interface AskedBefore {
  /** An earlier conversation or an earlier day is named. Otherwise « what did we say » may be about what is here. */
  sure: boolean;
  /** « How did you choose these dates? »: the answer just given, when there is one. */
  ofAnswer: boolean;
  /** It speaks of us. Otherwise, with nothing found, it is a question like any other: « What was that storm from last week? » */
  ours: boolean;
  /** Nothing in « what did we talk about last time ». */
  topics: ReadonlySet<string>;
  /** « Yesterday », « last week »: the first day and the day after the last. */
  days: readonly [Date, Date] | null;
}

const START = /^(?:(?:please|hi|hello|hey|ok(?:ay)?|cocoon|so|and|also|but|bonjour|salut|et|mais|alors|donc|(?:can|could|would|will) you|(?:peux|pourrais)-tu|(?:pouvez|pourriez)-vous|tu peux|s'il (?:te|vous) plait|svp|stp)[\s,:!]+)*(?=(?:what|which|who|when|where|why|how|(?:did|had|have)(?:n't)?|do(?:n't)? you (?:remember|recall)|(?:you )?remember|remind|tell me|find|look|search|summari[sz]e|recap|show|list|open|c'(?:est|etait) (?:quoi|qui|quand|ou|combien|comment|quel\w*)|qu'|que|quoi|quel\w*|qui|de quoi|combien|quand|ou|comment|pourquoi|est-ce|rappel\w*|(?:tu |vous )?(?:te |vous )?souv\w+|dis-moi|dites-moi|retrouve|cherche|recherche|trouve|resume|recapitule|montre|(?:avait|a-t|avons|avions|as|avais|avez|aviez|ai)-|(?:on|nous) (?:a|avait|avions|avons) \w+ (?:de )?quoi|(?:on|nous) n'(?:a|avait|avions|avons) pas|(?:tu|vous) (?:m'|nous |l')?(?:as|avais|avez|aviez) \w+ (?:quoi|quel\w*|combien|qui|ou|quand|comment))\b)/;
const ASK_EN = "(?:say|tell|talk|speak|decide|agree|discuss|mention|settle|conclude|choose|pick|plan|write|suggest|recommend|advise|prefer|ask|give|chat)";
const SAID_EN = "(?:said|told|talked|spoken?|decided|agreed|discussed|mentioned|settled|concluded|chose|chosen|picked|planned|wrote|written|suggested|recommended|advised|preferred|asked|gave|given|chatted)";
const SAID_FR = "(?:dit|decide|convenu|parle|discute|mentionne|choisi|conclu|prevu|retenu|fixe|regle|ecrit|note|propose|conseille|recommande|suggere|prefere|demande|donne)(?:e?s?)";
const OFTEN_FR = "(?:(?:deja|bien|donc|aussi|finalement|encore) )*";
/** « What did we say », « the budget we agreed on », « qu'avait-on décidé », « ce qu'on a dit ». */
const SAID = new RegExp([
  `\\b(?:(?:did|had|haven't)(?:n't)? (?:we|you|i)|have (?:we|i)) (?:\\w+ )?(?:${ASK_EN}|${SAID_EN})\\b`,
  `\\bhave you (?:\\w+ )?${SAID_EN} (?:to )?(?:me|us)\\b`,
  `\\b(?:what|which|who|when|where|how much|how many|that|(?:what|which|who|where) (?:is|was|are|were) (?:\\S+ ){1,6}?)(?: \\S+){0,2}? ?\\b(?:we|you|i) (?:had |have |both |\\w+ly )?${SAID_EN}\\b`,
  `\\b(?:remember|recall|remind me of) (?:\\S+ ){1,8}?(?:we|you|i) (?:had |have )?${SAID_EN}\\b`,
  `\\b(?:avait|a-t|avons|avions|as|avais|avez|aviez|ai)-(?:on|nous|tu|vous|je) ${OFTEN_FR}${SAID_FR}\\b`,
  `\\b(?:qu'|que |quoi |combien |quand |ou |qui |comment |dont |quel\\w* (?:\\S+ ){1,3}?|si )(?:est-ce qu(?:e |'))?(?:on|nous|tu|vous|je|j') ?(?:(?:l'|en |y |me |m'|te |t'|nous |vous )*)(?:a|avait|avons|avions|as|avais|avez|aviez|ai) ${OFTEN_FR}${SAID_FR}\\b`,
  `\\b(?:on|nous) (?:a|avait|avons|avions) ${OFTEN_FR}${SAID_FR} (?:de )?quoi\\b`,
  "\\b(?:on|nous) (?:parl|disc?ut|dis)(?:ait|ions)\\b",
  "\\b(?:parl|disc?ut|dis)(?:ait-on|ions-nous)\\b",
  `\\b(?:on|nous) n'(?:a|avait|avons|avions) pas ${OFTEN_FR}${SAID_FR}\\b.*\\?$`,
  `\\b(?:tu|vous) (?:m'|nous |l')?(?:as|avais|avez|aviez) ${OFTEN_FR}${SAID_FR} (?:de )?(?:quoi|quel\\w*|combien|qui|ou|quand|comment)\\b`,
].join("|"));
const EARLIER = /\b(?:last time|the other (?:day|time)|before|earlier|previously|yesterday|last (?:week|month|year|night)|\w+ (?:days?|weeks?|months?) ago|la derniere fois|l'autre (?:jour|fois)|avant|auparavant|precedemment|hier|la semaine (?:derniere|passee)|le mois (?:dernier|passe)|il y a \S+ (?:jours?|semaines?|mois))\b/;
const TALK = "(?:conversations?|chats?|discussions?)";
/** Not « our last conversation with the landlord », nor « the last conversation of Romeo and Juliet ». */
const OURS = "(?! (?:with|avec|of|between|entre|de|du|des|d')\\b ?(?!you\\b|toi\\b|vous\\b|us\\b|nous\\b|hier\\b))";
const WHICH = "(?:last|previous|past|earlier|other|another|old|older|recent|dernieres?|autres?|anciennes?|precedentes?)";
const NAMED = new RegExp(`\\b${WHICH} ${TALK}\\b${OURS}|\\b(?:conversation|discussion)s? (?:precedente|passee|derniere|anterieure|recente|d'avant|d'hier)s?\\b${OURS}|\\b${TALK} (?:of|from|de) (?:yesterday|last|the other|before|la semaine|l'autre)\\b`);
/** « The conversation about paint »: of before, unless a text is open. */
const ABOUT = new RegExp(`\\b(?:the|that|our|my|which|la|cette|notre|ma|quelles?|les|nos) (?:${WHICH} )?${TALK} (?:where|in which|when|about|on|from|ou|dans laquelle|sur|a propos|au sujet|concernant)\\b`);
/** « What was that recipe from last week? » */
const THAT = /\b(?:that|those) (?:\S+ ){1,3}?(?:from|of) (?=last|yesterday|the other|before|earlier)|\b(?:cette?|ces) (?:\S+ ){1,3}?(?:de |d')(?=la semaine|l'autre|hier|la derniere)/;
const OF_ANSWER = /\b(?:you|tu|vous|t'|toi|these|this|ces|cette?)\b/;
const US = /\b(?:we|us|our|i|me|my|you|your|on|nous|notre|nos|je|j'|moi|m'|mon|ma|mes|tu|toi|t'|ton|ta|tes|vous|votre|vos)(?=\W|\b)/;
/** « Find … », « Summarize … »: an order on conversations is about ours. */
const ORDER = /^(?:\S+ ){0,3}?(?:find|look|search|summari[sz]e|recap|show|list|open|retrouve|cherche|recherche|trouve|resume|recapitule|montre)/;
/** « Where did I write the wrong date? »: in what is open here, or was read. */
const WROTE = /\b(?:wr(?:i|o)te|written|ecrite?s?|notee?s?)\b/;
/** They ask, and say nothing of the subject. */
const ASKING = new Set("say said didn haven hadn don prefer preferred prefere etait tell told talk talked speak spoke spoken decide decided agree agreed discuss discussed discussion mention mentioned settle settled conclude concluded choose chose chosen pick picked plan planned write wrote written suggest suggested recommend recommended advise advised ask asked give gave given chat chatted remember recall remind conversation conversations chats last time other day earlier before previous previously past yesterday week month year ago recent old older another find look search summarize summarise recap show list open dit dite decide convenu parle discute mentionne choisi conclu prevu retenu fixe regle ecrit note propose conseille recommande suggere conseillee recommandee suggeree demande donne decidee convenue mentionnee choisie prevue retenue fixee ecrite notee proposee demandee donnee ai as avons avez avait avais avions aviez souviens souvenez rappelle rappelez rappeler derniere dernier fois autre avant auparavant hier semaine mois passe passee precedent precedente precedemment ancienne recente retrouve cherche recherche trouve resume recapitule montre propos sujet concernant laquelle finalement parlait disait discutait parlions".split(" ").map(stem));

const dayOf = (from: Date, days: number): Date => new Date(from.getFullYear(), from.getMonth(), from.getDate() + days);
function daysOf(said: string, now: Date): AskedBefore["days"] {
  if (/\b(?:yesterday|last night|hier)\b/.test(said)) return [dayOf(now, -1), dayOf(now, 0)];
  // From the Monday of the week before to the one of this week.
  const monday = -((now.getDay() + 6) % 7);
  if (/\blast week\b|\bla semaine (?:derniere|passee)\b/.test(said)) return [dayOf(now, monday - 7), dayOf(now, monday)];
  if (/\blast month\b|\ble mois (?:dernier|passe)\b/.test(said)) return [new Date(now.getFullYear(), now.getMonth() - 1, 1), new Date(now.getFullYear(), now.getMonth(), 1)];
  return null;
}

/** Null when the request asks nothing of what was said. A longer message is about what it holds. `isOpen`: there is a text to speak of. */
export function askedBefore(request: string, isOpen: boolean, now = new Date()): AskedBefore | null {
  const said = fold(request).replace(/\s+/g, " ").trim();
  if (said.length > 300 || !START.test(said)) return null;
  const topics = new Set([...topicsOf(request, true)].filter((topic) => !ASKING.has(topic)));
  const ours = US.test(said) || ORDER.test(said) || !topics.size;
  const about = ABOUT.test(said);
  const says = SAID.test(said) || (THAT.test(said) && EARLIER.test(said));
  const sure = (NAMED.test(said) && (ours || about)) || (says && EARLIER.test(said)) || (!isOpen && about);
  if (!sure && !(says && topics.size && !(isOpen && WROTE.test(said)))) return null;
  return { sure, topics, days: daysOf(said, now), ours, ofAnswer: OF_ANSWER.test(said) };
}

export type Conversation = Pick<SessionDetail, "id" | "title" | "updatedAt" | "messages">;
export interface Exchange {
  conversation: Conversation;
  asked: ChatMessage;
  answers: ChatMessage[];
}

function exchangesOf(conversation: Conversation): Exchange[] {
  const out: Exchange[] = [];
  for (const message of conversation.messages) {
    if (message.role === "user") out.push({ conversation, asked: message, answers: [] });
    else if (message.text || message.docId) out.at(-1)?.answers.push(message);
  }
  return out;
}
/** « What did we say about it? », asked before: it says nothing of it. */
const saysSome = ({ asked: { text } }: Exchange): boolean => text.trim() !== "" && !askedBefore(text, false);

const MOST = 4;
/** Of the best one: far behind it, there is only a word in common. */
const NEAR = 0.6;
const newest = (a: Exchange, b: Exchange): number => b.asked.createdAt.localeCompare(a.asked.createdAt);

/** The exchanges that speak of it, the best first. Without a subject, those of the last conversation, or of these days. */
export function findBefore({ topics, days }: AskedBefore, conversations: readonly Conversation[], isHere: (message: ChatMessage) => boolean): Exchange[] {
  const all = conversations.flatMap(exchangesOf).filter(({ asked }) => !isHere(asked));
  const then = days ? all.filter(({ asked }) => { const at = new Date(asked.createdAt); return at >= days[0] && at < days[1]; }) : all;
  if (!topics.size) {
    const recent = then.filter(saysSome).sort(newest);
    const last = days ? recent : recent.filter(({ conversation }) => conversation === recent[0]!.conversation);
    return last.slice(0, MOST).reverse();
  }
  // A name that the person gave to a conversation stands for its beginning.
  const titled = ({ conversation, asked }: Exchange): string => (conversation.messages[0] === asked ? conversation.title : "");
  const subjects = subjectsOf(topics);
  const held = (among: Exchange[]): Array<{ one: Exchange; common: number[] }> => among.flatMap((one) => {
    const said = fold([titled(one), one.asked.text, ...one.answers.map(({ text }) => text)].join("\n"));
    const common = [...subjects.keys()].filter((i) => subjects[i]!(said));
    return common.length * 3 >= subjects.length && saysSome(one) ? [{ one, common }] : [];
  });
  // The day may be wrong in the person's head: the subject is not.
  const found = (then.length && held(then)) || [];
  const kept = found.length || !days ? found : held(all);
  const often = subjects.map((_, i) => kept.filter(({ common }) => common.includes(i)).length);
  const scored = kept.map(({ one, common }) => ({ one, score: common.reduce((sum, i) => sum + Math.log(1 + all.length / often[i]!), 0) }));
  const best = Math.max(0, ...scored.map(({ score }) => score));
  return scored.filter(({ score }) => score >= NEAR * best).sort((a, b) => b.score - a.score || newest(a.one, b.one)).slice(0, MOST).map(({ one }) => one);
}
