import type { Limit } from "../types.js";
import { fold } from "./words.js";

const NUMBERS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twenty: 20, fifty: 50, hundred: 100,
  un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, sept: 7, huit: 8, neuf: 9, dix: 10, vingt: 20, cinquante: 50, cent: 100,
};
type Counted = Exclude<Limit["of"], "subject">;
const UNITS: ReadonlyArray<readonly [RegExp, Counted]> = [
  [/^(?:words?|mots?)$/, "words"],
  [/^(?:sentences?|phrases?)$/, "sentences"],
  [/^(?:bullets?|puces?|points?|steps?|etapes?)$/, "bullets"],
  [/^(?:paragraphs?|paragraphes?)$/, "paragraphs"],
];

const COUNT = new RegExp(
  String.raw`(?:\b(under|below|less than|fewer than|moins de|at most|no more than|up to|max(?:imum)?(?: of| de)?|au plus|pas plus de|maximum|at least|au moins|about|around|environ|in|into|en|as)\s+)?\b(\d{1,4}|${Object.keys(NUMBERS).join("|")})[ -](?:(?:short|clear|brief|simple|plain|courtes?|petites?|breves?|claires?|simples?)\s+)?(words?|mots?|sentences?|phrases?|bullets?|puces?|points?|steps?|etapes?|paragraphs?|paragraphes?)\b(\s+(?:at most|or less|or fewer|max(?:imum)?|au plus|au maximum|ou moins))?`,
  "g",
);

export function limitsOf(request: string): Limit[] {
  const text = fold(request);
  const found = new Map<Limit["of"], Limit>();
  for (const [, before = "", number = "", unit = "", after] of text.matchAll(COUNT)) {
    const of = UNITS.find(([pattern]) => pattern.test(unit))?.[1];
    const n = NUMBERS[number] ?? Number(number);
    if (!of || !n) continue;
    // « a sentence about the date » asks for one more sentence, not for a text of one sentence.
    if (n === 1 && !before && !after) continue;
    // « 5 percentage points », « 3 points of interest » are not a layout.
    if (/^points?$/.test(unit) && !/^(?:in|into|en|as)$/.test(before)) continue;
    if (/^(?:under|below|less than|fewer than|moins de)$/.test(before)) found.set(of, { of, max: Math.max(1, n - 1) });
    else if (/^(?:at least|au moins)$/.test(before)) found.set(of, { of, min: n });
    else if (/^(?:about|around|environ)$/.test(before)) found.set(of, { of, min: Math.floor(n * 0.85), max: Math.ceil(n * 1.15) });
    else if (before && !/^(?:in|into|en|as)$/.test(before)) found.set(of, { of, max: n });
    else if (after || of === "words") found.set(of, { of, max: n });
    else found.set(of, { of, min: n, max: n });
  }
  if (/\bsubject(?: line)?\b|\b(?:un|avec|with) objet\b|\bobjet du courriel\b/.test(text)) found.set("subject", { of: "subject" });
  return [...found.values()];
}

/** What stands between quotation marks is kept letter for letter. */
export const quotedIn = (request: string): string[] =>
  [...request.matchAll(/«\s*([^»]{2,80}?)\s*»|“([^”]{2,80})”|"([^"\n]{2,80})"/g)].map((m) => (m[1] ?? m[2] ?? m[3] ?? "").trim()).filter(Boolean);
