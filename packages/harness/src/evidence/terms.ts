import type { Lang, OwnTerm, TermHit } from "../types.js";
import { GLOSSARY, OTHER_SENSE } from "./glossary.js";
import { fold, sentences } from "./text.js";

/** The words to use for what the text says; a word with several senses is offered only with its cue. */

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const says = (folded: string, term: string): boolean =>
  new RegExp(`(?<![a-z0-9-])${fold(term).split(/\s+/).map((w) => `${escape(w)}(?:e?s|x)?`).join("\\s+")}(?![a-z0-9-])`).test(folded);

export function terms(text: string, from: Lang, to: Lang, own: OwnTerm[]): TermHit[] {
  const whole = fold(text);
  const hits: TermHit[] = own.filter((t) => t.insteadOf.trim() && (says(whole, t.insteadOf) || says(whole, t.use))).map((t) => ({ source: t.insteadOf, use: t.use, avoid: [t.insteadOf] }));
  if (from === to) return hits;
  const known = new Set(hits.map((h) => fold(h.source)));
  const all = sentences(text).map(fold);
  for (const entry of GLOSSARY) {
    const other = from === "en" ? OTHER_SENSE[entry.en[0]!] : undefined;
    const read = (folded: string): string => (other ? folded.replace(other, " ") : folded);
    const source = entry[from].find((term) => says(read(whole), term));
    if (!source || known.has(fold(source))) continue;
    if (entry.cues) {
      const near = all.some((s, i) => says(read(s), source) && entry.cues!.some((cue) => [all[i - 1], s, all[i + 1]].some((x) => x !== undefined && (/^\W/.test(cue) ? x.includes(cue) : new RegExp(`(?<![a-z])${cue}`).test(x)))));
      if (!near) continue;
    }
    known.add(fold(source));
    hits.push({ source, use: entry[to][0]!, avoid: entry.not?.[to] ?? [] });
  }
  // « first aid kit » says more than « first aid »: the longer one stands alone.
  return hits.filter((h) => !hits.some((o) => o !== h && o.source.length > h.source.length && says(fold(o.source), h.source) && !says(whole.replaceAll(fold(o.source), " "), h.source)));
}
