import { textStarts } from "../evidence/text.js";

/** Watches an answer while it comes, and says when nothing good can follow. */

const SENTENCE_WORDS = 6;
const RUN_WORDS = 12;
const TIMES = 3;
/** « Option 1 », « Option 2 »… and the same words under each: more texts than anyone asks for at once. */
const MOST_TEXTS = 8;
const WINDOW = 200;
/** A model that has lost its way sends blanks or one endless word. */
const BLANKS = /\s{80,}$/;
const ENDLESS = /[\p{L}\p{N}]{160,}$/u;
/** Rules of a table, drawn lines and empty cells repeat by nature. */
const DRAWN = /^[\s|:+\-=_*.─-╿]*$/u;

export interface StreamGuard { push(all: string): "loop" | "runaway" | undefined }

const plain = (text: string): string => text.toLocaleLowerCase().replace(/[^\p{L}\p{N}%$€]+/gu, " ").trim();

function repeatedSentence(text: string, times = TIMES): boolean {
  const seen = new Map<string, number>();
  // The last piece is still being written.
  for (const sentence of text.split(/(?<=[.!?…])\s+|\n+/u).slice(0, -1)) {
    const key = plain(sentence);
    if (sentence.includes("|") || key.split(" ").length < SENTENCE_WORDS) continue;
    const count = (seen.get(key) ?? 0) + 1;
    if (count >= times) return true;
    seen.set(key, count);
  }
  return false;
}

/** The last words, already met twice before: a loop without a full stop. */
function repeatedRun(text: string): boolean {
  const words = plain(text).split(" ").slice(-WINDOW);
  if (words.length < RUN_WORDS * TIMES) return false;
  const tail = words.slice(-RUN_WORDS).join(" ");
  let count = 0;
  for (let at = words.length - RUN_WORDS; at >= 0;) {
    if (words.slice(at, at + RUN_WORDS).join(" ") === tail) { count += 1; at -= RUN_WORDS; } else at -= 1;
  }
  return count >= TIMES;
}

/** Lines of a table and drawn lines apart: they repeat by nature. */
const written = (text: string): string => text.split("\n").filter((line) => !DRAWN.test(line) && !line.includes("|")).join("\n");

/** The longest stretch in words that can come back. */
const MOST_PERIOD = 200;
/** Lines to fill in repeat by nature: a sheet to sign may be for a whole association. */
const BLANK = /_{2,}|\.{4,}|:\s*…|\[\s?\]|[☐□▢]/u;
const FILLED = { times: 100, words: 2000 };
/** Whole lines that are the same: one a day for a month, as long as they make no more than a page together. */
const LINES = { times: 31, words: 400 };

/** The stretch of words said again and again at the end of a text, with nothing new between, not even a number: how many times, and how many such a stretch may be. */
function roundAtTheEnd(text: string): { times: number; most: number } | undefined {
  const found = [...text.matchAll(/[\p{L}\p{N}%$€]+/gu)].map((one) => ({ word: one[0].toLocaleLowerCase(), at: one.index }));
  const last = found.length - 1;
  for (let period = 1; period <= MOST_PERIOD && period * TIMES <= found.length; period += 1) {
    let same = 0;
    while (last - same - period >= 0 && found[last - same]!.word === found[last - same - period]!.word) same += 1;
    const times = Math.floor(same / period) + 1;
    if (times < TIMES) continue;
    const stretch = text.slice(found[last - period]!.at, found[last]!.at);
    const kind = BLANK.test(stretch) ? FILLED : stretch.includes("\n") ? LINES : undefined;
    if (kind) return { times, most: Math.min(kind.times, Math.max(TIMES, Math.ceil(kind.words / period))) };
    // « Very, very, very »: a few words inside a line are judged with those around them.
    if (period >= SENTENCE_WORDS) return { times, most: TIMES };
  }
  return undefined;
}

/** How many times in a row a text says the same few words: a refrain, a line of a form. */
function roundsIn(text: string): number {
  const words = plain(written(text)).split(" ");
  let most = 1;
  for (let period = 3; period <= MOST_PERIOD; period += 1) {
    let same = 0;
    for (let at = period; at < words.length; at += 1) {
      same = words[at] === words[at - period] ? same + 1 : 0;
      if (same >= period) most = Math.max(most, Math.floor(same / period) + 1);
    }
  }
  return most;
}

/**
 * For a text that nothing checks after it, and that the person reads as it comes: a schedule, a lease or a sheet to
 * sign says a line many times. Only the same words again and again, with nothing between, more often than such a
 * page does and than what was given does, are a loop.
 */
export function createTextGuard(given: readonly string[]): StreamGuard {
  let looked = 0;
  let before = 0;
  return {
    push(all) {
      if (all.length - looked < 40) return undefined;
      looked = all.length;
      if (BLANKS.test(all.slice(-120)) || ENDLESS.test(all.slice(-200))) return "runaway";
      // Most texts say nothing three times: the long look is for the others.
      const round = roundAtTheEnd(written(all.slice(-12_000))) && roundAtTheEnd(written(all.slice(-60_000)));
      if (!round || round.times < round.most) return undefined;
      before ||= 1 + Math.max(0, ...given.map(roundsIn));
      return round.times >= before ? "loop" : undefined;
    },
  };
}

export function createGuard(): StreamGuard {
  let looked = 0;
  return {
    push(all) {
      if (all.length - looked < 40) return undefined;
      looked = all.length;
      if (BLANKS.test(all.slice(-120)) || ENDLESS.test(all.slice(-200))) return "runaway";
      // Of three messages asked for at once, each may say the same things.
      const starts = textStarts(all);
      const kept = written(all.slice(Math.max(starts.at(-1) ?? 0, all.length - 6000)));
      const again = starts.length > MOST_TEXTS && repeatedSentence(written(all.slice(starts[0])), MOST_TEXTS + 1);
      return again || repeatedSentence(kept) || repeatedRun(kept) ? "loop" : undefined;
    },
  };
}
