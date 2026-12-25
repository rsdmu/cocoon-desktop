/**
 * Answers whose form cannot be wrong. A shape is a grammar for the server and a parser for us:
 * the grammar holds only while the answer is whole, so an answer cut in the middle is refused.
 */
import type { Shape } from "../types.js";

export interface G { readonly gbnf: string; /** Named rules it leans on. */ readonly rules: Readonly<Record<string, string>> }
type Part = G | string;

/** Above this the server refuses a repetition, or quietly makes it endless. */
const MAX_REPEAT = 1500;

const escape = (text: string): string =>
  text.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t");
const lit = (text: string): G => ({ gbnf: `"${escape(text)}"`, rules: {} });
const part = (value: Part): G => (typeof value === "string" ? lit(value) : value);
const joined = (parts: Part[], between: string): G => {
  const all = parts.map(part);
  return { gbnf: `(${all.map((one) => one.gbnf).join(between)})`, rules: Object.assign({}, ...all.map((one) => one.rules)) as Record<string, string> };
};

/** A name made from the content: the same part gives the same rule, and a repetition counts it once. */
function named(value: G): G {
  let hash = 2166136261;
  for (let i = 0; i < value.gbnf.length; i += 1) hash = Math.imul(hash ^ value.gbnf.charCodeAt(i), 16777619);
  const name = `r${(hash >>> 0).toString(36)}x${value.gbnf.length}`;
  return { gbnf: name, rules: { ...value.rules, [name]: value.gbnf } };
}

const bounded = (n: number): number => Math.max(1, Math.min(MAX_REPEAT, Math.floor(n)));

export const g = {
  lit,
  oneOf: (...parts: Part[]): G => joined(parts, " | "),
  seq: (...parts: Part[]): G => joined(parts, " "),
  many(item: Part, min: number, max: number, separator = ""): G {
    if (max < 1 || min > max) throw new RangeError("A repetition needs min ≤ max and max ≥ 1");
    const one = named(part(item));
    const next = separator ? named(joined([separator, one], " ")) : one;
    const low = Math.max(0, min - 1);
    const rest = max > 1 ? ` ${next.gbnf}{${low},${bounded(max - 1)}}` : "";
    return { gbnf: `(${one.gbnf}${rest})${min === 0 ? "?" : ""}`, rules: { ...one.rules, ...next.rules } };
  },
  /** One line of text that says something: it cannot start with a space. */
  line: (maxChars: number, never = ""): G => named({ gbnf: `[^ \\t\\r\\n${never}] [^\\r\\n${never}]{0,${bounded(maxChars - 1)}}`, rules: {} }),
  int: (maxDigits: number): G => named({ gbnf: `"-"? [0-9]{1,${bounded(maxDigits)}}`, rules: {} }),
};

export function compile(root: G): string {
  return [`root ::= ${root.gbnf}`, ...Object.entries(root.rules).map(([name, rule]) => `${name} ::= ${rule}`)].join("\n");
}

const unique = <T>(values: readonly T[]): T[] => [...new Set(values)];
/** Characters to tokens, with room: French on a small tokenizer runs near three characters a token. */
const tokensFor = (chars: number): number => Math.ceil(chars / 2.5) + 8;

/** One of these words. `none` is offered too: without a way out, a grammar forces an invention. */
export function choice<T extends string>(ids: readonly T[]): Shape<T | "none">;
export function choice<T extends string>(ids: readonly T[], options: { none: false }): Shape<T>;
export function choice(ids: readonly string[], options: { none?: boolean } = {}): Shape<string> {
  const all = unique(options.none === false ? ids : [...ids, "none"]);
  if (!all.length) throw new RangeError("A choice needs at least one word");
  return {
    grammar: compile(g.oneOf(...all)),
    parse: (text) => all.find((id) => id === text.trim()),
    maxTokens: tokensFor(Math.max(...all.map((id) => id.length))),
    ask: `Answer with exactly one of these and nothing else: ${all.join(", ")}`,
  };
}

/** « 1, 3 » or « none »: only sources that are really in the prompt. */
export function sourceIds(ids: readonly string[], max: number): Shape<string[]> {
  const known = unique(ids);
  const count = Math.min(Math.max(1, max), known.length);
  const root = known.length ? g.oneOf(g.many(g.oneOf(...known), 1, count, ", "), "none") : lit("none");
  return {
    grammar: compile(root),
    parse(text) {
      const trimmed = text.trim();
      if (trimmed === "none") return [];
      const found = trimmed.split(/\s*,\s*/);
      return found.every((id) => known.includes(id)) && found.length <= count ? unique(found) : undefined;
    },
    maxTokens: tokensFor(count * (Math.max(4, ...known.map((id) => id.length)) + 2)),
    ask: `Answer only with ids from this list, separated by commas, or none: ${known.join(", ")}`,
  };
}

/** `id: text`, one line for every id, in order: none can be forgotten, none can be added. `never`: marks that cannot be written. */
export function lines(ids: readonly string[], maxChars: number, never = ""): Shape<Array<{ id: string; text: string }>> {
  const all = unique(ids);
  if (!all.length) throw new RangeError("Lines need at least one id");
  const limit = bounded(maxChars);
  const line = g.line(limit, never);
  return {
    grammar: compile(g.seq(...all.flatMap((id, index) => [`${index ? "\n" : ""}${id}: `, line]))),
    parse(text) {
      const rows = text.trim().split(/\r?\n/);
      if (rows.length !== all.length) return undefined;
      const read = rows.map((row, index) => {
        const head = `${all[index]}: `;
        return row.startsWith(head) ? { id: all[index]!, text: row.slice(head.length).trim() } : undefined;
      });
      // A text that fills its line to the brim was cut by the grammar, not ended by the model.
      return read.every((row) => row !== undefined && row.text.length > 0 && [...row.text].length < limit)
        ? (read as Array<{ id: string; text: string }>)
        : undefined;
    },
    maxTokens: tokensFor(all.reduce((sum, id) => sum + id.length + 3 + limit, 0)),
  };
}

/** Only labels that speak of the work: « Voici l’horaire : » is part of a text. */
const LABEL = /^(?:(?:here is|voici) )?(?:(?:the|la|le|your|votre) )?(?:translation|traduction|translated (?:sentence|text)|corrected (?:sentence|text|version)|(?:phrase|texte|version) (?:corrigée?|traduite?|demandée?))[^:.]{0,30}?\s?:\s+/i;
const MARKS = ["*", "`", "#", ">", "(", "«", "“", '"'];

/**
 * One line that takes the place of another, and nothing around it. A small model asked for a sentence
 * likes to add bold, quotation marks and a report; the marks the old line did not have cannot be written.
 */
export function inPlaceOf(old: string, out: "en" | "fr"): Shape<string> {
  const never = ["*", "`"].filter((mark) => !old.includes(mark)).join("");
  const first = MARKS.filter((mark) => !old.trimStart().startsWith(mark)).join("");
  const limit = bounded(Math.max(120, old.length * 2.5));
  const set = (marks: string): string => marks.replace(/"/g, '\\"');
  return {
    grammar: compile({ gbnf: `[^ \\t\\r\\n${set(first)}] [^\\r\\n${set(never)}]{0,${limit - 1}}`, rules: {} }),
    parse(answer) {
      const line = answer.trim();
      const bare = old.includes(":") ? line : line.replace(LABEL, "");
      return bare && !bare.includes("\n") && [...line].length < limit ? bare : undefined;
    },
    maxTokens: tokensFor(limit),
    ask: out === "fr" ? "Répondez par ce texte seul, sur une ligne, sans titre, sans guillemets ajoutés et sans commentaire." : "Reply with that text alone, on one line, with no title, no added quotation marks and no comment.",
  };
}

/** « Answer: » in front of the answer. */
const ANSWER = /^(?:(?:short |final |direct )?answer|réponse(?: courte| finale| directe)?)\s?:\s+/i;

/**
 * An answer in one plain paragraph. Asked for three sentences, a small model gives them, then titles,
 * a list of its proofs and a second version: with no second line and no marks, only the answer is left.
 */
export function paragraph(maxChars: number, out: "en" | "fr"): Shape<string> {
  const limit = bounded(maxChars);
  return {
    grammar: compile({ gbnf: `[^ \\t\\r\\n*\`#>|•-] [^\\r\\n*\`|]{0,${limit - 1}}`, rules: {} }),
    parse(answer) {
      const line = answer.trim().replace(ANSWER, "");
      if (!line || line.includes("\n")) return undefined;
      if ([...answer.trim()].length < limit) return line;
      // It filled its room: what stands before the last full stop is whole.
      const end = Math.max(...[...line.matchAll(/[.!?](?:\s?\[\d+\])*(?=\s)/g)].map((m) => m.index + m[0].length), 0);
      return end ? line.slice(0, end) : undefined;
    },
    maxTokens: tokensFor(limit),
    ask: out === "fr" ? "Répondez en un seul paragraphe de texte simple, sans titre, sans liste, sans gras et sans commentaire." : "Reply in one paragraph of plain text, with no title, no list, no bold and no comment.",
  };
}

/** What a plain text does not need, and the words of a request that ask for it. */
const PAGE_MARKS: Array<{ mark: string; held: RegExp; asked?: RegExp }> = [
  { mark: "#", held: /^\s*#/m, asked: /(?<!\p{L})(?:titles?|titres?|headings?|headlines?|sections?|rubriques?|markdown)(?!\p{L})/iu },
  { mark: "|", held: /^\s*\|/m, asked: /(?<!\p{L})(?:tables?|tableaux?|columns?|colonnes?|markdown)(?!\p{L})/iu },
  { mark: "**", held: /\*\*/, asked: /(?<!\p{L})(?:bold|gras|markdown)(?!\p{L})/iu },
  { mark: "(", held: /^\s*\(/m },
  { mark: ">", held: /^\s*>/m },
  { mark: "`", held: /`/ },
  { mark: "<", held: /</ },
];

/**
 * A text as a person types it: paragraphs and « - » lists. Titles, bold, tables, quoted blocks, rules and a last
 * line in parentheses are where a small model talks about its work; `held` (the text it starts from) or the request may call for them.
 * `head` is the first line of an email: « Subject: ».
 */
export function plainText(held: string, request: string, head = ""): Shape<string> {
  const never = PAGE_MARKS.filter((m) => !m.held.test(held) && !m.asked?.test(request)).map((m) => m.mark);
  const bold = !never.includes("**");
  const anywhere = never.filter((m) => m === "`" || m === "<").join("");
  const first = ["#", "|", "(", ">"].filter((m) => never.includes(m)).join("");
  // One star is a multiplication or a footnote, two are bold.
  const rest = bold ? `[^\\r\\n${anywhere}]*` : `([^\\r\\n*${anywhere}] | "*" [^\\r\\n*${anywhere}])* "*"?`;
  const line = named({ gbnf: `([^ \\t\\r\\n_=~${bold ? "" : "*"}${anywhere}${first}-] | "-" [^\\r\\n${anywhere}-]) ${rest}`, rules: {} });
  return {
    grammar: compile({ gbnf: `${head && `${lit(head).gbnf} [^\\r\\n*${anywhere}]{1,120} "\\n\\n" `}${line.gbnf} ("\\n"{1,2} ${line.gbnf})* "\\n"{0,2}`, rules: line.rules }),
    parse: (answer) => answer.trim() || undefined,
    maxTokens: Infinity,
  };
}

/* ───────── JSON ───────── */

/** The part of JSON schema we compile. Every property is required and comes in the order written. */
export type JsonShape =
  | { type: "object"; properties: Record<string, JsonShape> }
  | { type: "array"; items: JsonShape; minItems?: number; maxItems: number }
  | { type: "string"; enum: readonly string[] }
  | { type: "string"; maxLength: number }
  | { type: "integer" }
  | { type: "number" }
  | { type: "boolean" }
  | { type: "null" };

const DIGITS = 15;
const text = (max: number): G => {
  const char = named({ gbnf: String.raw`[^"\\\x00-\x1F] | "\\" ["\\/nt]`, rules: {} });
  return { gbnf: `("\\"" ${char.gbnf}{0,${bounded(max)}} "\\"")`, rules: char.rules };
};

function grammarOf(schema: JsonShape): G {
  switch (schema.type) {
    case "object": {
      const parts = Object.entries(schema.properties).flatMap(([key, value], index): Part[] => [`${index ? ", " : ""}${JSON.stringify(key)}: `, grammarOf(value)]);
      return g.seq("{", ...parts, "}");
    }
    case "array": return g.seq("[", g.many(grammarOf(schema.items), schema.minItems ?? 0, schema.maxItems, ", "), "]");
    case "string": return "enum" in schema ? g.oneOf(...schema.enum.map((word) => JSON.stringify(word))) : text(schema.maxLength);
    case "integer": return g.int(DIGITS);
    case "number": return g.seq(g.int(DIGITS), { gbnf: '("." [0-9]{1,6})?', rules: {} });
    case "boolean": return g.oneOf("true", "false");
    case "null": return lit("null");
    default: throw new TypeError("This schema cannot be made into a grammar");
  }
}

function fits(value: unknown, schema: JsonShape): boolean {
  switch (schema.type) {
    case "object":
      return typeof value === "object" && value !== null && !Array.isArray(value)
        && Object.entries(schema.properties).every(([key, inner]) => fits((value as Record<string, unknown>)[key], inner));
    case "array":
      return Array.isArray(value) && value.length >= (schema.minItems ?? 0) && value.length <= schema.maxItems && value.every((one) => fits(one, schema.items));
    case "string": return typeof value === "string" && ("enum" in schema ? schema.enum.includes(value) : [...value].length < schema.maxLength);
    case "integer": return Number.isInteger(value);
    case "number": return typeof value === "number";
    case "boolean": return typeof value === "boolean";
    case "null": return value === null;
  }
}

export function json<T>(schema: JsonShape, read: (value: unknown) => T | undefined, maxTokens: number): Shape<T> {
  return {
    grammar: compile(grammarOf(schema)),
    parse(answer) {
      try {
        const value: unknown = JSON.parse(answer);
        return fits(value, schema) ? read(value) : undefined;
      } catch {
        return undefined;
      }
    },
    maxTokens,
  };
}
