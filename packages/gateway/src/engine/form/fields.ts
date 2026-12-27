import { blockText, type Block, type FormField } from "@cocoon/shared";
import { ANY_BOX, blanksIn, isBlank, type Blank } from "./blanks.js";
import { follow, type Met } from "./about.js";
import { askedBy, isDate, isForOffice, isPersonal, isWhom, type Asked } from "./labels.js";
import type { Share } from "./split.js";
import { roleOf } from "./whom.js";

export interface Field extends Blank {
  /** Its paragraph or its table; in a PDF, its own name. */
  blockId: string;
  pdf?: FormField;
  /** In a table: its cell, and the label beside or above it. */
  cell?: { row: number; col: number };
  beside?: string;
  /** What the form asks, in its own words. */
  label: string;
  /** The question that it is, and about whom. */
  asked: Asked | null;
  /** The line before it that said about whom: « Emergency contact ». */
  about: string;
  /** Asked before under the same title: nothing says whose it is. */
  again: boolean;
  /** « Phone 2 »; `ofPerson`: « Parent 2 – Phone ». */
  nth?: number;
  ofPerson?: true;
  /** « Name », at the head of a later page: asked once more, as on the first one. */
  head?: true;
  /** « 819 » « 555 » « 0142 »: the digits that it takes, of a number that others share. */
  digits?: Share["digits"];
  /** The title it stands under: « Emergency contact ». */
  part: string;
  /** Rows to fill under headings: nothing says which row is whose. */
  list?: boolean;
  /** For the person alone: a signature, a consent, a box to tick. */
  personal?: boolean;
}

/** Cells that are the other half of a merged one, by block: « 2:1 ». Nobody can write there. */
export type Halves = Readonly<Record<string, readonly string[]>>;

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();
const named = (text: string): string => oneLine(text).replace(/^[\s,;.)/|–—-]+|[\s:;,/|(–—-]+$/g, "");
const known = (text: string): boolean => askedBy(text)?.known ?? false;
/** A short line that ends as a title does. */
const introduces = (text: string): boolean => /:\s*$/.test(text) && oneLine(text).length <= 80;
/** Boxes stand for themselves, one for each line or cell. */
const boxLabel = (text: string): string => named(text.replace(new RegExp(ANY_BOX.source, "g"), " "));

/** « Name: Marie Roy  Phone: »: the first is answered already, the second asks. */
function lastLabel(text: string): string {
  const words = text.trimEnd().replace(/[\s:]+$/, "");
  if (!words.includes(":")) return named(words);
  const last = words.split(/\t+| {2,}|\u00a0{2,}| \| /).at(-1)!;
  if (!last.includes(":")) return named(last);
  const tail = words.slice(words.lastIndexOf(":") + 1).trim().split(/\s+/).slice(-5);
  const from = tail.findIndex((_, i) => known(tail.slice(i).join(" ")));
  return from > 0 ? named(tail.slice(from).join(" ")) : named(words);
}

const JOINS = /^(?:between|and|by|to|entre|et|par|à)$/i;

/** The words that say what a blank is for: before it, else after it in brackets. */
function around(text: string, blanks: readonly Blank[], i: number): string {
  const { from, to, says } = blanks[i]!;
  if (says) return named(says);
  const start = Math.max(blanks[i - 1]?.to ?? 0, text.lastIndexOf("\n", from - 1) + 1);
  const before = lastLabel(text.slice(start, from).replace(/^\s*\([^)]{0,60}\)/, ""));
  const end = text.indexOf("\n", to);
  const rest = text.slice(to, blanks[i + 1]?.from ?? (end < 0 ? undefined : end));
  // « Between ____ (the landlord) and ____ (the tenant) ».
  const inBrackets = /^\s*\(([^()]{2,60})\)/.exec(rest)?.[1];
  if (/[\p{L}]/u.test(before)) return inBrackets && JOINS.test(before) ? named(inBrackets) : before;
  return named(rest.replace(/^[\s(]+|[)\s]+$/g, ""));
}

type Meet = (label: string, part: string) => Met;
const UNSAID = { asked: null, about: "", again: false };
const MOST_LABELS = 40;

/** « Emergency contact: Luc Roy  Phone: »: the answered ones say whom the next is about. The last is left to its blank. */
function meetAnswered(text: string, part: string, meet: Meet): void {
  const colons = [...text.matchAll(/:(?=\s*\S)/g)].slice(0, MOST_LABELS);
  for (const { index } of colons) meet(lastLabel(text.slice(Math.max(0, index - 160), index)), part);
}

function inText(block: Exclude<Block, { type: "table" | "image" }>, near: { label: string }, part: string, meet: Meet): Field[] {
  const text = blockText(block);
  const blanks = blanksIn(text, block.runs);
  const base = { blockId: block.id, part, ...UNSAID };
  if (ANY_BOX.test(text)) return [{ ...base, from: 0, to: 0, label: boxLabel(text), personal: true }];
  // « I, ____, declare that… »: a sentence that one signs.
  const sworn = isPersonal(text) && text.length > 60;
  const out = blanks.map((blank, i): Field => {
    const label = around(text, blanks, i) || near.label;
    meetAnswered(text.slice(blanks[i - 1]?.to ?? 0, blank.from), part, meet);
    return { ...base, ...blank, label, ...meet(label, part), ...(sworn || isPersonal(label) ? { personal: true } : {}) };
  });
  meetAnswered(text.slice(blanks.at(-1)?.to ?? 0), part, meet);
  return out;
}

/** A label is short and says no value: « Phone », not « 514 555-0199 ». */
const isLabel = (text: string): boolean => /\p{L}{2}/u.test(text) && oneLine(text).length <= 160 && !blanksIn(text).some((one) => !one.loose);

/** « Item | Date | Amount », not « First name | Marie | Last name | Roy ». */
export const isHeading = (line: readonly string[]): boolean =>
  line.length > 1 && line.slice(1).every((cell) => cell.trim() && !ANY_BOX.test(cell)) && (!line[0]!.trim() || (isLabel(line[0]!) && (!known(line[0]!) || line.slice(1).every(known))));

function inTable(block: Extract<Block, { type: "table" }>, halves: readonly string[], above: string, meet: Meet, start: () => void): Field[] {
  const grid = [block.headers, ...block.rows];
  const hidden = new Set(halves);
  const isHalf = (row: number, col: number): boolean => hidden.has(`${row}:${col}`);
  const free = (row: number, col: number): boolean => isBlank(grid[row]?.[col] ?? "x") && !isHalf(row, col);
  const out: Field[] = [];
  let part = above;
  let heads: string[] | null = null;
  let listed = false;
  const met = new Map<string, Met>();
  const metAt = (row: number, col: number): Met => {
    const key = `${row}:${col}`;
    if (!met.has(key)) met.set(key, meet(grid[row]![col]!, part));
    return met.get(key)!;
  };
  grid.forEach((line, row) => {
    const words = line.flatMap((cell, col) => (cell.trim() ? [col] : []));
    const base = { blockId: block.id, ...UNSAID };
    const first = line[0]!.trim() && isLabel(line[0]!) ? line[0]! : "";
    if (first && words.length === 1 && line.length > 1) {
      const wide = line.every((_, col) => col === 0 || isHalf(row, col));
      if (wide || isForOffice(first) || isWhom(first)) {
        part = named(first);
        start();
      }
      // « Father » before rows about him, where his name is asked.
      const next = grid.slice(row + 1).findIndex((other) => other.some((cell) => cell.trim() && isWhom(cell)));
      const about = grid.slice(row + 1, next < 0 ? undefined : row + 1 + next).flat();
      if (wide || (isWhom(first) && about.some((cell) => /^(?:first |last )?name$/.test(askedBy(cell)?.key ?? "")))) return;
    }
    if (line.length > 2 && isHeading(line)) {
      [heads, listed] = [line, false];
      return;
    }
    const over = grid[row - 1];
    if (!words.length && over) {
      const rows = grid.slice(row).findIndex((other) => other.some((cell) => cell.trim()));
      const labels = over.every((cell) => !cell.trim() || (isLabel(cell) && !blanksIn(cell).length)) && over.some((cell) => cell.trim());
      if (!labels || listed) return;
      if (rows === 1 || (rows < 0 && row === grid.length - 1)) {
        over.forEach((cell, col) => {
          if (cell.trim() && free(row, col)) out.push(kept({ ...base, part, from: 0, to: 0, cell: { row, col }, label: named(cell), beside: cell, ...metAt(row - 1, col) }));
        });
      } else {
        listed = true;
        out.push({ ...base, part, from: 0, to: 0, cell: { row, col: 0 }, label: over.map(named).filter(Boolean).join(", "), list: true });
      }
      return;
    }

    let value = false;
    line.forEach((cell, col) => {
      const at = { ...base, part, cell: { row, col } };
      const left = line.slice(0, col).findLastIndex((other) => other.trim());
      const beside = left >= 0 && isLabel(line[left]!) ? line[left]! : "";
      if (ANY_BOX.test(cell)) {
        const own = boxLabel(cell);
        out.push({ ...at, from: 0, to: 0, label: beside && own.length < 30 ? named(beside) : own, personal: true });
        return;
      }
      const heading = heads?.[col]?.trim() && first && col > 0 ? heads[col]! : "";
      const label = heading ? `${named(heading)} (${named(first)})` : named(beside);
      const more = (): Partial<Field> => (heading ? { ...meet(`${named(heading)} ${named(first)}`, part), beside: first } : { beside, ...(left >= 0 ? metAt(row, left) : {}) });
      const blanks = blanksIn(cell);
      blanks.forEach((blank, i) => {
        const own = around(cell, blanks, i);
        out.push(kept({ ...at, ...blank, label: own || label, ...(own ? meet(own, part) : more()) }));
      });
      // « Spouse | Luc Roy »: the label says whom the next rows are about, its answer does not.
      if (cell.trim() && !blanks.some((one) => !one.loose)) {
        if (value && !known(cell)) value = false;
        else if (isLabel(cell)) {
          metAt(row, col);
          value = true;
        }
      }
      // The first free cell after a label is its answer; the next ones only when a heading says what they are.
      const next = left >= 0 && line.slice(left + 1, col).every((_, i) => isHalf(row, left + 1 + i));
      if (!blanks.length && free(row, col) && (heading || (beside && next))) out.push(kept({ ...at, from: 0, to: 0, label, ...more() }));
    });
  });
  return out;
}

const kept = (field: Field): Field => (isPersonal(field.label) ? { ...field, personal: true } : field);

/** Every place of a form that is to be filled, in reading order. */
export function fieldsOf(blocks: readonly Block[], halves: Halves = {}): Field[] {
  const out: Field[] = [];
  let part = "";
  const { meet, start } = follow();
  const textAt = (i: number): string => {
    const block = blocks[i];
    return !block || block.type === "table" || block.type === "image" ? "" : blockText(block);
  };
  const title = (text: string): string => (text && oneLine(text).length <= 60 && !blanksIn(text).some((one) => !one.loose) && !/[.!?]\s*$/.test(text) ? named(text) : "");
  blocks.forEach((block, i) => {
    if (block.type === "image") return;
    if (block.type === "table") {
      out.push(...inTable(block, halves[block.id] ?? [], part, meet, start));
      return;
    }
    const text = blockText(block);
    const next = blocks[i + 1];
    if (block.type === "heading" || (introduces(text) && next?.type === "table") || (!blanksIn(text).length && title(text) && (isWhom(text) || isForOffice(text)))) {
      part = named(text);
      start();
      return;
    }
    // « (address) » or « Signature » stands under its line; any other name stands above.
    const [over, under] = [textAt(i - 1), textAt(i + 1)];
    const below = /^\s*\(/.test(under) || isPersonal(under) ? title(under.replace(/^\s*\(|\)\s*$/g, "")) : "";
    out.push(...inText(block, { label: below || (/^\s*\(/.test(over) ? "" : title(over)) }, part, meet));
  });
  return settled(out);
}

/** The date beside a signature is the day one signs. « Town: » alone is a question when it is one of the usual ones. */
export const settled = (fields: readonly Field[]): Field[] =>
  fields
    .map(({ loose, ...field }): Field => (loose && !askedBy(field.label)?.known ? { ...field, loose } : field))
    .filter((field) => !isForOffice(field.part) && !isForOffice(field.label))
    .map((field, i, all) => (!field.personal && isDate(field.label) && all.some((other, j) => Math.abs(i - j) <= 2 && other.personal && isPersonal(other.label)) ? { ...field, personal: true } : field));
