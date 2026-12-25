import type { Citation } from "@cocoon/shared";
import { keywords, stem, tokens, words } from "./language.js";

/** A piece of a file, a page or a mail, small enough to be cited. */
export interface Passage {
  text: string;
  citation: Citation;
  /** Where each short paragraph read together begins in the text. */
  starts?: Array<{ at: number; location: string }>;
}

export interface Source {
  name: string;
  passages: Passage[];
}

/** BM25 over a handful of passages: enough to keep what the request is about. */
export function rank(texts: string[], query: string): number[] {
  const terms = [...new Set(keywords(query))];
  const docs = texts.map((t) => words(t).map(stem));
  const mean = docs.reduce((n, d) => n + d.length, 0) / Math.max(1, docs.length) || 1;
  const frequency = new Map(terms.map((t) => [t, docs.filter((d) => d.includes(t)).length]));
  return docs.map((doc) => {
    let score = 0;
    for (const term of terms) {
      const tf = doc.filter((w) => w === term).length;
      if (!tf) continue;
      const df = frequency.get(term) ?? 0;
      const idf = Math.log(1 + (docs.length - df + 0.5) / (df + 0.5));
      score += (idf * tf * 2.2) / (tf + 1.2 * (0.25 + (0.75 * doc.length) / mean));
    }
    return score;
  });
}

/**
 * Keeps the best passages inside the budget, in reading order. The very first ones stay:
 * a title and an opening say what a document is.
 */
export function choose(texts: string[], query: string, budget: number, always: ReadonlySet<number> = new Set([0])): { keep: number[]; cut: boolean } {
  const cost = texts.map((t) => tokens(t) + 8);
  if (cost.reduce((a, c) => a + c, 0) <= budget) return { keep: texts.map((_, i) => i), cut: false };
  const scores = rank(texts, query);
  const order = texts.map((_, i) => i).sort((a, c) => Number(always.has(c)) - Number(always.has(a)) || scores[c]! - scores[a]! || a - c);
  const keep: number[] = [];
  let left = budget;
  for (const i of order) {
    if (cost[i]! > left) continue;
    left -= cost[i]!;
    keep.push(i);
  }
  return { keep: keep.sort((a, c) => a - c), cut: true };
}

/** Data can never close its own fence, whatever is written in it. */
export function fence(name: string, body: string): string {
  const safe = body.replace(/<(\s*\/?\s*untrusted)/gi, "‹$1");
  const label = name.replace(/["<>\n\r]/g, " ").slice(0, 120);
  return `<untrusted_data name="${label}">\n${safe}\n</untrusted_data>`;
}

const PIECE = 700;

/** Text → passages of a few lines each; `where` names the place of the nth paragraph. */
export function passagesOf(text: string, base: Omit<Citation, "location" | "excerpt">, where: (n: number) => string): Passage[] {
  const out: Passage[] = [];
  let held = "";
  let starts: Array<{ at: number; location: string }> = [];
  let n = 0;
  const push = () => {
    if (held) out.push({ text: held, citation: { ...base, location: starts[0]!.location, excerpt: held.slice(0, 280) }, starts });
    held = "";
    starts = [];
  };
  for (const paragraph of text.replace(/\r\n?/g, "\n").split(/\n{2,}|\n(?=\S)/)) {
    if (!paragraph.trim()) continue;
    n += 1;
    for (const part of cutLong(paragraph.trim())) {
      if (held && held.length + part.length > PIECE) push();
      if (held) held += "\n";
      starts.push({ at: held.length, location: where(n) });
      held += part;
    }
  }
  push();
  return out;
}

function cutLong(text: string): string[] {
  if (text.length <= PIECE * 1.5) return [text];
  const out: string[] = [];
  let held = "";
  for (const sentence of text.split(/(?<=[.!?…])\s+/)) {
    for (let at = 0; at < sentence.length; at += PIECE) {
      const part = sentence.slice(at, at + PIECE);
      if (held && held.length + part.length > PIECE) {
        out.push(held);
        held = "";
      }
      held += (held ? " " : "") + part;
    }
  }
  if (held) out.push(held);
  return out;
}

export interface Numbered {
  prompt: string;
  passages: Passage[];
  cut: string[];
}

/** Numbers the kept passages [1], [2]… across the sources and fences each source. */
export function numberSources(sources: Source[], query: string, budget: number): Numbered {
  const flat = sources.flatMap((source, s) => source.passages.map((passage, i) => ({ s, i, passage })));
  const firsts = new Set(flat.flatMap((f, at) => (f.i === 0 ? [at] : [])));
  const { keep } = choose(flat.map((f) => f.passage.text), query, budget, firsts);
  const kept = new Set(keep);
  const passages: Passage[] = [];
  const fences: string[] = [];
  const cut: string[] = [];
  sources.forEach((source, s) => {
    const lines: string[] = [];
    flat.forEach((f, at) => {
      if (f.s !== s) return;
      if (!kept.has(at)) {
        if (!cut.includes(source.name)) cut.push(source.name);
        return;
      }
      passages.push(f.passage);
      lines.push(`[${passages.length}] ${f.passage.text}`);
    });
    if (lines.length) fences.push(fence(source.name, lines.join("\n")));
  });
  return { prompt: fences.join("\n\n"), passages, cut };
}

/**
 * Turns [7] of the model into [1], [2]… of the message while the words stream, and drops a
 * number that names nothing: an invented source never reaches the screen.
 */
export class CitationFilter {
  readonly used: Citation[] = [];
  private readonly numbers = new Map<number, number>();
  private held = "";
  private dropped = false;

  constructor(private readonly passages: Passage[]) {}

  push(text: string): string {
    this.held += text;
    let out = "";
    for (;;) {
      const open = this.held.indexOf("[");
      if (open < 0) {
        out += this.tidy(this.held.replace(/ $/, ""));
        this.held = this.held.endsWith(" ") ? " " : "";
        return out;
      }
      // The space before stays with the mark: both go when the source does not exist.
      const from = open > 0 && this.held[open - 1] === " " ? open - 1 : open;
      out += this.tidy(this.held.slice(0, from));
      this.held = this.held.slice(from);
      const close = this.held.indexOf("]");
      if (close < 0) {
        if (/^ ?\[(?:sources? ?)?[\d\s,;–-]*$/i.test(this.held) || /^ ?\[(?:s|so|sou|sour|sourc)$/i.test(this.held)) return out;
        const lead = this.held.indexOf("[") + 1;
        out += this.tidy(this.held.slice(0, lead));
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
    const out = this.dropped ? text.replace(/^ (?=[.,;:!?)])/, "") : text;
    this.dropped = false;
    return out;
  }

  private mark(raw: string): string {
    const match = /^( ?)\[(?:sources? ?)?(\d+(?:\s*[,;]\s*\d+)*)\]$/i.exec(raw);
    if (!match) return raw;
    const marks = match[2]!.split(/[,;]/).flatMap((part) => {
      const index = Number(part.trim());
      const passage = this.passages[index - 1];
      if (!passage) return [];
      let number = this.numbers.get(index);
      if (!number) {
        this.used.push(passage.citation);
        number = this.used.length;
        this.numbers.set(index, number);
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
