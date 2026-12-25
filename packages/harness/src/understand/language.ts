import type { Lang, TaskInput, TaskKind } from "../types.js";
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

const OTHERS = "spanish|portuguese|italian|german|dutch|swedish|polish|russian|ukrainian|romanian|greek|turkish|arabic|persian|farsi|hebrew|hindi|urdu|punjabi|tamil|tagalog|vietnamese|chinese|mandarin|cantonese|japanese|korean|creole|espagnol|portugais|italien|allemand|neerlandais|suedois|polonais|russe|ukrainien|roumain|grec|turc|arabe|persan|hebreu|ourdou|pendjabi|tamoul|vietnamien|chinois|cantonais|japonais|coreen";
const FIRST = "(?:(?:english|french|anglais|francais)(?:,| and| or| et| ou) (?:(?:in|into|en) )?)?";
/** « to Spanish clients » says who reads, not the language: in English the name ends its clause. */
const ENDS = "(?= *(?:$|[^a-z ]|(?:and|or|for|so|then|please|but|with|from|the|this|my|an?)\\b))";
const TO_OTHER = new RegExp(`\\b(?:in|into|to) (?:(?:casual|short|formal|simple|plain|mexican) )?${FIRST}(?:${OTHERS})\\b${ENDS}|\\b(?:en|vers l[e']) ?${FIRST}(?:${OTHERS})\\b`, "g");

/** The work is wanted in a language that is neither English nor French. Nothing here can check one. */
export function asksOtherLanguage(request: string): boolean {
  const text = fold(request).replace(ABOUT_A_PART, " ");
  const at = [...text.matchAll(TO_OTHER)].at(-1)?.index ?? -1;
  // « Translate the note in Spanish into English »: the last one named is the goal.
  return at >= 0 && at >= Math.max(text.search(TO_EN), text.search(TO_FR));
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
