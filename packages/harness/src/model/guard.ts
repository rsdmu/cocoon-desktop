/** Watches an answer while it comes, and says when nothing good can follow. */

const SENTENCE_WORDS = 6;
const RUN_WORDS = 12;
const TIMES = 3;
const WINDOW = 200;
/** A model that has lost its way sends blanks or one endless word. */
const BLANKS = /\s{80,}$/;
const ENDLESS = /[\p{L}\p{N}]{160,}$/u;
/** Rules of a table, drawn lines and empty cells repeat by nature. */
const DRAWN = /^[\s|:+\-=_*.─-╿]*$/u;

export interface StreamGuard { push(all: string): "loop" | "runaway" | undefined }

const plain = (text: string): string => text.toLocaleLowerCase().replace(/[^\p{L}\p{N}%$€]+/gu, " ").trim();

function repeatedSentence(text: string): boolean {
  const seen = new Map<string, number>();
  // The last piece is still being written.
  for (const sentence of text.split(/(?<=[.!?…])\s+|\n+/u).slice(0, -1)) {
    const key = plain(sentence);
    if (sentence.includes("|") || key.split(" ").length < SENTENCE_WORDS) continue;
    const count = (seen.get(key) ?? 0) + 1;
    if (count >= TIMES) return true;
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

/** The last words are the same stretch, said again at once as many times, with nothing new between: not even a number. */
function endsInARound(words: readonly string[], least: number, times: number): boolean {
  for (let period = least; period <= MOST_PERIOD && period * times <= words.length; period += 1) {
    let same = 0;
    while (same < period * (times - 1) && words[words.length - 1 - same] === words[words.length - 1 - same - period]) same += 1;
    if (same === period * (times - 1)) return true;
  }
  return false;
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
 * For a text that nothing checks after it, and that the person reads as it comes: a schedule, a lease or a menu says a
 * sentence many times. Only the same words again and again, with nothing between and more often than what was given
 * says them, are a loop.
 */
export function createTextGuard(given: readonly string[]): StreamGuard {
  let looked = 0;
  let times = 0;
  return {
    push(all) {
      if (all.length - looked < 40) return undefined;
      looked = all.length;
      if (BLANKS.test(all.slice(-120)) || ENDLESS.test(all.slice(-200))) return "runaway";
      const words = plain(written(all.slice(-12_000))).split(" ");
      if (!endsInARound(words, SENTENCE_WORDS, TIMES)) return undefined;
      times ||= Math.max(TIMES, 1 + Math.max(0, ...given.map(roundsIn)));
      return endsInARound(words, SENTENCE_WORDS, times) ? "loop" : undefined;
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
      const kept = written(all.slice(-6000));
      return repeatedSentence(kept) || repeatedRun(kept) ? "loop" : undefined;
    },
  };
}
