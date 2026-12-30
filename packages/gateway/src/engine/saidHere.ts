import { createEvidence } from "@cocoon/harness";
import type { ChatMessage } from "@cocoon/shared";
import { factsFor } from "../memory/choice.js";
import { isSecret } from "../memory/secrets.js";
import { fold } from "./language.js";
import { sentence } from "./orders.js";
import type { Run } from "./run.js";

const { sentences } = createEvidence();

/** « Note for later: our plumber is Mr. Quintero. », « just so you know, the store closes at 6 »: what stands after it is told. */
const TOLD_LEAD = /^(?:(?:note[rz]?|n\.?b\.?|fyi|for (?:later|the record|(?:your )?info(?:rmation)?)|keep in mind|a noter|pour (?:memoire|info(?:rmation)?|plus tard)|rappel)(?:\b[^:]{0,25})?: ?|(?:just so you know|by the way|btw|fyi|for context|au fait|pour info|en passant),? )/;
/** « For the open day we chose green posters »: where or when, then what is told. */
const PLACE_LEAD = /^(?:for|on|in|at|from|since|during|after|before|by|until|because|if|when|pour|dans|a|au|aux|en|depuis|apres|avant|pendant|chez|lors|quand|comme|parce que) [^.:;!?]{1,60}?[ ,]+(?=(?:i|we|he|she|they|there|the|our|my|je|j'|nous|on|il|elle|ils|elles|le|la|les|notre|nos|mon|ma|mes)\b)/;
/** « Mme Gauthier commande… », « Marie is coming on Friday »: somebody does something. */
const SOMEBODY = /^(?:(?:Mr|Mrs|Ms|Miss|Dr|M|Mme|Mlle|Me)\.? \p{Lu}|\p{Lu}[\p{L}'’-]+(?: (?:and|et) \p{Lu}[\p{L}'’-]+)? (?:is|are|was|were|has|have|had|will|can|cannot|can't|wants?|needs?|pays?|owes?|gets?|comes?|works?|lives?|likes?|est|sont|était|a (?:un|une|deux|trois|quatre|été|\p{L}+é) ?|ont|sera|seront|va|vont|veut|veulent|doit|doivent|peut|peuvent|paie|vient|viennent|travaille|habite|aime)(?![\p{L}]))/u;
/** « Remember that… » is for the memory, which has its own rules; what the person wants forgotten is not told again. */
const FORGETS = /^(?:please |now |ok(?:ay)?,? )*(?:forget|never mind|oublie[rz]?|laisse[rz]? tomber)\b/;
/** « Swimming lessons cost 12 dollars a week », « rent is 900 dollars »: a thing without « the », and what is so of it. */
const OF_THINGS = /^(?!(?:please|make|check|remind|remember|ensure|verify|let|see|be|do|have|get|keep|go|come|bring|call|send|open|close|turn|ask|tell|say|show|give|take|put|add|use|write|draft|note|mention|explain|say|confirm|invite|thank|if|when|and|but|or|so|that|this|it|what|who|how|why|where|which|is|are|was|were|can|could|will|would|should|does|did|dites?|dis|verifie[rz]?|assure[rz]?|rappelle[rz]?|demande[rz]?|si|quand|et|ou|mais)\b)(?:(?!(?:that|if|sure|que|si)\b)[\w'-]+ ){1,4}?(?:is|are|was|were|costs?|starts?|begins?|ends?|opens?|closes?|has|have|holds?|takes?|needs?|meets?|lasts?|must|pays?|gets?|coutent?|sont|est|ont|commencent?|finissent|ouvrent|ferment|durent?)\b(?! \?)/;
const QUOTED = /[«“"][^«»“”"]{12,}[»”"]/;

/** What the person says in passing, in their own words: neither an order, nor a question, nor a text that they brought. */
function isTold(one: string): boolean {
  if (QUOTED.test(one) || /\?\s*$/.test(one) || one.length > 300) return false;
  const said = fold(one).trim();
  const bare = said.replace(TOLD_LEAD, "");
  // « Nous » before a verb may be polite (« nous dire »); « nous avons » is not.
  const told = bare.replace(PLACE_LEAD, "").replace(/^nous (?=\w+(?:ons|mes)\b)/, "on ");
  return SOMEBODY.test(one.slice(said.length - bare.length).trim()) || sentence(told) === "fact" || (sentence(told) === "order" && OF_THINGS.test(told));
}

/** « Mme Gauthier orders 6 boxes. Write a line to confirm it »: what is told first, then what is asked. */
export function toldThenAsked(request: string): { told: string; asked: string } {
  const all = sentences(request).map((one) => one.trim()).filter(Boolean);
  const first = all.findIndex((one) => !isTold(one));
  return first > 0 ? { told: all.slice(0, first).join(" "), asked: all.slice(first).join(" ") } : { told: "", asked: request };
}

const ASKS_AMOUNT = /\b(?:pay|pays|owes?|costs?|fees?|price|prices|charge[sd]?|spend|how much|combien|coute\w*|couter\w*|paie\w*|paye\w*|payer|doit|doivent|prix|tarif|totals?|sum|in all|altogether|en tout|somme)\b/;
const AN_AMOUNT = /\$\s?\d|\d\s?\$|\b\d+(?:[.,]\d+)? (?:dollars?|cents?|euros?)\b|\b(?:is|are|est|sont) (?:free|gratuite?s?)\b/;
/** « Write to him », « écris-lui »: somebody of before, who has no name here. */
const SOMEONE = /\b(?:he|she|him|her|them|they|lui|leur|elle|(?<!-t-)il)\b/;
const NAMES_SOMEBODY = /(?<=\S\s)(?:(?:Mr|Mrs|Ms|Dr|M|Mme|Mlle|Me)\.? )?(?!(?:(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)days?|January|February|March|April|May|June|July|August|September|October|November|December)\b)\p{Lu}\p{Ll}{2,}/u;

/** « What do I pay? », beside a text that has amounts of its own: it is read. */
export const asksAmountOf = (request: string, open: string): boolean => ASKS_AMOUNT.test(fold(request)) && AN_AMOUNT.test(open);

/** « Écris-lui… »: somebody they told of by name, earlier in this conversation. */
export const toldOfSomebody = (run: Run): boolean => saidHere(run, true).some((line) => NAMES_SOMEBODY.test(line));

/**
 * What the person told earlier in this conversation and this request may need, the closest first: « our plumber is
 * Mr. Quintero », then ten exchanges later « write two lines to our plumber ». The model is only given the last ones.
 */
export function saidHere(run: Run, writes: boolean): string[] {
  const at = run.session.messages.findIndex(({ id }) => id === run.live.message.id);
  const before = run.session.messages.slice(0, at < 0 ? undefined : Math.max(0, at - 1));
  const own = run.device.scope.docId;
  // What was said of another document is not told again to a phone paired with this one.
  const mine = before.filter((message: ChatMessage, i) => message.role === "user" && (!own || before[i + 1]?.docId === own));
  // The last word on a thing is the one that holds.
  const told = new Set<string>();
  const forgotten: string[] = [];
  for (const one of mine.toReversed().flatMap(({ text }) => sentences(text.slice(0, 4000)).toReversed())) {
    const line = one.trim();
    if (FORGETS.test(fold(line))) forgotten.push(line.replace(/^\S+\s/, ""));
    else if (isTold(line) && !isSecret(line) && !forgotten.some((gone) => factsFor(gone, [line]).length)) told.add(line);
  }
  // Neither « I am writing to ask… » nor the words of a text that was brought say what is spoken of.
  const asked = run.request.replace(new RegExp(QUOTED, "g"), " ").replace(/\b(?:I am|I'm|I’m|am I)\b/gi, "I");
  const facts = factsFor(asked, [...told], writes);
  const said = fold(asked);
  const more = [
    ...(ASKS_AMOUNT.test(said) && !facts.some((line) => AN_AMOUNT.test(line)) ? [...told].filter((line) => AN_AMOUNT.test(line)).slice(0, 1) : []),
    ...(SOMEONE.test(said) && !facts.length ? [...told].filter((line) => NAMES_SOMEBODY.test(line)).slice(0, 1) : []),
  ];
  return [...new Set([...facts, ...more])].slice(0, 5);
}
