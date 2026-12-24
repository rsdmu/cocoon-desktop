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

export function createGuard(): StreamGuard {
  let looked = 0;
  return {
    push(all) {
      if (all.length - looked < 40) return undefined;
      looked = all.length;
      if (BLANKS.test(all.slice(-120)) || ENDLESS.test(all.slice(-200))) return "runaway";
      const kept = all.slice(-6000).split("\n").filter((line) => !DRAWN.test(line) && !line.includes("|")).join("\n");
      return repeatedSentence(kept) || repeatedRun(kept) ? "loop" : undefined;
    },
  };
}
