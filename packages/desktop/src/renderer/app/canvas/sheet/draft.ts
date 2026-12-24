import { readRange, type Range } from "./range.js";

/** What is being typed, shown in the cell and in the field at the top at once. */
export interface Draft {
  text: string;
  /** `type`: begun by typing, so that an arrow moves on. `edit`: F2 or a double press, an arrow moves in the text. */
  mode: "type" | "edit";
  /** The part of the text written by pressing a cell; the next press replaces it. */
  point?: { from: number; to: number };
}

export interface Reference { range: Range; text: string }

const REFERENCE = /"(?:[^"]|"")*"?|(?<![\w.!])\$?[A-Z]{1,3}\$?\d{1,7}(?::\$?[A-Z]{1,3}\$?\d{1,7})?(?![\w(!.])/gi;

/** The cells of this sheet that a formula names, each once, in its order. */
export function references(text: string): Reference[] {
  if (!text.startsWith("=")) return [];
  const found = new Map<string, Reference>();
  for (const [part] of text.matchAll(REFERENCE)) {
    if (part.startsWith('"')) continue;
    const range = readRange(part);
    const key = part.replace(/\$/g, "").toUpperCase();
    if (range && !found.has(key)) found.set(key, { range, text: key });
  }
  return [...found.values()];
}

/** Can a pressed cell be written here? After « ( », a comma, an operator, or over the last one. */
export function canPoint(draft: Draft, caret: number): boolean {
  if (!draft.text.startsWith("=")) return false;
  if (draft.point && draft.point.to === caret) return true;
  return /[=(,;+\-*/^&<>:]\s*$/.test(draft.text.slice(0, caret));
}

export function pointAt(draft: Draft, caret: number, name: string): Draft {
  const from = draft.point && draft.point.to === caret ? draft.point.from : caret;
  return { ...draft, text: draft.text.slice(0, from) + name + draft.text.slice(caret), point: { from, to: from + name.length } };
}

/** « =SUM(B2:B5 » is finished by its closing bracket, as every spreadsheet does. */
export function finished(text: string): string {
  if (!text.startsWith("=")) return text;
  const bare = text.replace(/"(?:[^"]|"")*"/g, "");
  const open = (bare.match(/\(/g)?.length ?? 0) - (bare.match(/\)/g)?.length ?? 0);
  return open > 0 ? text + ")".repeat(open) : text;
}

/** The letters of a function being typed just before the caret. */
export function functionToken(text: string, caret: number): string | null {
  if (!text.startsWith("=")) return null;
  const before = text.slice(0, caret);
  if ((before.match(/"/g)?.length ?? 0) % 2) return null;
  return /(?:^=|[(,;+\-*/^&<>=\s])([A-Z][A-Z.]*)$/i.exec(before)?.[1].toUpperCase() ?? null;
}

export function takeFunction(text: string, caret: number, token: string, name: string): { text: string; caret: number } {
  const from = caret - token.length;
  const after = text.slice(caret);
  return { text: `${text.slice(0, from)}${name}(${after.startsWith("(") ? after.slice(1) : after}`, caret: from + name.length + 1 };
}
