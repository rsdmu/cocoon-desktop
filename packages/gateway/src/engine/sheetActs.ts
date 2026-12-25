import { parseA1, type A1Range } from "@cocoon/shared";
import { fold } from "./language.js";
import { parseLine } from "./protocol.js";

/**
 * Work on a sheet that is there. The model says what to do in a line; code copies a formula down,
 * sorts, picks the rows of a new tab, adds up. No model is trusted with twenty addresses in a row.
 */
export type SheetAct =
  | { act: "cell"; sheet: string | null; at: A1Range; value: string }
  /** Without a value: what stands in its first row goes down. */
  | { act: "fill"; sheet: string | null; at: A1Range; value: string }
  | { act: "sort"; sheet: string | null; at: A1Range; keys: Key[] }
  /** `end`: the last row to add up, when the line names rows. */
  | { act: "total"; sheet: string | null; columns: number[]; end: number | null }
  | { act: "copy"; sheet: string | null; at: A1Range; name: string; where: string | null; keys: Key[] };

export interface Key { col: number; down: boolean }

const SHEET = String.raw`(?:'?([^'!:=]{1,64}?)'?!)?`;
const AREA = String.raw`\$?([A-Z]{1,2}\$?\d{1,5}(?:\s*(?::|TO|À)\s*\$?[A-Z]{1,2}\$?\d{1,5})?)`;
const LEAD = /^[\s>*`#•-]*/;
const FILL = new RegExp(String.raw`^(?:FILL|REMPLIR|REMPLISSEZ)\s+${SHEET}${AREA}\s*(?:(?::|WITH:?|AVEC:?|(?==))\s*(.*))?$`, "i");
/** « FILL I2:I7 » with its formula on the next line. */
const FORMULA_BELOW = /^([\s>*`#•-]*(?:FILL|REMPLIR|REMPLISSEZ|CELL|CELLULE)\b[^\n=]*\d)[\s*`:]*\n[\s`]*(?==)/gim;
/** « F4: =B4*2 », without its first word. With an arrow, it repeats what was told to the model. */
const BARE = new RegExp(String.raw`^${AREA}\s*:\s*(=[^→]+)$`);
const SORT = new RegExp(String.raw`^(?:SORT|TRIER|TRIEZ)\s+${SHEET}${AREA}\s+(?:BY|PAR)\s*:?\s+(.+)$`, "i");
const TOTAL = new RegExp(String.raw`^TOTAL\s*:?\s+${SHEET}((?:[A-Z]{1,2}\d{0,5}\s*(?:,|:|and|et|AND|&)?\s*){1,12})$`);
const COPY = new RegExp(String.raw`^(?:COPY|COPIER|COPIEZ)\s+${SHEET}${AREA}\s+(?:TO|VERS|DANS)\s+(.+?)(?:\s+(?:WHERE|IF|SI|OÙ)\s*:?\s+(=?.+?))?(?:\s+(?:SORT(?:ED)?\s+BY|TRI(?:ER|É)?\s+PAR)\s*:?\s+(.+))?$`, "i");
/** « (nothing to add here) »: a word to the reader of the lines, not to the reader of the sheet. */
const REMARK = /^\((?:nothing|none|no|not|unchanged|rien|aucune?|pas|inchangee?)\b.*\)$/;

const areaOf = (raw: string): A1Range | null => parseA1(raw.replace(/\s*(?::|\bTO\b|À)\s*/i, ":").replace(/\$/g, "").toUpperCase());

function keysOf(raw: string): Key[] {
  return raw.split(/,|;|\bthen\b|\bpuis\b|\band\b|\bet\b/i).flatMap((part) => {
    const m = /^\s*(?:column|colonne)?\s*([A-Z]{1,2})\b(.*)$/.exec(part.replace(/`/g, ""));
    const at = m && parseA1(`${m[1]}1`);
    return at ? [{ col: at.startCol, down: /desc|décr|decr|z-a|largest|newest|plus (?:grand|récent)/i.test(m![2]!) }] : [];
  });
}

/** « C, E », « C:G », « I2:J7 ». */
function columnsOf(raw: string): number[] {
  const spans = raw.replace(/\s*:\s*/g, ":").replace(/\b(?:and|et|AND)\b|&|,|\s+/g, " ").trim().split(/\s+/);
  return [...new Set(spans.flatMap((span) => {
    const [from, to = from] = span.replace(/\d/g, "").split(":").map((letters) => parseA1(`${letters}1`)?.startCol);
    return from === undefined || to === undefined ? [] : Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
  }))];
}

function readLine(raw: string): SheetAct | null {
  const line = raw.replace(LEAD, "").replace(/\*\*/g, "").replace(/[`\s]+$/, "");
  let m = FILL.exec(line);
  let at = m && areaOf(m[2]!);
  if (m && at) return { act: "fill", sheet: m[1] ?? null, at, value: (m[3] ?? "").replace(/^`/, "") };
  m = SORT.exec(line);
  at = m && areaOf(m[2]!);
  if (m && at) return { act: "sort", sheet: m[1] ?? null, at, keys: keysOf(m[3]!) };
  m = TOTAL.exec(line);
  if (m) {
    const end = /:\s*[A-Z]{1,2}(\d+)\s*$/.exec(m[2]!);
    return { act: "total", sheet: m[1] ?? null, columns: columnsOf(m[2]!), end: end ? Number(end[1]) - 1 : null };
  }
  m = COPY.exec(line);
  at = m && areaOf(m[2]!);
  if (m && at) return { act: "copy", sheet: m[1] ?? null, at, name: m[3]!.replace(/^["'«“\s]+|["'»”\s]+$/g, ""), where: m[4] ?? null, keys: m[5] ? keysOf(m[5]) : [] };
  m = BARE.exec(line);
  at = m && areaOf(m[1]!);
  if (m && at) return { act: at.endRow > at.startRow ? "fill" : "cell", sheet: null, at, value: m[2]!.trim() };
  const cell = parseLine(raw);
  at = cell?.act === "cell" ? parseA1(cell.ref) : null;
  if (cell?.act !== "cell" || !at) return null;
  const value = cell.value.replace(/^`|`$/g, "").replace(/^"(.*)"$/, "$1");
  return REMARK.test(fold(value)) ? null : { act: "cell", sheet: cell.sheet, at, value };
}

const alone = (act: SheetAct): boolean => act.act === "fill" && act.at.startRow === act.at.endRow;

/** « FILL D7: … », « FILL D8: … »: with other lines for the same column under it, each is for its own cell and none goes down. */
function apart(acts: SheetAct[]): SheetAct[] {
  return acts.map((act) => {
    if (act.act !== "fill" || !alone(act)) return act;
    const others = acts.some((other) => other !== act && (other.act === "cell" || other.act === "fill") && other.sheet === act.sheet && other.at.startCol === act.at.startCol
      && (alone(other) || (other.act === "cell" && other.at.startRow > act.at.startRow)));
    return others ? { ...act, act: "cell" } : act;
  });
}

export function sheetActs(full: string): SheetAct[] {
  return apart(full.replace(FORMULA_BELOW, "$1: ").split("\n").flatMap((raw) => readLine(raw) ?? []));
}

/** What a line is about: a second line about the same thing corrects the first. */
function about(act: SheetAct): string {
  const { sheet } = act;
  if (act.act === "copy") return `copy ${act.name}`;
  if (act.act === "total") return `total ${sheet} ${act.columns.join()}`;
  return `${act.act === "sort" ? "sort" : "cells"} ${sheet} ${Object.values(act.at).join()}`;
}

const within = (act: SheetAct, area: SheetAct): boolean =>
  area.act === "fill" && (act.act === "cell" || act.act === "fill") && act.sheet === area.sheet && act.at.startCol >= area.at.startCol && act.at.endCol <= area.at.endCol && act.at.startRow >= area.at.startRow && act.at.startRow <= area.at.endRow;

/**
 * The lines of a second try stand where those they correct stood: the total or the sort that came
 * after them finds the right figures.
 */
export function mended(first: SheetAct[], second: SheetAct[]): SheetAct[] {
  const slots = first.map((act) => [act]);
  const last: SheetAct[] = [];
  for (const act of second) {
    const over = slots.find(([old]) => about(old!) === about(act));
    if (over) over[0] = act;
    else (slots.find(([old]) => within(act, old!)) ?? last).push(act);
  }
  return [...slots.flat(), ...last];
}
