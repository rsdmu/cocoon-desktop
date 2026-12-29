import { createEvidence } from "@cocoon/harness";
import { fold } from "../engine/language.js";
import { asksIn, capital } from "./apart.js";
import { lastingIn } from "./asked.js";
import { isPrivate } from "./private.js";
import { isSecret } from "./secrets.js";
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

/** What is made up, given to be worked on, or said for somebody else. */
const NOT_THEIRS =
  /\b(?:story|stories|poem|novel|characters?|role-?play|pretend|imagine|suppose|dialogue|fiction|jokes?|songs?|lyrics|scene|example|exercise|homework|on behalf of|as if|translat\w+|proofread\w*|correct(?:ed|ion|ions)?|rewrit\w+|rewrite|rephras\w+|reword\w*|histoires?|poemes?|romans?|personnages?|fais semblant|jeu de role|imagine[rz]?|suppose(?:r|z|ns)|blagues?|chansons?|scenes?|exemples?|exercices?|devoirs|au nom de|de la part de|comme si|tradui\w+|traduction|corrig\w+|correction|reformul\w+|reecri\w+)\b/;
/** Not now, not sure, not for good: a part of the truth is no fact. */
const HALF =
  /\b(?:if|unless|maybe|perhaps|probably|might|may|would|could|should|hope|think|guess|wish|will|was|were|had|did|this|that|next|last|today|tonight|tomorrow|yesterday|currently|temporarily|except|but|only|si|sauf|peut-etre|probablement|serait|pourrait|devrait|etait|ete|ce|cet|cette|ces|prochaine?|derniere?|aujourd'hui|demain|hier|actuellement|temporaire\w*|mais|seulement)\b|\bqu'/;
const DENIES = /\b(?:not|no longer|any ?more|never|nobody|no|pas|plus|jamais|aucune?|personne)\b|n't\b/;
/** Stricter than for what is asked: what opens, what is owed, who is away, and what is nobody's business. */
const NOBODYS =
  /\b(?:keys?|locks?|locked|unlock\w*|codes?|alarms?|alone|empty|away|vacations?|holidays?|owes?|debts?|loans?|salar(?:y|ies)|paid|court|judge|lawyers?|police|custody|probation|parole|recovery|support|therap\w*|treatments?|appointments?|dialysis|doctors?|clinics?|hospitals?|shelters?|nights?|mass|prayers?|worship|cles?|serrures?|alarmes?|seule?s?|vides?|absente?s?|vacances|conges?|dois|doit|dettes?|prets?|salaires?|payee?s?|tribuna(?:l|ux)|cour|juges?|avocate?s?|garde|soutien|traitements?|rendez-vous|dialyses?|medecins?|cliniques?|hopita(?:l|ux)|refuges?|nuits?|messes?|prieres?|culte)\b/;
/** « He lives upstairs »: read alone, nobody knows who. */
const OF_WHOM = /^(?:he|she|it|they|this|that|these|those|there|here|his|her|their|its|il|elle|ils|elles|on|ca|cela|c'est|ce|cet|cette|ces|son|sa|ses|leurs?|y)\b/;
const LEADS = /^(?:(?:by the way|fyi|for your information|for info|just so you know|so you know|(?:please )?note that|au fait|pour info(?:rmation)?|a noter|notez que|sache que|sachez que)[\s,:]+)+/;
/** « My landlord is Paul and he is kind »: two things are said. « Paul and Ana are … » is one. */
const AND = /,? (?:and|et) (?=(?:i|we|he|she|they|it|you|je|j'|nous|il|elle|ils|elles|vous|tu)\b)/;

const evidence = createEvidence();

/** Without what introduces it, its capital put, its last point taken off. */
export function lineOf(said: string): string {
  const text = said.normalize("NFC").replace(/\s+/g, " ").trim();
  const folded = fold(text);
  return capital(text.slice(folded.length === text.length ? (LEADS.exec(folded)?.[0].length ?? 0) : 0).replace(/(?<!\b[ap]\.m)[.!\s]+$/i, ""));
}

function mayBeRead(said: string): boolean {
  const folded = fold(lineOf(said));
  const count = folded.split(" ").length;
  // « Keep it short » is for one text; « always keep my letters short » lasts.
  if (isOnWriting(said) && !lastingIn(said)) return false;
  return count > 2 && count <= MOST_WORDS && !OF_WHOM.test(folded) && !HALF.test(folded) && !NOBODYS.test(folded) && !isSecret(said) && !isPrivate(said);
}

/** The sentences of a message that may be read, in order. Up to a colon or a quotation: what stands after is of a text. */
export function clausesOf(message: string): Clause[] {
  if (message.length > LONGEST_MESSAGE || message.split("\n").length > MOST_LINES || NOT_THEIRS.test(fold(message))) return [];
  const own = message.split(/(?<!\d):|:(?!\d)|[«“"]/)[0]!;
  const said = evidence.sentences(own);
  // The sentence that a colon or a quotation cuts is not whole.
  if (own.length < message.length) said.pop();
  let from = 0;
  return said.flatMap((sentence) => {
    const at = message.indexOf(sentence, from);
    if (at < 0) return [];
    from = at + sentence.length;
    if (asksIn(sentence)) return [];
    const folded = fold(sentence);
    const second = folded.length === sentence.length ? AND.exec(folded) : null;
    const parts = second ? [{ text: sentence.slice(0, second.index), at }, { text: sentence.slice(second.index + second[0].length), at: at + second.index + second[0].length }] : [{ text: sentence, at }];
    return parts.filter(({ text }) => mayBeRead(text)).map((part) => ({ ...part, ends: DENIES.test(fold(part.text)) && !isOnWriting(part.text) }));
  });
}
