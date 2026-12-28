import type { Citation } from "@cocoon/shared";
import type { Passage } from "./context.js";
import { keywords } from "./language.js";
import { numbersIn } from "./sheets.js";

/** The sources of an answer. Short paragraphs are read together, as one passage: which of them the words before a mark come from. */

interface Part { location: string; text: string }

function partsOf({ text, starts = [] }: Passage): Part[] {
  const parts: Part[] = [];
  starts.forEach(({ at, location }, i) => {
    const words = text.slice(at, starts[i + 1]?.at).trim();
    // A long paragraph was cut in pieces: they are one place.
    if (parts.at(-1)?.location === location) parts.at(-1)!.text += ` ${words}`;
    else parts.push({ location, text: words });
  });
  return parts;
}

/** « paragraph 2 » and « paragraph 4 »: « paragraphs 2–4 ». */
function through(first: string, last: string): string {
  if (first === last) return first;
  const [, word, from] = /^(\D+?) (\d+)$/.exec(first) ?? [];
  const to = /(\d+)$/.exec(last)?.[1];
  return word && from && to ? `${word}s ${from}–${to}` : first;
}

/** Each number of a text, in the ways it can be read: « 1,250 » is 1250 or 1.25. */
const figuresOf = (text: string): Array<Set<number>> => (text.match(/\d+(?:[\u00a0\u202f ]\d{3}(?!\d)|[.,]\d+)*/g) ?? []).map(numbersIn);

/** Below this share of the best one, a paragraph is not a rival. Nor is it without one of its figures. */
const RIVAL = 0.5;
/** One word in common says nothing sure; a figure or a name says as much as two words. */
const ENOUGH = 2;
/** « in Prince Edward Island »: not the first word of a sentence, which always has its capital. */
const NAME = /(?<=[\p{L}\d,;:)»”] )\p{Lu}[\p{L}’'-]+/gu;

/** The paragraph that holds what was said, or from the first to the last that may hold it. */
function placeOf(passage: Passage, said: string): Citation {
  const parts = partsOf(passage);
  if (parts.length < 2) return passage.citation;
  const names = [...new Set(keywords((said.match(NAME) ?? []).join(" ")))];
  const words = [...new Set(keywords(said))].filter((word) => !/^\d+$/.test(word) && !names.includes(word));
  const figures = figuresOf(said);
  const held = parts.map(({ text }) => {
    const own = new Set(keywords(text));
    const numbers = numbersIn(text);
    return [...[...words, ...names].map((word) => own.has(word)), ...figures.map((ways) => [...ways].some((n) => numbers.has(n)))];
  });
  const says = (k: number): number => (k < words.length ? 1 : ENOUGH);
  const weights = held[0]!.map((_, k) => {
    const often = held.filter((has) => has[k]).length;
    return often ? Math.log(1 + parts.length / often) * says(k) : 0;
  });
  const scores = held.map((has) => has.reduce((sum, yes, k) => sum + (yes ? weights[k]! : 0), 0));
  const best = Math.max(...scores);
  const at = scores.indexOf(best);
  const rivals = (i: number): boolean => scores[i]! > RIVAL * best && held[at]!.every((yes, k) => !yes || k < words.length + names.length || held[i]![k]);
  const common = held[at]!.reduce((n, yes, k) => n + (yes ? says(k) : 0), 0);
  // What stands in another paragraph and not in this one was taken there: a figure, a name, or two words.
  const elsewhere = (has: boolean[]): boolean => has.reduce((n, yes, k) => n + (yes && !held[at]![k] ? says(k) : 0), 0) >= ENOUGH;
  const may = common < ENOUGH ? parts.map((_, i) => i) : parts.flatMap((_, i) => (i === at || rivals(i) || elsewhere(held[i]!) ? [i] : []));
  const [first, last] = [may[0]!, may.at(-1)!];
  return {
    ...passage.citation,
    location: through(parts[first]!.location, parts[last]!.location),
    excerpt: parts.slice(first, last + 1).map(({ text }) => text).join("\n").slice(0, 280),
  };
}

/**
 * Turns [7] of the model into [1], [2]… of the message while the words stream, and drops a
 * number that names nothing: an invented source never reaches the screen.
 */
export class CitationFilter {
  readonly used: Citation[] = [];
  private readonly numbers = new Map<string, number>();
  private held = "";
  /** The words of this line since the last mark, and those that mark stood after. */
  private since = "";
  private told = "";
  private dropped = false;
  private headed = false;
  private readonly heads: string[];

  /** `read`: all that the model was given, when it is more than what the numbers name. */
  constructor(private readonly passages: Passage[], read: readonly Passage[] = passages) {
    this.heads = [...new Set(read.flatMap(({ head }) => head ?? []))];
  }

  push(text: string): string {
    this.held += text;
    let out = "";
    for (;;) {
      const open = this.held.indexOf("[");
      if (open < 0) {
        out += this.follow(this.tidy(this.held.replace(/ $/, "")));
        this.held = this.held.endsWith(" ") ? " " : "";
        return out;
      }
      // The space before stays with the mark: both go when the source does not exist.
      const from = open > 0 && this.held[open - 1] === " " ? open - 1 : open;
      out += this.follow(this.tidy(this.held.slice(0, from)));
      this.held = this.held.slice(from);
      const close = this.held.indexOf("]");
      if (close < 0) {
        if (this.heads.some((head) => head.startsWith(this.held.trimStart())) || /^ ?\[(?:sources? ?)?[\d\s,;–-]*$/i.test(this.held) || /^ ?\[(?:s|so|sou|sour|sourc)$/i.test(this.held)) return out;
        const lead = this.held.indexOf("[") + 1;
        out += this.follow(this.tidy(this.held.slice(0, lead)));
        this.held = this.held.slice(lead);
        continue;
      }
      out += this.tidy(this.mark(this.held.slice(0, close + 1)));
      this.held = this.held.slice(close + 1);
    }
  }

  end(): string {
    const rest = /^ ?\[[^\]]*$/.test(this.held) ? "" : this.held;
    this.held = "";
    return this.tidy(rest);
  }

  /** « word  . » after a dropped mark reads « word. » */
  private tidy(text: string): string {
    if (!text) return text;
    const out = this.headed ? text.replace(/^ /, "") : this.dropped ? text.replace(/^ (?=[.,;:!?)])/, "") : text;
    this.dropped = this.headed = false;
    return out;
  }

  /** What a mark stands for: its sentence. After the full stop, all that was said since the last mark. */
  private saidBefore(): string {
    const since = this.since.trim();
    if (/[\p{L}\d]/u.test(since)) this.told = /[.!?…][*_"»”)]*$/.test(since) ? since : since.split(/(?<=[.!?…])\s+/).at(-1)!;
    this.since = "";
    return this.told;
  }

  /** What went out: a line of its own says nothing of the one before. */
  private follow(text: string): string {
    const line = text.lastIndexOf("\n");
    if (line >= 0) this.told = "";
    this.since = line < 0 ? this.since + text : text.slice(line + 1);
    return text;
  }

  private mark(raw: string): string {
    // Copied by the model: the source says it already.
    if (this.heads.includes(raw.trimStart())) {
      this.headed = !raw.startsWith(" ");
      return "";
    }
    const match = /^( ?)\[(?:sources? ?)?(\d+(?:\s*[,;]\s*\d+)*)\]$/i.exec(raw);
    if (!match) return this.follow(raw);
    const said = this.saidBefore();
    const marks = match[2]!.split(/[,;]/).flatMap((part) => {
      const index = Number(part.trim());
      const passage = this.passages[index - 1];
      if (!passage) return [];
      const citation = placeOf(passage, said);
      const key = `${index} ${citation.location}`;
      let number = this.numbers.get(key);
      if (!number) {
        this.used.push(citation);
        number = this.used.length;
        this.numbers.set(key, number);
      }
      return [`[${number}]`];
    });
    if (!marks.length) {
      this.dropped = true;
      return "";
    }
    return match[1] + [...new Set(marks)].join("");
  }
}
