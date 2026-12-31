import { blockText, newId, type Block } from "@cocoon/shared";
import { createEvidence, isClosing, isGreeting, type Fact } from "@cocoon/harness";
import { plain } from "./intent.js";
import { fold, keywords } from "./language.js";
import { replaceRange } from "./markdown.js";
import { PLEASE, sentence, sentencesOf } from "./orders.js";
import type { Edit } from "./sheets.js";
import { signatureAt, signatureOf } from "./signature.js";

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
/** « A sentence that says where to park »: what it says is still to be found. « A note that dogs are welcome » holds the words. */
const STILL_TO_FIND = /\b(?:line|sentence|note|word) that (?:(?:is|are|was|has|can|will|would|should|must|may|might|makes?)\b|\w+s (?!(?:are|were|have|must|can|cannot|can't|will|may|should|need|cost|stay|get|do|don't)\b))/;
/** Where or how, and no part of what is added. */
const WHERE_OR_HOW = /\b(?:in an? (?:[\w-]+ ){0,3}(?:way|tone|manner|style|voice)|with (?:an? )?(?:[\w-]+ ){0,2}(?:tone|tact|warmth|kindness|empathy|humou?r|diplomacy|respect)|without (?:being|sounding|seeming|making)|(?:firm|brief|clear|warm|kind|soft|tactful|diplomatical|formal|casual|subt|polite|nice|gent)ly|(?:d'une|de) (?:facon|maniere)|(?:sur|avec) un ton|avec (?:tact|douceur|humour|chaleur|diplomatie|fermete|delicatesse|gentillesse|politesse|bienveillance|respect)|sans (?:etre|paraitre|avoir l'air|vexer|froisser|brusquer)|(?:ferme|breve|claire|chaleureuse|diplomatique|delicate|douce|courtoise|subtile)ment|in (?:bold|italics?)|en (?:gras|italique)|at the (?:top|start|end|bottom|beginning)|(?:before|after|under|below|above|in|into|to) the (?:\w+ )?(?:paragraph|sentence|line|title|signature|letter|email|text|subject)|(?:au debut|a la fin|en haut|en bas)|(?:avant|apres|sous|dans) (?:le|la|l') ?(?:\w+ )?(?:paragraphe|phrase|ligne|titre|signature|lettre|courriel|texte|objet)|in (?:french|english)|en (?:francais|anglais)|poliment|gentiment)\b/;
const POLITE = /(?<![,\s])[,\s]+(?:please|pls|svp|stp|s['’]il (?:te|vous) pla[iî]t)[\s.!]*$/i;

/** « The pool is closed on Mondays. », or null when the request says something else too. */
function addedWords(request: string): string | null {
  const words = THAT.exec(request.trim().replace(POLITE, ""))?.[1]?.trim();
  if (!words || STILL_TO_FIND.test(fold(request)) || words.length > 300 || sentencesOf(words).length > 1) return null;
  const said = fold(words).replace(/’/g, "'");
  if (OF_SOMEONE.test(said) || WHERE_OR_HOW.test(said) || /\?\s*$/.test(said)) return null;
  // « …, and make it shorter »: a second thing is asked.
  if (said.split(/[,;]\s*|\s(?:and|but|then|et|mais|puis)\s/).slice(1).some((part) => /^(?:make|change|remove|fix|delete|put|add|move|mets|change|enleve|corrige|ajoute|retire|fais)[rsz]?\b/.test(part.replace(PLEASE, "")))) return null;
  return `${words[0]!.toUpperCase()}${words.slice(1).replace(/[\s.]+$/, "")}${/[!?…]$/.test(words) ? "" : "."}`;
}

const evidence = createEvidence();
const KINDS: ReadonlySet<Fact["kind"]> = new Set(["money", "date", "time", "percent", "number"]);
export interface Figure {
  kind: Fact["kind"];
  key: string;
  raw: string;
  start: number;
  end: number;
  /** What is said of it: in its part of the sentence, and in the part before too. */
  near: string[];
  said: string[];
  /** « … and $120 for others »: of what is in the part before. */
  first: boolean;
  /** What stands before it, « the large room is »: said of the next one too, when that one comes first in its part. */
  head: string[];
}

/** « March 3. » at the end of a sentence: that dot is not of the date, as it is in « 3 p.m. » and « 3 janv. » */
export const withoutDot = (raw: string): string => raw.replace(/(?<!(?:^|[^\p{L}])(?:janv?|f[ée]vr?|feb|mar|avr|apr|jun|juill?|jul|aug|sept?|oct|nov|d[ée]c|[ap]\.m))\.+$/iu, "");

const PARTS = /[,;:.!?]+(?=\s|$)|\s(?:and|but|or|while|so|et|mais|ou|tandis|donc)\s/gi;
const ENDS = /^[.!?]/;
const WEEKDAY = /(?:day|di|dimanche),? *$/i;
const NOT = /\b(?:not?|never|cannot|ne|pas|plus|jamais)\b|n't\b|\bn'/;
/** « Now », « is moved to », « will take place », « costs »: said of the change or of any figure, not of the thing. */
const OF_THE_CHANGE = new Set(keywords("now will actually finally instead been moved changed postponed rescheduled pushed delayed raised lowered cost costs went held maintenant desormais finalement dorenavant plutot ete reporte reportee reportes reportees deplace deplacee repousse repoussee devance devancee avancee remis remise change changee passe monte ca coute coutent coutera"));
const NOW = /\b(?:now|maintenant|desormais|dorenavant)\b/;
const TAKES_PLACE = /\b(?:takes? place|(?:a|aura) lieu)\b/gi;
const about = (text: string): string[] => [...new Set(keywords(text.replace(TAKES_PLACE, " ")))].filter((word) => !/\d/.test(word) && !OF_THE_CHANGE.has(word));

/** The parts of a text, each with its figures. */
function partsOf(text: string): Array<{ text: string; figures: Figure[] }> {
  const found = evidence.facts(text, evidence.detect(text), "source").filter((one) => one.span && KINDS.has(one.kind));
  const marks = [...text.matchAll(PARTS)].filter(({ index }) => !found.some(({ span }) => index >= span!.start && index < span!.end));
  const parts = [0, ...marks.map(({ index, 0: mark }) => index + mark.length)].map((from, i) => ({ from, to: marks[i]?.index ?? text.length, ends: !marks[i] || ENDS.test(marks[i]![0]) }));
  // « May » and « p.m. » are no words on the thing.
  const words = found.reduce((left, { span }) => left.slice(0, span!.start) + " ".repeat(span!.end - span!.start) + left.slice(span!.end), text);
  let head: string[] = [];
  return parts.map(({ from, to }, i) => {
    const first = parts.findLastIndex(({ ends }, k) => k < i && ends) + 1;
    const near = about(words.slice(from, to));
    const said = about(words.slice(parts[Math.max(first, i - 1)]!.from, to));
    const mine = found.filter(({ span, certain }) => certain && span!.start >= from && span!.start < to);
    if (parts[i - 1]?.ends ?? true) head = [];
    const figures = mine.map(({ kind, key, raw, span }): Figure => {
      const opens = !/[\p{L}\d]/u.test(text.slice(from, span!.start));
      head = opens ? head : about(words.slice(from, span!.start));
      const shown = withoutDot(raw);
      return { kind, key, raw: shown, start: span!.start, end: span!.end - (raw.length - shown.length), near, said, first: opens, head };
    });
    return { text: text.slice(from, to), figures };
  });
}

/** The figure that a new one takes the place of: all that is said of the new one is said of it, and in its own part of the sentence when others are near. */
function placeOf<T extends Figure>(now: Figure, known: T[]): T | null {
  const holds = (words: string[]): boolean => now.near.every((word) => words.includes(word));
  const all = known.filter(({ kind, said }) => now.near.length > 0 && kind === now.kind && holds(said));
  const near = all.length > 1 ? all.filter((one) => holds(one.near)) : all;
  if (near.length !== 1) return null;
  // « The room costs $90 », when it is « $80 for members and $120 for others »: nobody knows which.
  const [one] = near;
  return all.some((other) => other !== one && other.first) && !one!.near.every((word) => now.near.includes(word)) ? null : one!;
}

export const figuresIn = (blocks: Block[]): Array<Figure & { block: Extract<Block, { runs: unknown }> }> =>
  blocks.flatMap((block) => ("runs" in block ? partsOf(blockText(block)).flatMap(({ figures }) => figures).map((figure) => ({ ...figure, block })) : []));

/** « The meeting is on March 5 », when the text gives another day for it: one line more would say two things. A line for each thing said; « 45 members at $20 » has a figure that the text knows nothing of. */
export function saysOtherwise(open: string, words: string): boolean {
  const figures = (text: string): Figure[] => text.split("\n").flatMap(partsOf).flatMap((part) => part.figures);
  const lines = words.split("\n").map((line) => figures(line).filter(({ near }) => near.length > 0)).filter((told) => told.length > 0);
  const known = lines.length ? figures(open) : [];
  const ofIt = (now: Figure): Figure[] => known.filter(({ kind, said }) => kind === now.kind && now.near.every((word) => said.includes(word)));
  const isOther = (now: Figure): boolean => ofIt(now).length > 0 && ofIt(now).every(({ key }) => key !== now.key);
  return lines.some((told) => told.some(isOther) && told.every((now) => ofIt(now).length > 0));
}

/** « The big rooms now cost $62, and the pool opens on June 9 »: a change for each, or null when one of them has no clear place. */
function newFigures(blocks: Block[], request: string): Edit[] | null {
  if (NOT.test(fold(request).replace(/’/g, "'")) || !sentencesOf(request).every((one) => sentence(one) === "fact" || NOW.test(one))) return null;
  const asked = partsOf(request).filter(({ text }) => /[\p{L}\d]/u.test(text));
  if (!asked.length || asked.some(({ figures }) => figures.length !== 1)) return null;
  const known = figuresIn(blocks);
  const places = new Map<(typeof known)[number], string>();
  for (const { figures: [now] } of asked) {
    const old = known.some(({ key }) => key === now!.key) ? null : placeOf(now!, known);
    if (!old || places.has(old) || known.filter(({ key }) => key === old.key).length > 1) return null;
    // « Tuesday, June 2 » does not become « Tuesday, June 9 ».
    if (old.kind === "date" && (WEEKDAY.test(old.raw.split(/[ ,]/)[0]!) || WEEKDAY.test(blockText(old.block).slice(0, old.start)))) return null;
    // The dot of « 3 p.m. » may end the sentence too.
    const after = blockText(old.block).slice(old.end).trim();
    places.set(old, after.startsWith(".") ? now!.raw.replace(/\.$/, "") : !after && /\.$/.test(old.raw) ? now!.raw.replace(/\.?$/, ".") : now!.raw);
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

/** What comes after « that » is what is said, and not where it goes. */
const WHAT_IS_SAID = /\b(?:that|saying|asking|que|disant|demandant)\b.*$|\bqu'.*$/s;

/** « Thanks,\nLou », in one paragraph. */
const startsClosing = (text: string): boolean => {
  const [first, ...under] = text.split("\n");
  return under.length > 0 && under.length < 5 && isClosing(first!);
};

/** What is added to a letter stands above « Regards, », unless it goes with the name. */
export function aboveTheClosing(blocks: Block[], asked: string): number {
  if (UNDER_IT.test(asked.replace(WHAT_IS_SAID, ""))) return blocks.length - 1;
  let at = blocks.findLastIndex((block) => isClosing(blockText(block)) || startsClosing(blockText(block)));
  while (at > 1 && isClosing(blockText(blocks[at - 1]!))) at -= 1;
  if (at > 0 && blocks.length - at <= 6) return at - 1;
  // « Bye, », « Amitiés », or the name alone.
  const signed = signatureOf(blocks);
  return signed > 0 ? signed - 1 : blocks.length - 1;
}

/** A letter can be one paragraph, « Hi, … Thanks. » in it: where its last words start. Null when they do not stand there, or when nothing stands over them. */
function lastWordsIn(text: string): number | null {
  const lines = text.split("\n");
  const known = lines.findLastIndex((line, i) => i >= lines.length - 5 && isClosing(line));
  const at = known >= 0 ? known : signatureAt(lines);
  return at > 0 && lines.slice(0, at).some((line) => line.trim() && !isGreeting(line)) ? lines.slice(0, at).join("\n").length + 1 : null;
}

/** What is added under such a letter goes in it, above its last words. */
export function aboveLastWords(blocks: Block[], edits: Edit[], asked: string): Edit[] {
  const last = blocks.at(-1);
  if (!last || UNDER_IT.test(plain(asked).replace(WHAT_IS_SAID, ""))) return edits;
  const added: Block[] = [];
  for (const { op } of edits) if (op.op === "insert_block" && op.afterId === (added.at(-1) ?? last).id) added.push(op.block);
  const now = edits.flatMap(({ op }) => (op.op === "replace_block" && op.blockId === last.id ? [op.block] : [])).at(-1) ?? last;
  const at = "runs" in now ? lastWordsIn(blockText(now)) : null;
  if (!added.length || at === null || !("runs" in now) || edits.some(({ op }) => op.op === "delete_block" && op.blockId === last.id)) return edits;
  if (added.some((block) => block.type !== "paragraph" || blockText(block).split("\n").some(isClosing))) return edits;
  const runs = replaceRange(now.runs, at, at, `${added.map(blockText).join("\n")}\n`);
  const own = edits.filter(({ op }) => (op.op === "insert_block" ? !added.includes(op.block) : !(op.op === "replace_block" && op.blockId === last.id)));
  return [...own, { op: { op: "replace_block", blockId: last.id, block: { ...now, runs, author: "cocoon" } } }];
}

/** The changes that the request holds in full; null when a model has words to find. */
export function ofItself(blocks: Block[], request: string): Edit[] | null {
  const words = addedWords(request);
  const added = (text: string): Edit[] => aboveLastWords(blocks, [{ op: { op: "insert_block", afterId: blocks[aboveTheClosing(blocks, plain(request))]?.id ?? null, block: { id: newId("b"), type: "paragraph", runs: [{ text }], author: "cocoon" } } }], request);
  return newFigures(blocks, words ?? request) ?? signedBy(blocks, request) ?? (words && !saysOtherwise(blocks.map((block) => ("runs" in block ? blockText(block) : "")).join("\n"), words) ? added(words) : null);
}
