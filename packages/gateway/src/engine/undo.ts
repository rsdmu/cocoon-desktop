import { fold } from "./language.js";
import { PLEASE } from "./orders.js";
import type { Run } from "./run.js";
import { SAY } from "./words.js";

const WORDS = ["", "one|une?", "two|deux|twice", "three|trois", "four|quatre", "five|cinq", "six", "seven|sept", "eight|huit", "nine|neuf", "ten|dix"];
const COUNT = `(\\d{1,2}|${WORDS.filter(Boolean).join("|")})`;
const CHANGES = "(?:changes?|edits?|steps?|modifications?|changements?|etapes?)";
const YOURS = "(?:the|my|your|les?|la|mes|tes|vos|ma|ta|votre)";
/** « That », « my last change », « ce que tu viens de faire »: what came last, and nothing of the text. */
const LAST = `(?:it|that|this|ca|cela|(?:${YOURS} )?(?:very )?(?:last|latest|previous|derniere?s?) (?:one|${CHANGES})|${YOURS} (?:changes?|modifications?|changements?)(?: (?:you|i) just made)?|what you(?: have|'ve)? just (?:did|done|changed)|the thing you just did|ce que (?:tu viens|vous venez) de (?:faire|changer))`;
const SEVERAL = `(?:(?:${YOURS} )?(?:last|latest|derniere?s? )?\\s?${COUNT} (?:last |derniere?s? )?${CHANGES}|(?:(?:it|that|ca) )?${COUNT}(?: times| steps| fois)|(?:it |that )?(twice))`;
const ALL = "(?:everything|it all|all|all of (?:it|them|that)|tout|(?:all|toute?s) (?:the |my |your |les |mes |tes |vos )?(?:changes|edits|modifications|changements)|(?:every|each) change)";
/** A version, by its name: « the start » alone may be the top of the page. */
const FIRST = "(?:the )?(?:very )?(?:original|first|initial)(?: (?:version|text|draft|one|document))?|(?:the )?version (?:at|from) the (?:start|beginning)|l'original|(?:la )?(?:toute )?(?:premiere version|version (?:originale|initiale|de depart|du debut))|(?:le )?(?:texte (?:original|initial|de depart))|(?:au |le )?point de depart";
const BEFORE = "(?:(?:the )?(?:previous|earlier|last|prior|old) (?:version|one|draft)|(?:the )?(?:way|how) (?:it|that) was(?: before)?|(?:la )?(?:version (?:precedente|d'avant|anterieure)|derniere version|precedente)|comme (?:c'etait|avant|c'etait avant)|a? ?comme avant)";
const UNDO = "(?:undo|revert|roll ?back|annule[rz]?|defai(?:s|t|re|tes))";
const RETURN = "(?:(?:go|come|switch|change|get|roll) (?:it )?back(?: to)?|(?:put|take|bring|change|set) (?:it|this|that|everything) back(?: to)?|return(?: it)? to|revert(?: it)? to|restore|revien(?:s|ir)(?: a)?|revenez(?: a)?|retourne[rz]?(?: a)?|remet(?:s|tre|tez)(?:[- ](?:le|la|les|ca|tout))?|restaure[rz]?)";
const REDO = "(?:redo|retabli(?:s|r|t|ssez))";
const END = String.raw`(?:[ ,]+(?:please|now|again|for me|svp|stp|s'il (?:te|vous) plait|maintenant|merci|thanks?|thank you))*[\s.!?]*$`;
const whole = (...forms: string[]): RegExp => new RegExp(`^(?:${forms.join("|")})${END}`);

/** The whole request, never its first words: « undo the change in paragraph 3 » is none of these. */
const FORMS: ReadonlyArray<["undo" | "redo", number | "all" | "count", RegExp]> = [
  ["undo", "count", whole(`${UNDO} ${SEVERAL}`, `(?:go|roll) back ${COUNT} (?:${CHANGES}|times)`)],
  ["undo", "all", whole(`${UNDO} ${ALL}`, `${RETURN} (?:${FIRST})`)],
  ["undo", 1, whole(UNDO, `${UNDO} ${LAST}`, "(?:go|roll) back", "reviens en arriere", "retourne en arriere", `${RETURN} ${BEFORE}`)],
  ["redo", "count", whole(`${REDO} ${SEVERAL}`)],
  ["redo", "all", whole(`${REDO} ${ALL}`)],
  ["redo", 1, whole(REDO, `${REDO} ${LAST}`)],
];
/** Going back, but not to what came last: only the person can pick it. « Undo that and make it warmer » is for the model. */
const ELSEWHERE = new RegExp(`^(?:(?:undo|defais|defaire)\\b(?!.*\\b(?:and|then|et|puis|pis)\\b)|${RETURN} (?:to |a )?(?:the |my |la |le |les |l')?(?:version|(?:old|original|previous|earlier|ancien\\w*|precedente?) )|annule\\w* .*\\b(?:changements?|modifications?)\\b)`);
/** « Oops. », « never mind, »: said before what is wanted. */
const SIGH = /^(?:(?:oops|oups|wait|hmm+|ah|oh no|sorry|desolee?|never ?mind|laisse (?:faire|tomber)|my mistake|erreur|merci|thanks|thank you|attends|bon)\b[\s,.!…]*)+/;
const MOST = 500;

export interface Step {
  way: "undo" | "redo";
  /** « All » goes as far back as it can. */
  times: number | "all";
}

/** What a request to go back asks for; « elsewhere » when it names a place or a version, null when it is something else. */
export function stepOf(request: string): Step | "elsewhere" | null {
  let text = fold(request).replace(/\s+/g, " ").trim();
  for (let before = ""; before !== text; ) {
    before = text;
    text = text.replace(SIGH, "").replace(PLEASE, "");
  }
  for (const [way, times, form] of FORMS) {
    const said = form.exec(text);
    if (!said) continue;
    if (times !== "count") return { way, times };
    const count = said.slice(1).find(Boolean) ?? "1";
    return { way, times: Number(count) || WORDS.findIndex((words) => new RegExp(`^(?:${words || "-"})$`).test(count)) };
  }
  return ELSEWHERE.test(text) ? "elsewhere" : null;
}

/**
 * « Undo that », « annule les deux dernières modifications »: done by code, as the button does it. A model can only
 * say that it did. True when it was such a request, and it is answered.
 */
export function stepBack({ input, doc, device, deps: { docs }, session, live, locale }: Run): boolean {
  const step = doc && device.scope.canEdit ? stepOf(input.text) : null;
  if (!step || !doc) return false;
  if (step === "elsewhere") {
    live.say(SAY.pickVersion(locale));
    return true;
  }
  const { way, times } = step;
  const at = session.messages.findIndex((m) => m.id === live.message.id);
  const last = session.messages.slice(0, at).findLast((m) => m.role === "assistant");
  const waiting = way === "undo" ? docs.changeSets(doc.id).find((set) => set.id === last?.changeSetId && set.changes.some((change) => change.status === "pending")) : undefined;
  if (waiting && times === 1) {
    const before = docs.withdraw(doc.id, waiting.id, device.id);
    live.say(SAY.withdrawn(locale));
    if (before) {
      // Shown under this answer: « undo that » once more takes that one back too.
      Object.assign(live.message, { docId: doc.id, changeSetId: before.id });
      live.note(SAY.waitsAgain(locale));
    }
    return true;
  }
  // « Shorter », and nothing was found to change, or the email was sent: going back would undo an older change without a word.
  const idle = last?.docId === doc.id && !last.changeSetId && last.createdAt > doc.createdAt && !device.scope.docId;
  if (idle && way === "undo" && times === 1) {
    live.say(SAY.nothingDone(locale));
    return true;
  }
  let done = 0;
  for (let { revision } = doc; done < (times === "all" ? MOST : times); done += 1) {
    const next = docs[way](doc.id, device.id).revision;
    if (next === revision) break;
    revision = next;
  }
  // « Redo it », and nothing was undone: it is to be written again.
  if (way === "redo" && !done) return false;
  if (waiting) docs.settle(doc.id, waiting.id, { reject: "all" }, device.id);
  live.say(done ? SAY[way](locale, String(done)) : waiting ? SAY.withdrawn(locale) : SAY.nothingBack(locale));
  if (done && times === "all" && way === "undo") live.note(SAY.farthest(locale));
  return true;
}
