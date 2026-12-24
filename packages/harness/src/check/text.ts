import type { Both, Brief, Finding, Severity, Span } from "../types.js";

/** Lower case, no accents, straight apostrophes, plain spaces; every offset stays the same. */
export function fold(text: string): string {
  return Array.from({ length: text.length }, (_, i) => {
    const c = text[i];
    if (c === "’" || c === "‘") return "'";
    if (/\s/.test(c)) return c === "\n" ? c : " ";
    return c.normalize("NFD")[0].toLowerCase()[0];
  }).join("");
}

const SMALL = new Set(("the and for with that this from have has are was were will would your you our not but all any can its their they them his her she who what when where which how much many does " +
  "les des une dans pour avec que qui est sont sur par pas aux ces ses son leur leurs nous vous votre vos notre nos elle ils elles mais plus tout tous etre avoir ete quand quel quelle quels quelles combien comment cette").split(" "));

/** The words that carry the meaning, cut to a stem so that a plural still meets its singular. */
export const stems = (text: string): Set<string> =>
  new Set((fold(text).match(/[a-zœæ]{3,}/g) ?? []).filter((w) => !SMALL.has(w)).map((w) => w.slice(0, 6).replace(/(?:es|s|x)$/, "")));

export function overlap(a: Set<string>, b: Set<string>): number {
  if (!a.size) return 0;
  let n = 0;
  for (const word of a) if (b.has(word)) n++;
  return n / a.size;
}

/** Where each sentence stands. A sentence the splitter changed is not placed rather than misplaced. */
export function place(text: string, parts: string[]): Span[] {
  const spans: Span[] = [];
  let from = 0;
  for (const part of parts) {
    const start = part ? text.indexOf(part, from) : -1;
    if (start < 0) continue;
    from = start + part.length;
    const before = spans.at(-1);
    // « … at 9 a.m. [2]. »: the number belongs to the sentence before it.
    if (before && /^(?:\s*\[\d+\])+[\s.!?…]*$/.test(part)) before.end = from;
    else spans.push({ start, end: from });
  }
  return spans;
}

export const wordCount = (text: string): number =>
  (text.replace(/\[\d+\]/g, " ").replace(/[  ]/g, " ").match(/[\p{L}\p{N}][\p{L}\p{N}'’.,-]*/gu) ?? []).length;

export const holding = (spans: Span[], at: Span): Span | undefined => spans.find((s) => at.start < s.end && at.end > s.start);

export function finding(check: string, severity: Severity, remedy: Finding["remedy"], note: Both, span?: Span, fix?: string): Finding {
  return { check, severity, remedy, note, ...(span ? { span } : {}), ...(fix === undefined ? {} : { fix }) };
}

export const allSources = (brief: Brief): string => brief.sources.map((s) => s.text).join("\n");
