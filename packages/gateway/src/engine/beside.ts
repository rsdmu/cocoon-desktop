import { writesToSomeone } from "@cocoon/harness";
import { OF_BEFORE, bringsItsText, explainsAThing, goesOnBeside, isKnownAnywhere, isOfAnything, isOfWords, isOnTheText, isTextOfItsOwn, isYesOrNo, mayBeOfElsewhere } from "./asides.js";
import { besidesEnsuring } from "./ensure.js";
import { isRemark } from "./remark.js";
import { heldBy, rootsOf, standsAlone } from "./filesBefore.js";
import { fold, words } from "./language.js";
import { docSource } from "./material.js";
import { history, type Run } from "./run.js";
import { asksAmountOf, toldOfSomebody, toldThenAsked } from "./saidHere.js";

/** What a request has to do with the text that is open on the left: a good part of what is asked has nothing to do with it. */

/** The last question of the conversation and its answer. */
export const lastWords = (run: Run): string => history(run).slice(-2).map((turn) => turn.content).join("\n");

const openIn = (run: Run): string => (run.doc ? docSource(run.doc, run.locale).passages.map(({ text }) => text).join("\n") : "");
const isText = (run: Run): boolean => run.doc?.content.kind === "text" || run.doc?.content.kind === "email";
const pointsNowhere = ({ input: { shortcut, attachments, selection } }: Run): boolean => !shortcut && !attachments?.length && !selection?.text.trim();

/** A question of its own is answered as if nothing was open and nothing was said. */
export const isApart = (run: Run): boolean => pointsNowhere(run) && standsAlone(run.request, [openIn(run), lastWords(run)].join("\n"));

const A_DAY_OR_FIGURE = /\b(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|\d+)\b/g;
/** « Is Friday soon enough? »: the Friday of the letter. */
function namesItsDays(run: Run): boolean {
  const open = new Set(words(openIn(run)));
  return (fold(run.request).match(A_DAY_OR_FIGURE) ?? []).some((one) => open.has(one));
}

const POINTS_HERE = /\b(?:this|these|those|it|its|here|ce|cet|cette|ces|ca|cela|ceci|ici)\b/;
/** « How many cakes will there be? »: they said here how many volunteers there are, and the open draft has no word of the question. */
const isOfWhatWasTold = (run: Run, held: (words: string) => number): boolean =>
  Boolean(run.here?.size) && held(run.request) === 0 && !isYesOrNo(run.request) && !isOnTheText(run.request) && !POINTS_HERE.test(fold(run.request)) && !namesItsDays(run) && !asksAmountOf(run.request, openIn(run));

/** Beside whatever is open, « explain what a mortgage is ». */
export const isBesideAll = (run: Run): boolean => run.doc !== null && pointsNowhere(run) && explainsAThing(run.request, heldBy(openIn(run)));

/** Beside a draft that Cocoon wrote, « give me three ideas for a team lunch » and « and for a birthday? »: the draft is not read for these. */
export function isBesideDraft(run: Run): boolean {
  if (run.doc?.origin !== "draft" || !isText(run) || !pointsNowhere(run)) return false;
  const held = heldBy(openIn(run));
  if (isOfWhatWasTold(run, held)) return true;
  const holds = (words: string): boolean => held(words) > 0;
  const asked = history(run).filter(({ role }) => role === "user").map(({ content }) => content);
  let at = asked.length;
  for (let text = run.request; ; text = asked[--at]!) {
    if (isOfWords(text, holds) || isOfAnything(text, holds)) return true;
    if (!at || !goesOnBeside(text, holds)) return false;
  }
}

/** The open text is read first; if it says nothing of the question, is there an answer without it? */
export function mayDoWithout(run: Run): boolean {
  if (!run.doc || !pointsNowhere(run)) return false;
  if (namesItsDays(run)) return false;
  const held = heldBy(openIn(run));
  // « Which room did we choose? »: they said it here, ten messages ago.
  return (Boolean(run.here?.size) && !isOnTheText(run.request)) || mayBeOfElsewhere(run.request, run.doc.origin !== "draft" || !isText(run), held) || isKnownAnywhere(run.request, held);
}

/** « Can you do a quick message to … »: it is written, like any other. */
const DOES = /\b(?:do|make|type|jot down)(?= (?:me |us )?(?:an?|some) )/i;
const A_FEW_LINES = /\b(?:an?|one|two|three|four|a few|some|une?|deux|trois|quatre|quelques) (?:short |petite?s? )?(?:lines?|words|sentences?|lignes?|mots|phrases?)(?= (?:to|for|à|a|aux?|pour) )/i;
const WRITES = /^(?:(?:please|now|then|and|also|ok|okay|maintenant|et|puis|alors|(?:can|could|would) you|(?:peux|pourrais)-tu|(?:pouvez|pourriez)-vous)[, ]+)*(?:write|draft|compose|send|ecris|ecrivez|ecrire|redige[rz]?|envoie|envoyez)\b/;
const TO = /\s(?:to|for|à|aux?|pour|a(?= (?:(?:mon|ma|mes|notre|nos|la)(?!\p{L})|\p{Lu}|l['’]))) ((?:(?:my|our|the|mon|ma|mes|notre|nos|le|la|les) |l['’])?[\p{L}'’-]+(?:\.? \p{Lu}[\p{L}'’-]+)*)/u;
const INSIDE = /\b(?:in|into|under|after|before|dans|sous|apres|avant) (?:the|this|my|le|la|l'|ce|cet|cette|mon|ma)\b|\b(?:at the (?:top|end|bottom|start|beginning)|a la fin|au debut|in (?:there|here)|somewhere|la-dedans|quelque part)\b/;

const THEM_AGAIN = /(?<![\p{L}'’])(?:him|her|his|hers|them|their|lui|leurs?|eux|elles?|ils?)(?!\p{L})|(?<![\p{L}'’])(?:l[ea]s? |l['’])(?=\p{L}{3,}(?:er|ir)(?!\p{L}))/giu;
/** « Write to our coach, to ask him… »: « him » is the coach, and nobody of before. */
function withoutThemAgain(request: string): string {
  const to = TO.exec(request);
  // « To thank him »: nobody was named.
  if (!to || !/^(?:(?:my|our|the|mon|ma|mes|notre|nos) |\p{Lu})/u.test(to[1]!)) return request;
  const at = to.index + to[0].length;
  return request.slice(0, at) + request.slice(at).replace(THEM_AGAIN, " ");
}

/** « Write to my sister that I will be late », beside a report that does not speak of her: words for somebody else, in a text of their own. */
function writesElsewhere(request: string, held: (words: string) => number): boolean {
  const text = request.replace(A_FEW_LINES, "a message").replace(DOES, "write");
  const said = fold(text).trim();
  // « Write to Mr. Roy instead », « … about it »: the open text is what is sent.
  if (!WRITES.test(said) || INSIDE.test(said) || OF_BEFORE.test(said.replace(/^(?:also|aussi)\b/, "")) || !writesToSomeone(text)) return false;
  const whom = TO.exec(text)?.[1];
  // « Pour les remercier »: whoever they are, they are not named here.
  if (whom === undefined || /^(?:l[ea]s? |l['’])\S+[ei]r$/.test(whom) || held(whom) > 0) return false;
  // « Write to the tenants », and nothing of what to say: it is for the open letter to say.
  const known = rootsOf(whom);
  return [...rootsOf(request.replace(/^\s*\S+/, ""))].some((one) => !known.has(one));
}

const TO_THEM = /^(?:(?:please|now|then|and|also|ok|okay|maintenant|et|puis|alors|(?:can|could|would) you|(?:peux|pourrais)-tu|(?:pouvez|pourriez)-vous)[, ]+)*(?:(?:write|send|draft)(?: [\w ]{1,30}?)?(?: to)? (?:him|her|them)\b|(?:ecris|ecrivez|envoie|envoyez|redige[rz]?)[- ](?:lui|leur)\b|(?:lui|leur) (?:ecrire|envoyer)\b).*\b(?:that|to (?:say|tell|ask|thank|confirm|let)|saying|about|que|qu'|pour|afin)\b/;
const OF_SOMEBODY = /(?:^|\n)\W*(?:dear|hello|hi|hey|good (?:morning|afternoon|evening)|chere?s?|bonjour|bonsoir|salut|madame|monsieur|mesdames|messieurs)\b|\b(?:he|she|him|her|his|they|them|their|il|elle|ils|elles|lui|leurs?|mr|mrs|ms|mme|mlle|m\.)(?!\w)/;
/** « Écris-lui que le chauffage fonctionne », beside a note that speaks of nobody: it is for somebody they told of before. */
const writesToThem = (run: Run): boolean => {
  const said = fold(run.request).trim();
  return TO_THEM.test(said) && !INSIDE.test(said) && !OF_SOMEBODY.test(fold(openIn(run))) && toldOfSomebody(run);
};

/** Work that would only spoil the open text: it is done as if nothing was open. */
export function leavesOpenText(run: Run): boolean {
  if (!isText(run) || !pointsNowhere(run) || run.input.command || run.input.changes) return false;
  const held = heldBy(openIn(run));
  if (bringsItsText(run.request, held) || writesToThem(run)) return true;
  // « Fais en sorte que ce soit facile à lire »: of the open text, whatever verb it takes.
  if (besidesEnsuring(run.request) === "" || isRemark(run.request)) return false;
  // « The hall is booked for May. Write a line to thank the owner »: what is told first is for the new text too.
  const { told, asked } = toldThenAsked(run.request);
  const request = withoutThemAgain(told && held(told) === 0 ? asked : run.request);
  return writesElsewhere(request, held) || (!INSIDE.test(fold(request)) && isTextOfItsOwn(request, rootsOf, held));
}
