import type { Lang } from "../types.js";
import { languageOf } from "../understand/language.js";
import { fold } from "../understand/words.js";

/**
 * What stands under the last words of an email. A small model goes on after them: a blank to sign in, a
 * made-up name, the order again, remarks on what it was asked, the email a second time. Those go. All the
 * rest stays: what is left too much is seen and deleted, what is missing may be sent.
 */

export const LAST = "best(?: regards| wishes)?|(?:kind|warm|warmest) regards|regards|(?:yours )?sincerely|yours (?:truly|faithfully)|(?:bien |tres )?cordialement|bien a vous|salutations(?: distinguees)?";
/** Words that stand alone on their line only at the end of a message. « Thank you, » does with its comma. */
const ENDS = new RegExp(`^(?:(?:${LAST})[ ,.!]*|(?:thanks|thank you|merci) *, *)$`);
/** « Veuillez agréer, Madame, mes salutations distinguées. » */
const IN_FULL = "(?:veuillez|recevez|agreez|je vous prie|nous vous prions)\\b.*\\b(?:salutations|sentiments|consideration)\\b.*";
/** « Au plaisir de vous voir cet été, », « Looking forward to Sunday, »: the comma tells that a name follows. */
const TO_COME = "(?:au plaisir|dans l'attente|en attendant|en vous remerciant|looking forward|hoping|thanking you)\\b[^.!?]{0,60},";
export const isClosing = (line: string): boolean => new RegExp(`^(?:${LAST}|thanks|thank you|merci|au plaisir|${TO_COME}|${IN_FULL})[ ,.!]*$`).test(plain(line).replace(/’/g, "'"));
const GREETS = /^(?:hello|hi|hey|dear|good (?:morning|afternoon|evening)|to whom|bonjour|bonsoir|salut|chere?s?|madame|monsieur|mesdames|messieurs)\b[^.!?]{0,60}$/;
/** « Dear members of the board, » alone on its line. */
export const isGreeting = (line: string): boolean => /[,:]\s*$/.test(line) && GREETS.test(plain(line));
/** The words of the order, copied in front of the part they ask for. */
const LABEL = /^[ *_]*(?:closing|greeting|salutation|formule de fin)[ \u00a0*_]*:[ *_]*\n*/gim;
/** « **Remarks:** », « Note on the request: … », « Added line: »: about the work, not for the reader. */
const REMARK = /^(?:remark|remarque|note|precision|correction|revis|added|ajout|explanation|explication|proposed|clarification|comment|here is|voici)/;
const OF_THE_WORK = /\b(?:consignes?|instructions?|requests?|requested|demandee?s?|demande|source|donnees|data)\b/;
/** More than one email was asked for: a number of them, two versions, « one formal, one casual », « then in French ». */
const SEVERAL = new RegExp(
  [
    String.raw`\b(?:both|two|deux|several|plusieurs|versions?|options?|choices?|choix)\b`,
    String.raw`\b(?:three|four|five|six|\d|trois|quatre|cinq|des|some|a few|quelques) (?:[\w-]+ ){0,2}(?:emails|e-mails|messages|reminders|replies|notes|drafts|courriels|rappels|reponses|mots|brouillons)\b`,
    String.raw`\b(?:one|une?)\b[^.]*,(?: and| et)? (?:one|(?:the |an)other|une?|l'autre)\b`,
    String.raw`\b(?:puis|et|and|then) (?:in|en|into) (?:english|french|anglais|francais)\b`,
  ].join("|"),
);
const REACHES = /\d{3}[ .-]?\d{4}\b|@|\bwww\.|https?:/;

const NAME_WORD = /^(?:\p{Lu}[\p{L}'’.-]*|de|du|des|la|le|les|of|the|and|et|&)$/u;

/** A name and nothing else: a few words with a capital, no figure, no end of sentence. */
function isName(line: string): boolean {
  const words = line.replace(/[*_]/g, "").replace(/,\s*$/, "").trim().split(/[\s,]+/);
  return words.length <= 6 && !/[.!?:;]\s*$/.test(line) && words.every((w) => NAME_WORD.test(w)) && /^\p{Lu}/u.test(words[0]!);
}

const plain = (line: string): string => fold(line).replace(/^[\s>*_#-]+|[\s*_]+$/g, "");
const bare = (text: string): string => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;

/** Whether a part of this line stands in the person's words or their notes, word for word. */
const isKnown = (line: string, given: string): boolean => line.split(",").some((part) => bare(part).trim() !== "" && bare(given).includes(bare(part)));

/** « [Your name] », « **[Signature / Service]** »: the person signs by themselves. « [to confirm] » stays. */
const isBlank = (line: string): boolean => /^[\s*_(]*\[(?!to confirm|à confirmer)[^\]]{2,60}\][\s*_).]*$/i.test(line);

/** The order given back as a line of the email: its first words, or « Regards, » again with any of its sentences. */
function isOrder(line: string, request: string, again: boolean): boolean {
  const words = bare(line).trim().split(" ");
  const start = ` ${words.slice(0, 8).join(" ")} `;
  return words.length >= 5 && !REACHES.test(line) && (again ? bare(request).includes(start) : bare(request).startsWith(start));
}

function isRemark(line: string, ruled: boolean): boolean {
  const said = plain(line);
  if (REACHES.test(line)) return false;
  return (REMARK.test(said) && /:/.test(said) && (/:\W*$/.test(said) || OF_THE_WORK.test(said))) || (ruled && OF_THE_WORK.test(said));
}

/** Takes a blank, « Cocoon » or a made-up name off the end. A sentence is never taken off. */
function unnamed(text: string, given: string): string {
  const all = text.replace(/,[ \t]*Cocoon[.*_ \t]*$/, (found) => (isKnown("Cocoon", given) ? found : ",")).split("\n");
  const closing = all.findLastIndex((line, i) => i >= all.length - 5 && isClosing(line));
  let end = all.length;
  while (end > 0) {
    const line = all[end - 1]!;
    const own = isBlank(line) || /^[\s*_]*cocoon[\s*_.]*$/i.test(line);
    if (line.trim() && (isKnown(line, given) || isClosing(line) || !(own || (closing >= 0 && end - 1 > closing && isName(line))))) break;
    end -= 1;
  }
  return all.slice(0, end).join("\n").trimEnd();
}

/** Without what only led to the part that went: a rule, « Subject: … ». */
function trimmed(lines: string[]): string[] {
  return lines.slice(0, 1 + lines.findLastIndex((line) => /[\p{L}\p{N}]/u.test(line) && !/^(?:subject|objet) *:/.test(plain(line))));
}

/** Reads on from the first line of last words, and keeps what is not known to be bad. */
function under(lines: string[], request: string, given: string): string[] {
  const first = lines.findIndex((line) => ENDS.test(plain(line)));
  if (first < 0) return lines;
  const kept = lines.slice(0, first + 1);
  const before = lines.slice(0, first);
  /** Another email: in the other language, to somebody else, or one of two that were asked for. */
  const isOther = (at: number): boolean => {
    const greeted = bare(before.find((line) => GREETS.test(plain(line))) ?? "");
    const whom = bare(lines[at]!).trim().split(" ").slice(1);
    const language = (some: string[]): Lang => languageOf(some.join("\n"), "en");
    return language(lines.slice(at)) !== language(before) || SEVERAL.test(fold(request)) || whom.some((word) => !greeted.includes(` ${word} `) && bare(request).includes(` ${word} `));
  };
  let closing: string | null = plain(lines[first]!);
  let [near, ruled, remarks] = [0, false, false];
  for (const [i, line] of lines.entries()) {
    if (i <= first) continue;
    const said = plain(line);
    if (closing !== null && GREETS.test(said)) {
      if (!isOther(i)) return trimmed(kept);
      closing = null;
      remarks = false;
    } else if (remarks) continue;
    if (ENDS.test(said)) {
      if (said !== closing) kept.push(line);
      [closing, near, ruled] = [said, 0, false];
      continue;
    }
    if (closing === null || !line.trim()) {
      kept.push(line);
      continue;
    }
    near += 1;
    if (/^\W+$/.test(line)) ruled = true;
    else if (isRemark(line, ruled)) {
      remarks = true;
      continue;
    }
    // « Cordialement, » once more, and the order behind it.
    const once = said.startsWith(closing) ? line.slice(line.toLowerCase().indexOf(",") + 1) : line;
    const again = once !== line;
    if (isBlank(once) || isOrder(once, request, again) || (again && !REACHES.test(once) && !isKnown(once, given)) || (near <= 3 && isName(once) && !isKnown(once, given))) continue;
    kept.push(again ? once.trim() : line);
  }
  return trimmed(kept);
}

export const ended = (body: string, request: string, given: string): string =>
  unnamed(under(body.replace(LABEL, "").trimEnd().split("\n"), request, given).join("\n"), given);
