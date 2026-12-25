import type { Both, Lang, TaskInput, TaskKind } from "../types.js";
import { fold } from "./words.js";

const FR = new Set("le la les un une des du de et est sont ce cette ces mon ma mes votre vos notre nos au aux pour dans avec sur que qui quoi quand comment je tu il elle nous vous ils elles pas ne plus fais faites peux courriel ecris redige traduis".split(" "));
const EN = new Set("the a an and is are this that these those my your our to for in with on what who when how why i you he she we they not more do does make can could please write draft of it".split(" "));

/** The language of a short text; the fallback when its words do not say. */
export function languageOf(text: string, fallback: Lang): Lang {
  let fr = (text.match(/[éèêàùçœ]/gi) ?? []).length;
  let en = 0;
  for (const word of fold(text).match(/[a-z]+/g) ?? []) {
    if (FR.has(word)) fr += 1;
    if (EN.has(word)) en += 1;
  }
  return fr === en ? fallback : fr > en ? "fr" : "en";
}

const TO_EN = /\b(?:in|into|to|an?|short|brief) (?:(?:casual|short|formal|simple|plain|canadian) ){0,2}english\b|\ben anglais\b|\bvers l'anglais\b|\benglish[- ]speaking\b|\banglophones?\b|\benglish (?:version|translation|bulletin|email|letter|report|summary|note)\b/;
const TO_FR = /\b(?:in|into|to|an?|short|brief) (?:(?:casual|short|formal|simple|plain|quebec|canadian) ){0,2}french\b|\ben francais\b|\bvers le francais\b|\bfrench[- ]speaking\b|\bfrancophones?\b|\bfrench (?:version|translation|bulletin|email|letter|report|summary|note)\b/;
/** « Retain the trail name in French » is about one name, not about the answer. */
const ABOUT_A_PART = /\b(?:keep|retain|leave|garde\w*|conserve\w*|laisse\w*)\b[^.!?\n]*/g;

export function askedLanguage(request: string): Lang | null {
  const text = fold(request).replace(ABOUT_A_PART, " ");
  const en = text.search(TO_EN);
  const fr = text.search(TO_FR);
  if (en < 0 && fr < 0) return null;
  if (en < 0) return "fr";
  if (fr < 0) return "en";
  // « from English into French », « du français en anglais »: the last one named is the goal.
  return en > fr ? "en" : "fr";
}

/** Every other language a person may name, in English and in French. */
const OTHERS: Both[] = "Spanish espagnol, Portuguese portugais, Italian italien, German allemand, Dutch néerlandais, Swedish suédois, Polish polonais, Russian russe, Ukrainian ukrainien, Romanian roumain, Greek grec, Turkish turc, Arabic arabe, Persian persan, Farsi farsi, Hebrew hébreu, Hindi hindi, Urdu ourdou, Punjabi pendjabi, Tamil tamoul, Tagalog tagalog, Vietnamese vietnamien, Chinese chinois, Mandarin mandarin, Cantonese cantonais, Japanese japonais, Korean coréen, Creole créole"
  .split(", ").map((pair) => pair.split(" ")).map(([en, fr]) => ({ en: en!, fr: fr! }));
const NAMES = `(${OTHERS.flatMap(({ en, fr }) => [fold(en), fold(fr)]).join("|")})`;
const FIRST = "(?:(?:english|french|anglais|francais)(?:,| and| or| et| ou) (?:(?:in|into|en) )?)?";
/** « to Spanish clients » says who reads, not the language: in English the name ends its clause. */
const ENDS = "(?= *(?:$|[^a-z ]|(?:and|or|for|to|about|on|at|by|as|if|so|then|please|but|with|from|that|the|this|my|an?|now|too|also|only|instead|say\\w*|tell\\w*|ask\\w*|invit\\w*|thank\\w*)\\b))";
const TO_OTHER = new RegExp(`\\b(?:in|into|to) (?:(?:casual|short|formal|simple|plain|mexican|brazilian|haitian) )?${FIRST}${NAMES}\\b${ENDS}|\\b(?:en|vers l[e']) ?${FIRST}${NAMES}\\b`, "g");

/** « Is the letter in Spanish? », « the notice is in Spanish »: how a text is, not what is wanted. */
const IS_IN = new RegExp(`(?:^(?:is|are|was|were) [^.!?]*?|\\b(?:is|are|was|were|est|sont|etait) (?:(?:not|only|also|all|written|pas|aussi|ecrite?s?|redigee?s?) )*)\\b(?:in|en) ${NAMES}\\b`, "g");

/** The language the work is wanted in, when it is neither English nor French. `alone`: neither of these is named as well. */
export function otherLanguage(request: string): (Both & { alone: boolean }) | null {
  const text = fold(request).trim().replace(ABOUT_A_PART, " ").replace(IS_IN, " ");
  const last = [...text.matchAll(TO_OTHER)].at(-1);
  // « Translate the note in Spanish into English »: the last one named is the goal.
  if (!last || last.index < Math.max(text.search(TO_EN), text.search(TO_FR))) return null;
  const name = last[1] ?? last[2]!;
  return { ...OTHERS.find(({ en, fr }) => fold(en) === name || fold(fr) === name)!, alone: !/\b(?:english|french|anglais|francais)\b/.test(text) };
}

export function textOfInput(input: TaskInput): string {
  if (input.target) return input.target.blocks.map((block) => block.text).join("\n");
  return input.sources
    .map((source) => {
      switch (source.kind) {
        case "text":
          return source.paragraphs.join("\n");
        case "pages":
          return source.pages.join("\n");
        case "mail":
          return source.turns.map((turn) => turn.text).join("\n");
        case "slides":
          return source.slides.map((slide) => `${slide.title ?? ""}\n${slide.body}`).join("\n");
        case "sheet":
          return source.sheets.map((sheet) => sheet.rows.map((row) => row.join(" ")).join("\n")).join("\n");
      }
    })
    .join("\n");
}

const STAYS: ReadonlySet<TaskKind> = new Set(["rewrite", "shorten", "simplify", "correct"]);

export function outputLanguage(input: TaskInput, kind: TaskKind): Lang {
  const asked = askedLanguage(input.request);
  if (asked) return asked;
  const request = languageOf(input.request, input.ui);
  const text = textOfInput(input);
  if (kind === "translate") return languageOf(text, request) === "en" ? "fr" : "en";
  // A text to change stays in its own language, whatever the language of the order.
  if (STAYS.has(kind) || input.target) return languageOf(text, request);
  return request;
}
