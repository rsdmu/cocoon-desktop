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
