import { signedAs, signerOf, type Settings } from "@cocoon/shared";
import { fold } from "../engine/language.js";

/** A signature and a word to use have a place of their own in the settings, « Writing »: they are kept there, and only there. `name`: the organization; only what was kept before a name went under the letters. */
export type Writing = { place: "name" | "signature"; value: string } | { place: "word"; use: string; insteadOf: string };

const NAME = "(\\p{Lu}[\\p{L}'’.-]*(?: (?:de |de la |du |des |van |von |le |la )?\\p{Lu}[\\p{L}'’.-]*){0,4})";
const named = (how: string): RegExp => new RegExp(`^(?:${how}) ?[«“"]? ?${NAME} ?[»”"]?$`, "u");
const NAMED = named("[Mm]y (?:full )?name is|[Jj]e m['’]appelle|[Mm]on nom(?: complet)? est");
const SIGNS = named(
  "I(?: always)? sign(?: (?:my (?:letters|e-?mails|messages) )?(?:as|with))?|(?:[Aa]lways )?[Ss]ign (?:(?:my (?:letters|e-?mails|messages)|them|as|with|it)(?: as| with)? )?" +
    "|[Jj]e signe(?: toujours)?(?: (?:mes (?:lettres|courriels|messages)))?|(?:[Tt]oujours )?[Ss]igne[rz]? (?:(?:mes (?:lettres|courriels|messages)|toujours) )?",
);
const SIGNED = /^(?:my (?:e-?mail )?signature is|ma signature est)\s*:?\s*[«“"]?\s*(.{2,300}?)\s*[»”"]?$/iu;
/** « Always sign “The night team” »: words in quotes are what stands under a letter, as they are. */
const SIGN_SO = /^(?:(?:please |i |we |je |on |nous )?(?:always |toujours )?(?:sign(?: off)?|signe[rzs]?|signons)(?: always| toujours)?(?: (?:my|our|all|the|mes|nos|les) (?:letters|e-?mails|messages|lettres|courriels))?(?: as| with| by| avec| par)?)\s*:?\s*[«“"]\s*([^«»“”"]{2,300}?)\s*[»”"]$/iu;

const SAY = "(?:(?:from now on|henceforth|a partir de maintenant|dorenavant|desormais|a l'avenir),? )?(?:(?:i|we|je|on|nous) )?(?:(?:always|never|toujours|il faut) )*(?:(?:to )?(?:use|say|write|put|call (?:it|them)|dire|dis|dites|disons|dit|ecri[a-z]+|utilis[a-z]+|emploi[a-z]+|employ[a-z]+|mets|mettez)(?: always| toujours| the word| le mot)?)? ?";
const NOT = "(?:not|never|and not|and never|instead of|rather than|pas|jamais|non|et non|et pas|et jamais|au lieu de|plutot que)";
const QUOTED = "[«“\"]\\s*([^«»“”\"]{1,60}?)\\s*[»”\"]";
const WORD = "((?:[\\p{L}\\d'’-]+ ){0,2}[\\p{L}\\d'’-]+)";
const inQuotes = new RegExp(`^${SAY}${QUOTED},? ${NOT} (?:the word |le mot |de )?${QUOTED}$`, "u");
/** Without quotes, the verb says that these are words: « I work on Tuesdays, not Thursdays » is about days. */
const VERB = /^(?:(?:i|we|je|on|nous) )?(?:(?:always|toujours|il faut) )?(?:to )?(?:use|say|write|dire|dis|dites|disons|dit|ecri[a-z]+|utilis[a-z]+|emploi[a-z]+|employ[a-z]+)\b/;
const inWords = new RegExp(`^${SAY}(?:the word |le mot )?${WORD},? ${NOT} ${WORD}$`, "u");

/** The setting that this line fills; null when it is a line of the memory. `now`: the signature of today; « unsure » when nobody can tell which of its words are the name. */
export function writingIn(line: string, now: string): Writing | "unsure" | null {
  const signature = (SIGN_SO.exec(line) ?? SIGNED.exec(line))?.[1];
  if (signature) return { place: "signature", value: signature };
  const signs = SIGNS.exec(line)?.[1]?.replace(/\.$/, "");
  if (signs) {
    const value = signedAs(now, signs);
    return value === null ? "unsure" : { place: "signature", value };
  }
  const name = NAMED.exec(line)?.[1]?.replace(/\.$/, "");
  // « My name is Ana », when the letters are signed « The night team »: a fact, and the letters stay as they are.
  if (name && (!now.trim() || signerOf(now) === name)) return { place: "signature", value: now.trim() ? now : name };
  const said = fold(line);
  const found = said.length === line.length ? (inQuotes.exec(said) ?? (VERB.test(said) ? inWords.exec(said) : null)) : null;
  if (!found) return null;
  // The words themselves are taken as they were written, with their capitals and accents.
  const [use, insteadOf] = [found[1]!, found[2]!];
  const at = said.indexOf(use, said.length - found[0].length);
  const from = said.lastIndexOf(insteadOf);
  return { place: "word", use: line.slice(at, at + use.length), insteadOf: line.slice(from, from + insteadOf.length) };
}

type Kept = Pick<Settings, "letterhead" | "terminology">;
/** What was there before, to give it back. */
export interface Before {
  id: string;
  writing: Writing;
  /** The former name or signature, or the pairs of words that this one took the place of. */
  former: string | Settings["terminology"];
}

export function fill({ letterhead, terminology }: Kept, writing: Writing): { patch: Partial<Settings>; former: Before["former"] } {
  if (writing.place !== "word") return { patch: { letterhead: { ...letterhead, [writing.place]: writing.value } }, former: letterhead[writing.place] };
  const { use, insteadOf } = writing;
  // « Client, not customer », then « customer, not client »: the last one is right.
  const against = (one: Settings["terminology"][number]): boolean => fold(one.insteadOf) === fold(insteadOf) || (fold(one.use) === fold(insteadOf) && fold(one.insteadOf) === fold(use));
  return { patch: { terminology: [{ use, insteadOf }, ...terminology.filter((one) => !against(one))] }, former: terminology.filter(against) };
}

export const isFilled = ({ letterhead, terminology }: Kept, writing: Writing): boolean =>
  writing.place === "word" ? terminology.some(({ use, insteadOf }) => use === writing.use && insteadOf === writing.insteadOf) : letterhead[writing.place] === writing.value;

/** « My signature », « that I use client, not customer »: is it there? */
export function standsIn(now: Kept, said: string): boolean {
  const own = said.replace(/^(?:that |que |qu['’])/i, "");
  if (/^(?:my|ma|mon) (?:full )?(?:signature|name|nom)(?: complet)?$/.test(fold(own))) return now.letterhead.signature.trim() !== "";
  const writing = writingIn(own, now.letterhead.signature);
  return writing !== null && writing !== "unsure" && isFilled(now, writing);
}

/** Null when the person has changed it since: theirs stays. */
export function giveBack({ letterhead, terminology }: Kept, { writing, former }: Before): Partial<Settings> | null {
  if (writing.place !== "word") return letterhead[writing.place] === writing.value && typeof former === "string" ? { letterhead: { ...letterhead, [writing.place]: former } } : null;
  const rest = terminology.filter(({ use, insteadOf }) => use !== writing.use || insteadOf !== writing.insteadOf);
  return rest.length < terminology.length && typeof former !== "string" ? { terminology: [...former, ...rest] } : null;
}
