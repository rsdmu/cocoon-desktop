import { blockText, newId, type Block } from "@cocoon/shared";
import { createEvidence, isClosing, type Fact } from "@cocoon/harness";
import { plain } from "./intent.js";
import { fold, keywords } from "./language.js";
import { replaceRange } from "./markdown.js";
import { PLEASE, sentence, sentencesOf } from "./orders.js";
import type { Edit } from "./sheets.js";

/**
 * « Add that the pool is closed », « the big rooms now cost $62 », « sign it from Ana Roy »: the request holds the
 * words that go in the text. Code puts them there, so a small model neither changes them nor speaks of them.
 */

/** The words that follow « add that »; what is said of the reader as « she » needs a model to say « you ». */
const THAT = new RegExp([
  "^(?:(?:please|also|and|aussi|et|svp|stp)[, ]+)*",
  "(?:(?:add|mention|say|note|specify|state|write|point out)(?: also| too)?(?: (?:a|one) (?:line|sentence|note|word)(?: (?:saying|to say|that says|stating))?)? that ",
  "|(?:rajoute|ajoute|mentionne|précise|precise|indique|écri[st]|ecri[st]|note|dis|souligne)(?:[rsz]|ez)?(?: aussi| également)?(?: une (?:ligne|phrase|note)(?: (?:pour dire|disant|qui dit))?)? qu(?:e |['’]))",
  "(.+)$",
].join(""), "is");
const OF_SOMEONE = /\b(?:he|she|they|him|her|hers|them|his|theirs?|elles?|ils|lui|leurs?|sa|son|ses|il(?! (?:y a|n'y a|y aura|n'y aura|faut|faudra|reste|fera|est (?:interdit|possible|permis|important|necessaire|obligatoire))\b))\b/;
/** Where or how, and no part of what is added. */
const WHERE_OR_HOW = /\b(?:at the (?:top|start|end|bottom|beginning)|(?:before|after|under|below|above|in|into|to) the (?:\w+ )?(?:paragraph|sentence|line|title|signature|letter|email|text|subject)|(?:au debut|a la fin|en haut|en bas)|(?:avant|apres|sous|dans) (?:le|la|l') ?(?:\w+ )?(?:paragraphe|phrase|ligne|titre|signature|lettre|courriel|texte|objet)|in (?:french|english)|en (?:francais|anglais)|politely|nicely|gently|poliment|gentiment)\b/;

/** « The pool is closed on Mondays. », or null when the request says something else too. */
function addedWords(request: string): string | null {
  const words = THAT.exec(request.trim())?.[1]?.trim();
  if (!words || words.length > 300 || sentencesOf(words).length > 1) return null;
  const said = fold(words).replace(/’/g, "'");
  if (OF_SOMEONE.test(said) || WHERE_OR_HOW.test(said) || /\?\s*$/.test(said)) return null;
  // « …, and make it shorter »: a second thing is asked.
  if (said.split(/[,;]\s*|\s(?:and|but|then|et|mais|puis)\s/).slice(1).some((part) => /^(?:make|change|remove|fix|delete|put|add|move|mets|change|enleve|corrige|ajoute|retire|fais)[rsz]?\b/.test(part.replace(PLEASE, "")))) return null;
  return `${words[0]!.toUpperCase()}${words.slice(1).replace(/[\s.]+$/, "")}${/[!?…]$/.test(words) ? "" : "."}`;
}

const evidence = createEvidence();
const KINDS: ReadonlySet<Fact["kind"]> = new Set(["money", "date", "time", "percent", "number"]);
interface Figure {
  kind: Fact["kind"];
  key: string;
  raw: string;
  start: number;
  end: number;
  /** What is said of it: in its part of the sentence, and in the part before too. */
  near: string[];
  said: string[];
}

const PARTS = /[,;:.!?]+(?=\s|$)|\s(?:and|but|or|while|so|et|mais|ou|tandis|donc)\s/gi;
const ENDS = /^[.!?]/;
const WEEKDAY = /(?:day|di|dimanche),? *$/i;
const NOT = /\b(?:not?|never|cannot|ne|pas|plus|jamais)\b|n't\b|\bn'/;
/** « Now », « finally »: said of the change, not of the thing. */
const OF_THE_CHANGE = new Set(["now", "will", "actually", "finally", "instead", "maintenant", "desormai", "finalement", "dorenavant", "plutot"]);
const NOW = /\b(?:now|maintenant|desormais|dorenavant)\b/;
const about = (text: string): string[] => [...new Set(keywords(text))].filter((word) => !/\d/.test(word) && !OF_THE_CHANGE.has(word));

/** The parts of a text, each with its figures. */
function partsOf(text: string): Array<{ text: string; figures: Figure[] }> {
  const found = evidence.facts(text, evidence.detect(text), "source").filter((one) => one.span && KINDS.has(one.kind));
  const marks = [...text.matchAll(PARTS)].filter(({ index }) => !found.some(({ span }) => index >= span!.start && index < span!.end));
  const parts = [0, ...marks.map(({ index, 0: mark }) => index + mark.length)].map((from, i) => ({ from, to: marks[i]?.index ?? text.length, ends: !marks[i] || ENDS.test(marks[i]![0]) }));
  // « May » and « p.m. » are no words on the thing.
  const words = found.reduce((left, { span }) => left.slice(0, span!.start) + " ".repeat(span!.end - span!.start) + left.slice(span!.end), text);
  return parts.map(({ from, to }, i) => {
    const first = parts.findLastIndex(({ ends }, k) => k < i && ends) + 1;
    const near = about(words.slice(from, to));
    const said = about(words.slice(parts[Math.max(first, i - 1)]!.from, to));
    const mine = found.filter(({ span, certain }) => certain && span!.start >= from && span!.start < to);
    return { text: text.slice(from, to), figures: mine.map(({ kind, key, raw, span }) => ({ kind, key, raw, start: span!.start, end: span!.end, near, said })) };
  });
}

/** The figure that a new one takes the place of: all that is said of the new one is said of it, and in its own part of the sentence when others are near. */
function placeOf<T extends Figure>(now: Figure, known: T[]): T | null {
  const holds = (words: string[]): boolean => now.near.every((word) => words.includes(word));
  const all = known.filter(({ kind, said }) => now.near.length > 0 && kind === now.kind && holds(said));
  const near = all.length > 1 ? all.filter((one) => holds(one.near)) : all;
  return near.length === 1 ? near[0]! : null;
}

/** « The big rooms now cost $62, and the pool opens on June 9 »: a change for each, or null when one of them has no clear place. */
function newFigures(blocks: Block[], request: string): Edit[] | null {
  if (NOT.test(fold(request).replace(/’/g, "'")) || !sentencesOf(request).every((one) => sentence(one) === "fact" || NOW.test(one))) return null;
  const asked = partsOf(request).filter(({ text }) => /[\p{L}\d]/u.test(text));
  if (!asked.length || asked.some(({ figures }) => figures.length !== 1)) return null;
  const known = blocks.flatMap((block) => ("runs" in block ? partsOf(blockText(block)).flatMap(({ figures }) => figures).map((figure) => ({ ...figure, block })) : []));
  const places = new Map<(typeof known)[number], string>();
  for (const { figures: [now] } of asked) {
    const old = known.some(({ key }) => key === now!.key) ? null : placeOf(now!, known);
    if (!old || places.has(old) || known.filter(({ key }) => key === old.key).length > 1) return null;
    // « Tuesday, June 2 » does not become « Tuesday, June 9 ».
    if (old.kind === "date" && (WEEKDAY.test(old.raw.split(/[ ,]/)[0]!) || WEEKDAY.test(blockText(old.block).slice(0, old.start)))) return null;
    places.set(old, now!.raw);
  }
  return [...new Set([...places.keys()].map(({ block }) => block))].map((block): Edit => {
    const mine = [...places].filter(([old]) => old.block === block).sort(([a], [b]) => b.start - a.start);
    const runs = mine.reduce((left, [old, raw]) => replaceRange(left, old.start, old.end, raw), block.runs);
    return { op: { op: "replace_block", blockId: block.id, block: { ...block, runs, author: "cocoon" } } };
  });
}

const NAME = "\\p{Lu}[\\p{L}'’.-]*(?: (?:de la |de |du |des |la |le |van |von )?\\p{Lu}[\\p{L}'’.-]*){0,3}";
const SIGNED = new RegExp(`(?:^|[\\s,])[Ss]ign(?:e|ez|er)?(?:[- ](?:it|this|la|le|l'|l’))?(?: (?:from|as|for|by|off as|au nom de|de la part de|comme|par|pour))? (${NAME})(?=[\\s,.!]*$|,? (?:instead|not|and not|plutôt|plutot|à la place|a la place|au lieu|rather|same|même|meme)\\b)`, "u");
/** « …, same phone number », « …, not from me »: said of the signature. */
const SAME_AS = /^(?:same|not|instead|rather|please|plutot|meme|pas|svp|stp|au lieu)\b/;
const ONLY_NAME = new RegExp(`^${NAME},?$`, "u");

/** « Sign it from Ana Roy »: the name under the last words is hers. Null when no name stands there alone. */
function signedBy(blocks: Block[], request: string): Edit[] | null {
  const name = SIGNED.exec(request)?.[1]?.replace(/\.$/, "");
  // « Make it warmer and sign it from Ana Roy » asks for more.
  if (request.split(PARTS).some((part) => !SIGNED.test(part) && sentence(fold(part).trim().replace(/’/g, "'")) === "order" && !SAME_AS.test(fold(part).trim()))) return null;
  const closing = blocks.findLastIndex((block) => isClosing(blockText(block)));
  const under = blocks[closing + 1];
  if (!name || closing < 0 || !under || !("runs" in under) || !ONLY_NAME.test(blockText(under).trim())) return null;
  return [{ op: { op: "replace_block", blockId: under.id, block: { ...under, runs: [{ ...under.runs[0], text: name }], author: "cocoon" } } }];
}

const UNDER_IT = /\bp\.? ?s\b|\bpost-?scriptum\b|\b(?:signature|my name|mon nom|my (?:phone|number|address|title)|mon (?:numero|adresse|titre|telephone))\b/;

/** What is added to a letter stands above « Regards, », unless it goes with the name. */
export function aboveTheClosing(blocks: Block[], asked: string): number {
  let at = UNDER_IT.test(asked) ? -1 : blocks.findLastIndex((block) => isClosing(blockText(block)));
  while (at > 1 && isClosing(blockText(blocks[at - 1]!))) at -= 1;
  return at > 0 && blocks.length - at <= 6 ? at - 1 : blocks.length - 1;
}

/** The changes that the request holds in full; null when a model has words to find. */
export function ofItself(blocks: Block[], request: string): Edit[] | null {
  const words = addedWords(request);
  const added = (text: string): Edit[] => [{ op: { op: "insert_block", afterId: blocks[aboveTheClosing(blocks, plain(request))]?.id ?? null, block: { id: newId("b"), type: "paragraph", runs: [{ text }], author: "cocoon" } } }];
  return newFigures(blocks, request) ?? signedBy(blocks, request) ?? (words ? added(words) : null);
}
