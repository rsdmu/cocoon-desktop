import {
  columnName,
  toA1,
  type Cell,
  type Citation,
  type DocOp,
  type Selection,
  type Sheet,
} from "@cocoon/shared";
import { clip, fold, tokens } from "./language.js";
import { choose, type Passage } from "./context.js";

export interface Edit {
  op: DocOp;
  reason?: string;
  /** Where its words were read. */
  sources?: Citation[];
}

export const isNumber = (cell: Cell | undefined): boolean => typeof cell?.value === "number" || (Boolean(cell?.formula) && !cell?.error);
export const isEmpty = (cell: Cell | undefined): boolean => !cell || (!cell.formula && (cell.value === null || cell.value === ""));
export const width = (sheet: Sheet): number => sheet.rows.reduce((w, row) => Math.max(w, row.length), 0);

function show(cell: Cell | undefined): string {
  if (!cell) return "";
  const value = cell.value === null ? "" : String(cell.value);
  return clip((cell.formula ? `${value} (${cell.formula})` : value).replace(/[|\n\r]/g, " "), 60);
}

/** The filled part of a sheet as numbered lines: a small model reads « row 4 | Rent | 1200 » well. */
export function sheetText(sheet: Sheet, query: string, budget: number): { text: string; cut: boolean } {
  const columns = Math.min(width(sheet), 26);
  const lines = sheet.rows
    .map((row, i) => ({ i, row }))
    .filter(({ row }) => row.some((c) => !isEmpty(c)))
    .map(({ i, row }) => `row ${i + 1} | ${Array.from({ length: columns }, (_, c) => show(row[c])).join(" | ")}`);
  const head = `Sheet ${sheet.name}\nrow | ${Array.from({ length: columns }, (_, c) => columnName(c)).join(" | ")}`;
  const { keep, cut } = choose(lines, query, budget - tokens(head), new Set([0, 1, lines.length - 1]));
  return { text: `${head}\n${keep.map((i) => lines[i]).join("\n")}`, cut: cut || width(sheet) > columns };
}

/** Rows as passages, to answer a question about a sheet with the place of each number. */
export function sheetPassages(sheets: Sheet[], base: { sourcePath: string; fileName: string }): Passage[] {
  const out: Passage[] = [];
  for (const sheet of sheets) {
    const head = sheet.rows.find((row) => row.some((c) => !isEmpty(c))) ?? [];
    sheet.rows.slice(0, 2000).forEach((row, r) => {
      if (!row.some((c) => !isEmpty(c))) return;
      const text = row
        .map((cell, c) => {
          const value = cell?.value === null || cell?.value === undefined ? "" : String(cell.value);
          const title = row === head ? "" : head[c]?.value;
          return value && title ? `${title}: ${value}` : value;
        })
        .filter(Boolean)
        .join(" | ");
      const first = Math.max(0, row.findIndex((c) => !isEmpty(c)));
      out.push({ text: clip(text, 600), citation: { ...base, location: `${sheet.name}!${toA1(r, first)}`, excerpt: clip(text, 280) } });
    });
  }
  return out;
}

export function sheetFor(sheets: Sheet[], selection: Selection | undefined, text: string): Sheet {
  const t = fold(text);
  return (
    sheets.find((s) => s.id === selection?.range?.sheetId) ??
    sheets.find((s) => s.name.length > 2 && t.includes(fold(s.name))) ??
    sheets[0]!
  );
}

export type Placed = { row: number; col: number; cell: Cell | null };

const IN_COMMAS = /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/;
const IN_DOTS = /^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/;
/** « 1,250 » is 1250 in English and 1.25 in French; « 12.5 » is never 125: a sign goes away between thousands only. */
const readingsOf = (figure: string): number[] =>
  [IN_COMMAS.test(figure) ? figure.replace(/,/g, "") : "", IN_DOTS.test(figure) ? figure.replace(/\./g, "").replace(",", ".") : "", figure.replace(",", ".")].filter((one) => one && Number.isFinite(Number(one))).map(Number);
/** Every number the person or a file gave, written the same way: « 1 200,50 $ » is 1200.5. */
export function numbersIn(text: string): Set<number> {
  // « 1,250, 900, 3,400 », « 15.50, 6 cans »: a sign before a space belongs to the sentence. « 1 250 » may be one number, or two.
  return new Set((text.match(/\d(?:[\d\s\u00a0\u202f.,]*\d)?/g) ?? []).flatMap((raw) => [raw.replace(/[\s\u00a0\u202f]/g, ""), ...raw.split(/[\s\u00a0\u202f]+/).map((one) => one.replace(/[.,]+$/, ""))].flatMap(readingsOf)));
}

const AMOUNT = "\\d{1,3}(?:[ \u00a0\u202f]\\d{3})+(?:[.,]\\d+)?|\\d+(?:[.,]\\d+)*";
const DOLLARS = new RegExp(`\\$\\s?(?:${AMOUNT})|(?<![\\d.,])(?:${AMOUNT})\\s?\\$`, "g");
/** The numbers that were only ever given in dollars: « $52 an hour » is, « 14 hours » is not, and « 45 boxes at $45 » is both. */
export function dollarsIn(text: string): Set<number> {
  const plain = numbersIn(text.replace(DOLLARS, " | "));
  const all = (text.match(DOLLARS) ?? []).map((one) => one.replace(/[$\s\u00a0\u202f]/g, ""));
  return new Set(all.map((one) => Number(/,\d{1,2}$/.test(one) ? one.replace(/\./g, "").replace(",", ".") : one.replace(/,/g, ""))).filter((n) => !plain.has(n)));
}

/** Every figure of a sheet, in its words and its formulas too; a date is no figure. */
export const figures = (sheets: Sheet[]): string =>
  sheets.flatMap((s) => s.rows.flatMap((r) => r.flatMap((c) => [c?.formula?.replace(REFERENCE, " ") ?? "", /^\d{4}-\d\d-\d\d/.test(String(c?.value ?? "")) ? "" : String(c?.value ?? "")]))).filter((one) => /\d/.test(one)).join("\n");

const REFERENCE = /"[^"]*"|'[^']*'!|\$?[A-Za-z]{1,3}\$?\d+/g;

/** Figures of the calendar, of percentages and of rounding: a formula may use them without being told. */
const COMMON = new Set([...Array.from({ length: 13 }, (_, i) => i), 0.5, 24, 30, 31, 52, 60, 100, 365, 1000, 1440, 3600]);

/** The figures of a value that nobody gave. In a formula, each figure written in it: « =1394.90 » is a result in disguise. */
export function unknownIn(cell: Cell, given: Set<number>): number[] {
  const gave = (n: number): boolean => given.has(n) || given.has(Math.round(n * 1e6) / 1e4);
  // A payment of 500 is taken away: the same figure, with its sign.
  if (!cell.formula) return typeof cell.value === "number" && !gave(Math.abs(cell.value)) ? [cell.value] : [];
  // A day of the calendar is no amount, nor are the days after it (« DATE(2027,1,4)+14 »), and « /16 » is a number of shares.
  const bare = cell.formula.replace(/\bDATE\(\s*\d{4}\s*[,;]\s*\d{1,2}\s*[,;]\s*\d{1,2}\s*\)(?:\s*[-+]\s*\d{1,3}(?![\d.,*/%]))*/gi, " ").replace(REFERENCE, " ");
  return [...bare.matchAll(/(\/\s*)?(?<![\w.])(\d+(?:\.\d+)?)/g)].flatMap(([, by, written]) => {
    const n = Number(written);
    return COMMON.has(n) || (by && Number.isInteger(n) && n <= 100) || gave(n) || gave(Math.round((n - 1) * 1e6) / 1e6) ? [] : [n];
  });
}

export const known = (cell: Cell, given: Set<number>): boolean => !unknownIn(cell, given).length;
