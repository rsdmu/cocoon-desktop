import type { Both, Lang, TaskInput, TaskKind } from "../types.js";
import { languagesOfTheWork, NAMES, OTHERS } from "./named.js";
import { fold, plain } from "./words.js";

/** The small words of each language, and those that people start a request with. */
export const SMALL_WORDS: Record<Lang, ReadonlySet<string>> = {
  fr: new Set(
    ("le la les un une des du de et est sont ce cet cette ces ca cela ceci mon ma mes votre vos notre nos tes ta te toi moi leur leurs sa ses au aux pour dans avec sans sur sous chez entre vers par mais donc comme depuis pendant avant apres que qui quoi quand comment combien pourquoi quel quelle quels quelles je tu il elle on nous vous ils elles se y pas ne ni plus moins tres trop aussi encore deja s'il " +
      "fais faites peux peut pouvez pourrais veux voudrais dois doit faut ont avoir etre ete ecris ecrivez redige redigez resume resumer explique expliquez donne donnez trouve trouvez montre dis dites propose prepare preparez ajoute ajoutez enleve retire remplace garde traduis traduisez corrige corrigez raccourcis raccourcir reponds repondez cree mets mettez courriel lettre texte phrase phrases mots merci bonjour svp diapositives feuille tableau").split(" "),
  ),
  en: new Set(
    ("the a an and is are was were be been this that these those there my your our their his her its me him them us to for in into with without on at by from about before after between what who whom when where why which how i you he she we they it not no more less too very also just only or but if so of " +
      "do does did make makes can could should would will must have has had need want give tell find show explain compare please write draft rewrite summarize summarise email letter thanks thank hello add remove replace keep translate fix check shorten shorter reply answer sort slides sheet text sentence sentences words list").split(" "),
  ),
};

/** The language of a short text; the fallback when its words do not say. */
export function languageOf(text: string, fallback: Lang): Lang {
  let fr = (text.match(/[éèêëàâùûçœîïô]/gi) ?? []).length;
  let en = 0;
  for (const word of fold(text).match(/[a-z]+/g) ?? []) {
    if (SMALL_WORDS.fr.has(word)) fr += 1;
    if (SMALL_WORDS.en.has(word)) en += 1;
  }
  return fr === en ? fallback : fr > en ? "fr" : "en";
}

const set = (list: string): string[] => list.split(" ");
/** What `SMALL_WORDS` leaves out, since another use of the list has no need of it: single letters come from « l’eau », « d’un ». */
const OURS: Record<Lang, ReadonlySet<string>> = {
  fr: new Set([...SMALL_WORDS.fr, ...set("en a d l s n qu c j m t si ou son cette comme tous tout toute toutes sera seront peu bien meme selon afin lors dont")]),
  en: new Set([...SMALL_WORDS.en, ...set("as or has any all each per up out am s ll re")]),
};
/** The small words of the languages that people here are the most likely to have a text in, without their accents. */
const THEIRS: ReadonlyArray<ReadonlySet<string>> = [
  "el la los las un una de del que y en es por con para se su sus lo le no al como mas pero muy este esta estos estas hay son fue ser si nos te mi tu ya o cuando donde a",
  "o a os as um uma de do da dos das que e em no na nos nas por com para se seu sua nao ao aos como mais mas muito este esta foi ser sao voce isso quando pelo pela",
  "il lo la i gli le un una di del della dei delle che e in per con non si su al alla nel nella come piu ma questo questa sono anche ci da dal dalla l d c",
  "der die das und ist in zu den dem ein eine einen einer von mit auf fur nicht sich es im am wir sie ich ihr ihre wird werden bei nach um aus oder auch als bitte",
  "de het een en van is in op te dat voor met niet aan zijn om ook als bij of wij we u uw er naar wordt",
  "la a an yo ak nan pou li se ki nou ou m pa te ap gen sou yon sa le tout",
  "w i z na do nie sie jest o za po od to jak dla ze przez oraz prosze sa",
  "si in de la cu pe un o nu este din pentru sa ca mai sunt va ale care",
  "ang ng sa na at mga ay ko mo ako ikaw siya ito po hindi para kung may",
].map((list) => new Set(set(list)));

const share = (all: string[], known: ReadonlySet<string>): number => all.filter((word) => known.has(word)).length / all.length;

/**
 * Whether a text is in neither French nor English. The languages are weighed against each other: French shares half of
 * its small words with Spanish or Italian, so that few words of its own say nothing. In doubt, the text is ours.
 */
export function isElsewhere(text: string): boolean {
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  const latin = text.match(/\p{Script=Latin}/gu)?.length ?? 0;
  if (letters > 4 && latin * 2 < letters) return true;
  // Letters that neither of ours has, Vietnamese or Turkish: more of them than a name or two would bring.
  const strange = text.normalize("NFC").match(/(?![a-zàâäçéèêëîïôöùûüÿœæ])\p{Script=Latin}/giu)?.length ?? 0;
  if (strange > 5 && strange > letters * 0.04) return true;
  const all = fold(text).match(/[a-z]+/g) ?? [];
  if (all.length < 5) return false;
  const ours = Math.max(share(all, OURS.fr), share(all, OURS.en));
  const theirs = Math.max(...THEIRS.map((known) => share(all, known)));
  // Two small words tell in a line or two, when ours has not half as many.
  if (theirs > 0.12 && theirs > ours * (theirs * all.length > 2.5 ? 1.15 : 1.99) && theirs * all.length > 1.5) return true;
  // A language that is not above: whole sentences, and hardly one small word of ours. A list has none either.
  return all.length > 20 && ours < 0.06 && all.length / text.split("\n").filter((line) => line.trim()).length > 6;
}

export type Abroad = Both & { rare: boolean; alone: boolean };

const TO_EN = /\b(?:in|into|to|an?|short|brief) (?:(?:casual|short|formal|simple|plain|canadian) ){0,2}english\b|\ben anglais\b|\bvers l'anglais\b|\benglish[- ]speaking\b|\banglophones?\b|\benglish (?:version|translation|bulletin|email|letter|report|summary|note)\b/;
const TO_FR = /\b(?:in|into|to|an?|short|brief) (?:(?:casual|short|formal|simple|plain|quebec|canadian) ){0,2}french\b|\ben francais\b|\bvers le francais\b|\bfrench[- ]speaking\b|\bfrancophones?\b|\bfrench (?:version|translation|bulletin|email|letter|report|summary|note)\b/;
export function askedLanguage(request: string): Lang | null {
  const text = languagesOfTheWork(request);
  const en = text.search(TO_EN);
  const fr = text.search(TO_FR);
  if (en < 0 && fr < 0) return null;
  if (en < 0) return "fr";
  if (fr < 0) return "en";
  // « from English into French », « du français en anglais »: the last one named is the goal.
  return en > fr ? "en" : "fr";
}

const FIRST = "(?:(?:english|french|anglais|francais)(?:,| and| or| et| ou) (?:(?:in|into|en) )?)?";
/** « to Spanish clients » says who reads, not the language: in English the name ends its clause. */
const ENDS = "(?= *(?:$|[^a-z ]|(?:and|or|for|to|about|on|at|by|as|if|so|then|please|but|because|since|when|before|after|today|tomorrow|tonight|he|she|we|they|i|with|from|that|the|this|my|an?|now|too|also|only|instead|say\\w*|tell\\w*|ask\\w*|invit\\w*|thank\\w*)\\b))";
const TO_OTHER = new RegExp(`\\b(?:in|into|to) (?:(?:casual|short|formal|simple|plain|mexican|brazilian|haitian) )?${FIRST}${NAMES}\\b${ENDS}|\\b(?:en|vers l[e']) ?${FIRST}${NAMES}\\b`, "g");

/** « In Spanish and English ». */
const AS_WELL = new RegExp(`${NAMES}(?: *[,&/]| (?:and|or|et|ou)) *(?:(?:in|en) )?(?:english|french|anglais|francais)\\b`);
/** « Spanish please », « a Spanish version »: no « in » is needed. */
const ALONE = new RegExp(`^(?:now |and |the same in )*${NAMES}(?: version| translation)?(?: please| svp| s'il (?:te|vous) plait)?[ .!?]*$|\\ban? ${NAMES} (?:version|translation)\\b`);

/** The language the work is wanted in, when it is neither English nor French. `alone`: neither of these is named as well. */
export function otherLanguage(request: string): Abroad | null {
  const text = languagesOfTheWork(request);
  const last = [...text.matchAll(TO_OTHER)].at(-1);
  // « Translate the note in Spanish into English »: the last one named is the goal.
  if (last && !AS_WELL.test(text) && last.index < Math.max(text.search(TO_EN), text.search(TO_FR))) return null;
  const found = last ?? plain(text).match(ALONE);
  const name = found?.[1] ?? found?.[2];
  const language = name && OTHERS.find(({ en, fr }) => fold(en) === name || fold(fr) === name);
  return language ? { ...language, alone: !TO_EN.test(text) && !TO_FR.test(text) && !AS_WELL.test(text) } : null;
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
  if (kind === "translate") return isElsewhere(text) ? request : languageOf(text, request) === "en" ? "fr" : "en";
  // A text to change stays in its own language, whatever the language of the order.
  if (STAYS.has(kind) || input.target) return languageOf(text, request);
  return request;
}
