import { rootsOf } from "./filesBefore.js";
import { words } from "./language.js";

/** A second question on a file, « And may I have a dog there? »: a small model gives the first answer once more, and then the new one. */

/** One sentence, with the marks of its sources. */
const FIRST = /^\s*(?:[-•*] )?[\s\S]*?[.!?…][»"”)*_]*(?: ?\[\d{1,3}\])*(?=\s|$)/;
/** « Yes. », « The first of May. » may well be said twice. */
const LEAST = 5;
const keyOf = (sentence: string): string => words(sentence.replace(/\[\d{1,3}\]/g, " ")).join(" ");

function sentencesOf(text: string): string[] {
  const out: string[] = [];
  for (let rest = text; rest.trim();) {
    const one = FIRST.exec(rest)?.[0] ?? rest;
    out.push(one);
    rest = rest.slice(one.length);
  }
  return out;
}

/**
 * The answer without the sentences it begins with that are, word for word, in the answer just above. They stay when the new question
 * speaks of them (« how much was the rent again? »), or when what follows does not (« are you sure? »).
 */
export function notSaidAgain(answer: string, before: string, request: string): string {
  const known = new Set(sentencesOf(before).map(keyOf));
  const own = sentencesOf(answer);
  const fresh = own.findIndex((one) => { const key = keyOf(one); return key.split(" ").length < LEAST || !known.has(key); });
  if (fresh < 1) return answer;
  const [again, left] = [own.slice(0, fresh).join(""), own.slice(fresh).join("").trimStart()];
  const asked = [...rootsOf(request)];
  const speaksOf = (text: string): boolean => { const there = rootsOf(text); return asked.some((one) => there.has(one)); };
  return speaksOf(left) && !speaksOf(again) ? left : answer;
}
