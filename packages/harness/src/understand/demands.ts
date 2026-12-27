import type { Demand } from "../types.js";
import { fold, ORDER, plain } from "./words.js";

/** Sentences of a request; « 7 a.m. » and « no. 4 » do not end one. */
export function sentencesOf(text: string): string[] {
  const out: string[] = [];
  let from = 0;
  for (const match of text.matchAll(/(?<![.!?;])[.!?;]+["»”]?\s+|\n+/g)) {
    const end = match.index + match[0].length;
    if (!match[0].includes("\n") && match[0].trim() === "." && /\b(?:[ap]\.m|mr|mrs|ms|dr|no|st|etc|approx|env|vs)$/i.test(text.slice(Math.max(from, match.index - 9), match.index))) continue;
    out.push(text.slice(from, end));
    from = end;
  }
  out.push(text.slice(from));
  return out.map((s) => s.trim()).filter(Boolean);
}

/** « Group them and name all four »: cut only where a new order starts. */
function clausesOf(sentence: string): string[] {
  const out: string[] = [];
  let from = 0;
  for (const match of sentence.matchAll(/(?:,|(?<!\s))\s+(?:and|then|but|et|puis|mais)\s+/gi)) {
    const next = match.index + match[0].length;
    if (match.index > from && ORDER.test(fold(sentence.slice(next)))) {
      out.push(sentence.slice(from, match.index));
      from = next;
    }
  }
  out.push(sentence.slice(from));
  return out.map((s) => s.trim()).filter(Boolean);
}

const EXCLUDE = /^(?:do not|don't|never|avoid|omit|remove|leave out|hide|no need|ne |n'|evite|retire|enleve|supprime|pas )|\bwithout\b|\bsans\b|\bno need\b|\bpas besoin\b|\bse passer d/;
const COMPUTE = /\b(?:calcul\w*|comput\w*|difference|gap|ecart|percent\w*|pourcentage\w*|percentage points|how (?:many|much)|combien|part des|share of|total\w*|totaux|increase|reconcile)\b/;
const SEQUENCE = /\b(?:first|at the (?:start|top)|open with|start with|end with|descending|ascending|order(?:ed)? by|au debut|en commencant|commence|termine|decroissant|croissant|alphabeti\w*)\b/;
const STYLE = /\b(?:tone|ton|formal|formel\w*|warm\w*|chaleureu\w*|casual|polite|poli\w*|courteous|calm|calme|neutral|neutre|friendly|plain|simple|tutoie\w*|vouvoie\w*|jargon|catchy|accrocheur|short|court\w*|brief|bref)\b/;
const ASK = /^(?:ask|demande|request)\b/;

function verbOf(clause: string): Demand["verb"] {
  const text = plain(clause);
  if (EXCLUDE.test(text)) return "exclude";
  if (ASK.test(text)) return "ask";
  if (COMPUTE.test(text)) return "compute";
  if (SEQUENCE.test(text)) return "order";
  if (STYLE.test(text)) return "style";
  return "include";
}

/** One demand for each thing asked. The first says what the task is. */
export function demandsOf(request: string, firstId = 1): Demand[] {
  const clauses = sentencesOf(request).flatMap(clausesOf).filter((clause) => /[\p{L}\p{N}]{2}/u.test(clause));
  return clauses.map((text, i) => ({ id: `q${firstId + i}`, text: text.replace(/(?<![\s,;])[\s,;]+$/, ""), verb: i === 0 && firstId === 1 && ORDER.test(plain(text)) ? "do" : verbOf(text) }));
}
