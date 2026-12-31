import { blockText, type Block } from "@cocoon/shared";
import { isClosing, isGreeting } from "@cocoon/harness";
import { fold } from "./language.js";

/** Where a letter ends: its last words and what stands under them. What is added goes above. */

const WHEN = "(?:soon|later|then|there|around|tomorrow|tonight|next \\w+|(?:on )?\\w+day|at the \\w+)";
/** « Bye », « See you Sunday! », « À bientôt », « Amitiés »: alone on the line, and only at the end of a letter. */
const FRIENDLY = new RegExp(`^(?:${[
  `(?:good)?bye(?: for now|[ -]bye)?|see you(?: ${WHEN})?|talk (?:to you )?soon|speak soon|take care|cheers|hugs|xo+|x+|(?:(?:lots of|with|much) )?love|yours|all the best|warmly|ciao|until then`,
  "have a (?:good|nice|great|lovely) (?:one|day|week|weekend|evening|time)|many thanks|thanks (?:again|so much|a lot|in advance)|thank you (?:again|so much|very much|in advance)",
  "a (?:bientot|plus(?: tard)?|tout a l'heure|tantot|demain|ce soir|la prochaine|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)|au revoir|(?:toutes )?(?:mes |nos )?amities|amicalement|(?:grosses )?bises|bisous|(?:je )?t'embrasse|affectueusement|tendrement|chaleureusement",
  "bonne (?:journee|soiree|semaine|fin de semaine)|bon week-end|merci (?:encore|beaucoup|d'avance|mille fois)|mille mercis",
].join("|")})[ ,.!]*$`);
const isLast = (line: string): boolean => isClosing(line) || FRIENDLY.test(fold(line).replace(/’/g, "'").replace(/^[\s*_–—-]+|[\s*_]+$/g, ""));

const WORD = "\\p{Lu}[\\p{L}'’.-]*";
const PERSON = `${WORD}(?: (?:de la |de |du |des |la |le |van |von )?${WORD}){0,3}`;
/** « Alex », « — Ana Roy », « Ana et Ben »: who signs, and nothing else. */
const ONLY_NAMES = new RegExp(`^[-–—* ]*${PERSON}(?:(?:, | and | et | & )${PERSON}){0,3}[,*]*$`, "u");
/** What stands under the last words: a name, a title, a phone number. A sentence does not. */
const isUnder = (line: string): boolean => line.trim().length <= 60 && !/[!?:;…]\s*$|\p{L}{3}\.\s*$/u.test(line);

const PS = /^\W*p\.? ?-?s\b/i;
/** « your friend from the choir, », « Hope to see you there! »: right above a name, it belongs to it, whatever its words. */
const leadsToName = (line: string): boolean => /[,!]\s*$/.test(line) && line.trim().split(/\s+/).length <= 6;
/** « The party is held in / Gatineau » is one sentence: a name is alone when the line above it is ended. */
const isEnded = (line: string): boolean => /[.!?…,)»”"]\s*$/.test(line);

/**
 * The first line of the signature, or -1. Friendly last words count with short lines under them, and none but those: « Bye » in
 * the middle of a letter is no end. A name alone counts when the letter greets somebody, and when no other name stands above it, as in a list.
 */
export function signatureAt(lines: string[]): number {
  const greeted = lines.slice(0, 3).findIndex((line) => isGreeting(`${line.trim().replace(/[\s!.,:]+$/, "")},`));
  const filled = lines.flatMap((line, i) => (line.trim() ? [i] : []));
  const ps = filled.findIndex((i) => i > greeted && PS.test(lines[i]!));
  const own = ps > 0 ? filled.slice(0, ps) : filled;
  const end = own.at(-1) ?? -1;
  let at = -1;
  for (const i of own.slice(-5).reverse()) {
    if (i <= Math.max(0, greeted)) break;
    if (isLast(lines[i]!)) at = i;
    // « Hello Sam, » under them starts another letter.
    else if (at >= 0 || !isUnder(lines[i]!) || isGreeting(lines[i]!)) break;
  }
  if (at >= 0) return greeted >= 0 || at < end ? at : -1;
  const over = own.filter((i) => i > greeted && i < end);
  const above = lines[over.at(-1) ?? -1] ?? "";
  if (greeted < 0 || !ONLY_NAMES.test(lines[end]?.trim() ?? "") || !isEnded(above) || ONLY_NAMES.test(above.trim())) return -1;
  at = end;
  // One line at least is the letter itself.
  while (over.length > 1 && leadsToName(lines[over.at(-1)!]!)) at = over.pop()!;
  return at;
}

/** The same in the blocks of a letter; « Bye,\nAlex » may be one of them. A list is never a signature. */
export function signatureOf(blocks: Block[]): number {
  const own = blocks.map((block) => (block.type === "paragraph" ? blockText(block).split("\n") : ["."]));
  const first = own.map((_, i) => own.slice(0, i).reduce((n, lines) => n + lines.length, 0));
  // Only a whole paragraph can be the end: « … at noon.\nAlex » is put right inside of it.
  return first.indexOf(signatureAt(own.flat()));
}
