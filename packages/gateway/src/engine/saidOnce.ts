import { blockText, type Block, type TextRun } from "@cocoon/shared";
import { fold, keywords, words } from "./language.js";
import { replaceRange, stripMarks } from "./markdown.js";
import type { Edit } from "./sheets.js";

/**
 * « Mention the snow suits too »: asked for the new words alone, a model may write the sentence of the letter again with
 * the snow suits in it. That sentence takes the place of the old one: beside it, the letter would say the same thing
 * twice, once without the change.
 */

interface Sentence { text: string; start: number; end: number }
/** Where the old words stand, and the new ones. */
interface Swap { block: Extract<Block, { runs: TextRun[] }>; start: number; end: number; text: string }

const BETWEEN = /\n+|(?<=[.!?…][»"”)]*)\s+(?=[\p{Lu}\d«“"(])/gu;
function sentencesOf(text: string): Sentence[] {
  const gaps = [...text.matchAll(BETWEEN)];
  return [0, ...gaps.map(({ 0: gap, index }) => index + gap.length)]
    .map((start, i) => ({ start, end: gaps[i]?.index ?? text.length }))
    .map(({ start, end }) => ({ start, end, text: text.slice(start, end) }))
    .filter(({ text }) => words(text).length > 0);
}

const LABEL = /^[^:.!?]{1,30}:\s+(?=\S)/;
/** « See you there. » is too little to know a sentence by: so many words that carry meaning. */
const LEAST = 4;
/** What is put beside a thing and leaves it as it was. « Coats or boots », « the youth choir », « if it snows » say something else. */
const BESIDE = /^(?:and|et|as well as|along with|together with|ainsi que|de meme que) \S/;
const LESS = /\b(?:not?|never|cannot|without|only|just|except|unless|if|when|but|or|instead|ne|n|pas|jamais|aucune?|sans|seule?s?|seulement|uniquement|sauf|si|quand|mais|ou|plutot)\b/;

/**
 * Whether the new sentence is the old one with something put beside what it says: each old word is there, in its place,
 * and all that is new comes after « and ». « The youth choir sings on Friday » holds « the choir sings on Friday » and
 * speaks of others: the old sentence must stay.
 */
function holds(now: string, old: string): boolean {
  const said = words(old);
  const news: string[][] = [[]];
  let at = 0;
  for (const word of words(now)) {
    if (word === said[at]) {
      at += 1;
      if (news.at(-1)!.length) news.push([]);
    } else news.at(-1)!.push(word);
  }
  const added = news.filter(({ length }) => length > 0).map((some) => some.join(" "));
  return keywords(old).length >= LEAST && at === said.length && added.length > 0 && added.every((some) => BESIDE.test(some) && !LESS.test(some));
}

const ENDED = /[.!?…][»"”)]*$/;
const SUBJECT = /^(?:subject|objet)\s*:/i;

/** « Reminder: we collect coats »: the label stays, whether or not the new sentence has it. A title takes no sentence's place. */
function placeOf(now: string, old: Sentence): Sentence | null {
  if (SUBJECT.test(now) || (ENDED.test(old.text) && !ENDED.test(now))) return null;
  const label = LABEL.exec(old.text)?.[0] ?? "";
  if (!label || fold(now).startsWith(fold(label.trim()))) return holds(now, old.text) ? old : null;
  const rest = { ...old, start: old.start + label.length, text: old.text.slice(label.length) };
  return holds(now, rest.text) ? rest : null;
}

/** The new words in the place of the old ones, word by word: what was bold or a link and has not changed stays so. */
function swapped(runs: TextRun[], { start, end, text }: Swap): TextRun[] {
  const parts = (all: string): string[] => all.match(/\s+|\S+/g) ?? [];
  const [old, fresh] = [parts(runs.map((run) => run.text).join("").slice(start, end)), parts(text)];
  const same = Array.from({ length: old.length + 1 }, () => new Array<number>(fresh.length + 1).fill(0));
  for (let i = old.length - 1; i >= 0; i -= 1) for (let j = fresh.length - 1; j >= 0; j -= 1) same[i]![j] = old[i] === fresh[j] ? same[i + 1]![j + 1]! + 1 : Math.max(same[i + 1]![j]!, same[i]![j + 1]!);
  const gaps: Array<{ start: number; end: number; text: string }> = [];
  let [i, j, at] = [0, 0, start];
  while (i < old.length || j < fresh.length) {
    if (i < old.length && old[i] === fresh[j]) {
      at += old[i]!.length;
      [i, j] = [i + 1, j + 1];
      continue;
    }
    const gap = gaps.at(-1)?.end === at ? gaps.at(-1)! : (gaps.push({ start: at, end: at, text: "" }), gaps.at(-1)!);
    if (j >= fresh.length || (i < old.length && same[i + 1]![j]! >= same[i]![j + 1]!)) gap.end = at += old[i++]!.length;
    else gap.text += fresh[j++]!;
  }
  return gaps.reverse().reduce((left, gap) => replaceRange(left, gap.start, gap.end, gap.text), runs);
}

/** « At the end », « after the first paragraph », « a P.S. », « remind them once more »: it is wanted there, or twice. */
const ON_ITS_OWN = /\b(?:at the (?:start|top|beginning|end|bottom)|au debut|(?:a|vers) la fin|en (?:haut|bas)|(?:after|before|under|above|below|apres|avant|sous) (?:the|le|la|les|l')|p\.? ?s\b|post-?scriptum|titles?|titres?|heading|summar\w+|sum up|resum\w+|conclu\w+|remind\w*|rappel\w*|repeat\w*|repet\w*|again|encore une fois)\b/;

/** The sentences that a new paragraph says again, and what is to stand there. Null when it says nothing again. */
function swapsOf(blocks: Block[], added: Block): Swap[] | null {
  const places = blocks.flatMap((block) => ("runs" in block && block.type !== "heading" ? sentencesOf(blockText(block)).map((sentence) => ({ block, sentence })) : []));
  const swaps: Swap[] = [];
  const told = new Set(places.map(({ sentence }) => words(sentence.text).join(" ")));
  let before = "";
  for (const { text } of sentencesOf(stripMarks(blockText(added)))) {
    const free = places.filter(({ block, sentence }) => !swaps.some((one) => one.block === block && one.end === sentence.end));
    const found = free.flatMap(({ block, sentence }) => {
      const place = placeOf(text, sentence);
      return place ? [{ block, start: place.start, end: place.end, small: /^\p{Ll}/u.test(place.text) }] : [];
    });
    if (found.length > 1) return null;
    const [{ block, start, end, small } = { block: null, start: 0, end: 0, small: false }] = found;
    if (block) {
      swaps.push({ block, start, end, text: `${before}${small && !before ? text[0]!.toLowerCase() + text.slice(1) : text}` });
      before = "";
    } else if (told.has(words(text).join(" "))) continue;
    else if (swaps.length) swaps.at(-1)!.text += ` ${text}`;
    else before += `${text} `;
  }
  return swaps.length ? swaps : null;
}

/** The same changes, but for one paragraph that says a sentence of the text again with more in it: that sentence is changed where it stands. */
export function saidOnce(blocks: Block[], edits: Edit[], asked: string): Edit[] {
  const inserts = edits.flatMap((edit) => (edit.op.op === "insert_block" ? [{ edit, block: edit.op.block }] : []));
  const [added] = inserts;
  // Several paragraphs are a text of their own: « write it to one person too ».
  if (!added || inserts.length > 1 || !["paragraph", "list_item"].includes(added.block.type) || ON_ITS_OWN.test(asked)) return edits;
  const touched = new Set(edits.flatMap(({ op }) => ("blockId" in op ? [op.blockId] : [])));
  const swaps = swapsOf(blocks.filter(({ id }) => !touched.has(id)), added.block);
  if (!swaps) return edits;
  const changed = [...new Set(swaps.map(({ block }) => block))].map((block): Edit => {
    const runs = swaps.filter((one) => one.block === block).sort((a, b) => b.start - a.start).reduce(swapped, block.runs);
    return { op: { op: "replace_block", blockId: block.id, block: { ...block, runs, author: "cocoon" } } };
  });
  return edits.flatMap((edit) => (edit === added.edit ? changed : [edit]));
}
