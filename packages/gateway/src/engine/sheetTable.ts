import { columnName, newId, parseA1, parseInput, recalculate, toA1, type Cell, type LocaleCode, type Sheet } from "@cocoon/shared";
import { worked } from "./deckMend.js";
import { isPreamble } from "./draft.js";
import { fold } from "./language.js";
import { blocksOf, stripMarks } from "./markdown.js";
import { apartFromBudget, ofTheAmount, sharesOff, waitingFor, wholeTotals } from "./sheetMends.js";
import { proven, type Claim } from "./sheetProof.js";
import { pointed } from "./sheetRetyped.js";
import { saysTotal, takenOnce } from "./sheetRows.js";
import { apartIn, asSaid } from "./sheetSaid.js";
import { lastLineToo, ofAllOfThem, onTheirOwnRow, readsNothing, underTitles, unknownShare } from "./sheetSlips.js";
import { apartFromWhole, forgotten } from "./sheetWholes.js";
import { figuresAlone, plainFormula, signsBack } from "./sheetTyped.js";
import { isEmpty, isNumber, known, numbersIn, unknownIn } from "./sheets.js";
import type { Wrong } from "./sheetWork.js";

/**
 * A new sheet from the table a model writes. A model does not count rows well, so it may name what
 * it adds: `=B*C` for its own row, `=SUM(D)` for the rows above, `=[Subtotal]*5%` for another line.
 */
export interface MadeSheet {
  sheet: Sheet;
  /** Amounts nobody gave, left out. */
  empty: Wrong[];
  /** Formulas that do not calculate, left out. */
  wrong: Wrong[];
  /** Cells that held a draft of the model, left out. */
  drafts: number;
  /** What the person must know, and the readers of the sheet must not. */
  said: string[];
}

const COLUMN = "(?<![\\p{L}\\p{N}_$.!'\\]])";
const ABOVE = /\b(SUM|SOMME|AVERAGE|MOYENNE|MIN|MAX|COUNT|NB|COUNTA|NBVAL)\(\s*(?:\$?([A-Z])(?:\s*:\s*\$?\2)?|\[([^\]]+)\])\s*\)/gu;
const NAMES = new RegExp(String.raw`"[^"]*"|\[([^\]]+)\]|${COLUMN}([A-Z])(?::([A-Z]))?(?![\p{L}\p{N}_(!:.$])`, "gu");
const words = (text: string): string => fold(stripMarks(text)).replace(/[^\p{L}\p{N}%]+/gu, " ").trim();

/** « =Quantity*Price » for « =[Quantity]*[Price] »: the titles of the table and the names of its lines, the longest first. */
function bareNames(grid: string[][]): RegExp | null {
  const said = [...grid[0]!, ...grid.slice(1).map((line) => line[0] ?? "")]
    .map((title) => stripMarks(title).replace(/\s*[([].*$/, "").trim())
    // « B2 » already means something else, and so does « B ».
    .filter((name) => /^\p{L}/u.test(name) && words(name).length > 1 && !/^[A-Za-z]{1,3}\d+$/.test(name) && !/["*/+]/.test(name));
  const names = [...new Set(said)].sort((a, b) => b.length - a.length).map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+"));
  return names.length ? new RegExp(`"[^"]*"|\\[[^\\]]*\\]|(?<![\\p{L}\\p{N}_$.!'])(${names.join("|")})(?![\\p{L}\\p{N}_(!:.])`, "giu") : null;
}

class Names {
  private readonly heads: string[];
  private readonly bare: RegExp | null;

  constructor(private readonly grid: string[][]) {
    this.heads = grid[0]!.map(words);
    this.bare = bareNames(grid);
  }

  addressed(written: string, row: number, col: number): string {
    const formula = this.bare ? written.replace(this.bare, (all, name?: string) => (name ? `[${name}]` : all)) : written;
    return formula
      .replace(ABOVE, (all, fn: string, letter: string | undefined, name: string | undefined, start: number, whole: string) => {
        const said = letter ? letter.charCodeAt(0) - 65 : this.heads.indexOf(words(name!));
        // A letter past the last column is a miscount: the line adds up its own column.
        const at = said < this.heads.length ? said : col;
        // « =B/SUM(B)*90 » beside B, in each row: a share of all of B, and not of the rows above.
        const shared = at !== col && at > 0 && !saysTotal(this.label(row), true) && (/[*/]\s*$/.test(whole.slice(0, start)) || /^\s*[*/]/.test(whole.slice(start + all.length)));
        const area = shared ? this.wholeColumn(at) : at >= 0 ? this.above(row, at) : "";
        return area ? `${fn}(${area})` : all;
      })
      .replace(NAMES, (all, name?: string, from?: string, to?: string) => {
        if (name) return this.named(words(name), row, col, formula) ?? all;
        return from ? `${from}${row + 1}${to ? `:${to}${row + 1}` : ""}` : all;
      });
  }

  private isSum(r: number, c: number): boolean {
    const written = this.grid[r]![c] ?? "";
    return saysTotal(this.label(r), written.trim().startsWith("=")) || /^=\s*(?:SUM|SOMME)\([^()]*\)\s*$/i.test(written);
  }

  private label(r: number): string {
    return this.grid[r]!.find((cell) => cell.trim()) ?? "";
  }

  /** The rows of a column over its first total, with « $ »: the same in each row. */
  private wholeColumn(c: number): string {
    const end = this.grid.findIndex((_, r) => r > 0 && this.isSum(r, c));
    return `${toA1(1, c)}:${toA1((end < 0 ? this.grid.length : end) - 1, c)}`.replace(/(\d+)/g, "$$$1");
  }

  /** The rows of the same part: up to the title of the part or the total before. */
  private above(row: number, c: number): string {
    const stops = (r: number): boolean => this.isSum(r, c) || this.grid[r]!.slice(1).every((cell) => !cell.trim());
    // A table to be filled in: a line that has only its name is no title of a part.
    const blank = Array.from({ length: Math.max(0, row - 1) }, (_, i) => i + 1);
    if (blank.length && blank.every((r) => !saysTotal(this.label(r), true) && this.grid[r]!.slice(1).every((cell) => !cell.trim()))) return `${toA1(1, c)}:${toA1(row - 1, c)}`;
    let end = row - 1;
    while (end > 0 && this.grid[end]!.slice(1).every((cell) => !cell.trim())) end -= 1;
    let start = end + 1;
    while (start > 1 && !stops(start - 1)) start -= 1;
    if (start <= end) return `${toA1(start, c)}:${toA1(end, c)}`;
    // Totals only: the line that adds them.
    return Array.from({ length: Math.max(0, row - 1) }, (_, i) => i + 1).filter((r) => this.isSum(r, c) && this.grid[r]![c]?.trim()).map((r) => toA1(r, c)).join(",");
  }

  private named(name: string, row: number, col: number, formula: string): string | null {
    // « Price » for the column « Price ($ CAD) », when no other starts like it.
    const like = this.heads.flatMap((head, i) => (head.startsWith(`${name} `) ? [i] : []));
    const head = this.heads.includes(name) ? this.heads.indexOf(name) : like.length === 1 ? like[0]! : -1;
    if (head >= 0 && head !== col) return toA1(row, head);
    const order = [...Array.from({ length: row - 1 }, (_, i) => row - 1 - i), ...Array.from({ length: this.grid.length - row - 1 }, (_, i) => row + 1 + i)].filter((r) => r > 0);
    const found = order.find((r) => words(this.label(r)) === name) ?? order.find((r) => words(this.label(r)).startsWith(name));
    if (found === undefined) return null;
    const line = this.grid[found]!;
    // « =90*B/[Total] » above the total of its own column: the total of B is meant.
    const beside = /(?<![\p{L}\p{N}_])([A-Z])(?=\s*[*/])|[*/]\s*([A-Z])(?![\p{L}\p{N}_])/u.exec(formula);
    const read = beside ? (beside[1] ?? beside[2])!.charCodeAt(0) - 65 : col;
    if (found > row && this.isSum(found, col)) {
      const others = line.flatMap((cell, c) => (c > 0 && c < col && cell.trim() ? [c] : []));
      const from = read !== col && line[read]?.trim() ? read : others.length === 1 ? others[0]! : null;
      if (from !== null) return `${columnName(from)}$${found + 1}`;
    }
    const at = line[col]?.trim() ? col : line.findLastIndex((cell) => cell.trim());
    return at > 0 ? toA1(found, at) : null;
  }
}

function gridOf(text: string): string[][] | null {
  const table = blocksOf(text).find((b) => b.type === "table");
  const separator = /\t/.test(text) ? /\t/ : /;/.test(text) ? /;/ : /\s\|\s|,(?=\S)/;
  const grid = table?.type === "table" ? [table.headers, ...table.rows] : text.split("\n").filter((l) => separator.test(l) && !/^\s*```/.test(l)).map((l) => l.split(separator).map((c) => c.trim()));
  if (grid.length < 2 || grid[0]!.length < 2) return null;
  return unsigned(onTheirOwnRow(underTitles(recounted(grid.slice(0, 500).map((line) => fitted(signsBack(line, grid[0]!.length), grid[0]!.length).slice(0, 50).map((cell) => cell.replace(/^`(.*)`$/, "$1")))))));
}

/** Ten empty cells for nine columns: one too many, and the total in the last one stands under its title again. */
function fitted(line: string[], columns: number): string[] {
  let out = line;
  while (out.length > columns) {
    const last = out.findLastIndex((cell) => cell.trim());
    const spare = last === out.length - 1 ? last - 1 : out.length - 1;
    if (spare < 1 || out[spare]!.trim()) break;
    out = out.filter((_, i) => i !== spare);
  }
  return out;
}

const REF = /(?<![\w$!.])([A-Z])(\d{1,3})(?![\w(])/g;
/** The cells that a formula multiplies, when it names two or more of one row and none of its own column. */
function rowRead(formula: string, col: number): { row: number; cols: number[] } | null {
  if (!formula.trim().startsWith("=") || /[:"!]/.test(formula) || !formula.includes("*")) return null;
  const refs = [...formula.matchAll(REF)].map((m) => ({ col: m[1]!.charCodeAt(0) - 65, row: Number(m[2]) - 1 }));
  return refs.length > 1 && refs.every((ref) => ref.row === refs[0]!.row && ref.col !== col) ? { row: refs[0]!.row, cols: refs.map((ref) => ref.col) } : null;
}

/** A figure or a formula, and not the words of a line about the client or the date. */
const FIGURE = /^(?:=|[\s$€-]*\d[\d\s.,]*[%$€]?$)/;

/**
 * A model counts its rows without the total row it wrote: from there on, « =B5*C5 » stands in row 6.
 * When every line after a total is off by the same count, the addresses are moved by that count.
 */
function recounted(grid: string[][]): string[][] {
  const read = grid.flatMap((line, row) => line.flatMap((cell, col) => {
    const at = rowRead(cell, col);
    return at ? [{ row, off: row - at.row, nothing: at.cols.every((c) => !grid[at.row]?.[c]?.trim()) }] : [];
  }));
  const first = read.find(({ off }) => off !== 0);
  const after = read.filter(({ row }) => first && row >= first.row);
  if (!first || first.off < 1 || after.some(({ off }) => off !== first.off) || (after.length < 2 && !first.nothing)) return grid;
  const total = (line: string[]): boolean => saysTotal(line.find((cell) => cell.trim()) ?? "", line.some((cell) => cell.trim().startsWith("=")));
  // « Client | Mrs. Roy », « Labour after discount | =… »: a line without a figure of its own is one that a model forgets to count.
  const worked = (line: string[]): boolean => line.some((cell) => cell.trim().startsWith("=")) && !line.some((cell, col) => rowRead(cell, col));
  const breaks = grid.flatMap((line, row) => (row > 0 && row < first.row && (total(line) || worked(line) || line.slice(1).every((cell) => !FIGURE.test(cell.trim()))) ? [row] : []));
  const from = breaks.at(-1);
  if (from === undefined || breaks.length < first.off) return grid;
  // The total itself is known by the number of the row before it; the title of a part is not known at all.
  const least = from - first.off + (total(grid[from]!) ? 0 : 1);
  const moved = (formula: string): string => formula.replace(/"[^"]*"|(?<![\w$!.])(\$?[A-Z]\$?)(\d{1,3})(?![\w(])/g, (all, letter?: string, row?: string) => (letter && Number(row) - 1 >= least ? `${letter}${Number(row) + first.off}` : all));
  return grid.map((line, row) => (row > from ? line.map((cell) => (cell.trim().startsWith("=") ? moved(cell) : cell)) : line));
}

const SIGNED = /^=\s*-\s*(?=\[|[A-Z]\d)/;
/** « =-[Subtotal]+[Tax] »: nobody writes a sum that way. */
const SIGNED_SUM = /^=\s*-\s*(?:\[[^\]]+\]|[A-Z]\d+)\s*[-+]/;
const TAKEN = /\b(?:discount|rebate|refund|credit|deposit|paid|payment|rabais|remise|reduction|escompte|acompte|depot|avoir|paye|paiement|verse|rembours)/;
/** A model that puts a minus before every line of its sheet: it stays only before what is taken away. */
function unsigned(grid: string[][]): string[][] {
  const signed = grid.flat().filter((cell) => SIGNED.test(cell.trim()));
  if (signed.length < 2 || !signed.some((cell) => SIGNED_SUM.test(cell.trim()))) return grid;
  return grid.map((line) => line.map((cell) => (SIGNED_SUM.test(cell.trim()) || !TAKEN.test(fold(line[0] ?? "")) ? cell.replace(SIGNED, "=") : cell)));
}

/** « their value is =4*35 »: in a sentence, the result. */
function workedOut(note: string, locale: LocaleCode): string {
  return note.replace(/=\s*(\d+(?:\.\d+)?(?:\s*[-+*/]\s*\d+(?:\.\d+)?)+)/g, (all, sum: string) => {
    const [done] = recalculate([{ id: "note", name: "note", charts: [], rows: [[{ value: null, formula: `=${sum}` }]] }]);
    const value = done!.rows[0]![0]!.value;
    return typeof value === "number" ? value.toLocaleString(locale === "fr" ? "fr-CA" : "en-CA", { maximumFractionDigits: 2 }) : all;
  });
}

const POINT = /^\s*[•*-]\s/;

/** The lines under the table. After « --- », those for the person who asked, and not for the readers of the sheet. */
function notesOf(text: string, given: Set<number>): { readers: string[]; person: string[] } {
  const after = text.split("\n").slice(text.split("\n").findLastIndex((l) => /^\s*\|.*\|\s*$/.test(l)) + 1);
  const cut = after.findIndex((l) => /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(l));
  // A line that holds a figure nobody gave is left out.
  const kept = (lines: string[]): string[] => lines.map((l) => stripMarks(l.replace(/^(?:[\s>•-]|\*(?!\*))+/, "")).trim())
    .filter((l) => l && l.length <= 240 && !/^(?:```|#|\|)|^[^.]{1,30}:$/.test(l) && !isPreamble(l) && [...(l.match(/\d+(?:[.,]\d+)?/g) ?? [])].every((n) => [...numbersIn(n)].some((v) => given.has(v))))
    .slice(0, 6);
  if (cut < 0) return { readers: kept(after), person: [] };
  // « For you only », right above its points, says nothing here.
  const own = after.slice(cut + 1).filter((l) => l.trim());
  const heading = (l: string, next = ""): boolean => !POINT.test(l) && POINT.test(next) && /^[^.!?]{1,40}$/.test(l);
  return { readers: kept(after.slice(0, cut)), person: kept(own.filter((l, i) => !heading(l, own[i + 1]))) };
}

/** « =1280*3/16 » where the total of the sheet is 1280: the figure is no invention, and the cell that holds it is named. */
function namedFigures(cell: Cell, sheet: Sheet, given: Set<number>): Cell | null {
  let formula = cell.formula ?? "";
  for (const n of unknownIn(cell, given)) {
    const places = sheet.rows.flatMap((row, r) => row.flatMap((one, c) => (one.formula && typeof one.value === "number" && Math.abs(one.value - n) < 0.005 ? [{ at: toA1(r, c), total: saysTotal(String(row[0]?.value ?? ""), true) }] : [])));
    const found = places.find(({ total }) => total) ?? places[0];
    if (!found) return null;
    formula = formula.replace(new RegExp(`(?<![\\w.$])${String(n).replace(".", "\\.")}0*(?![\\w.])`, "g"), found.at.replace(/^([A-Z]+)(\d+)$/, "$$$1$$$2"));
  }
  const named = { ...cell, formula };
  return cell.formula && formula !== cell.formula && !unknownIn(named, given).length ? named : null;
}

/** As a sheet writes it: a space before the sign, none after. « A=3*4 » and « A = 3*4 » are words. */
const CALCULATION = /(?<![^\s(])=(?:[A-Z]{2,}\(|[([]*[\p{L}\d][^=?;]*?[-+*/])/gu;
/** « no, use =1280*3/16? », « =CEILING(2,1); =CEILING(2,1)*48 »: a model that thinks aloud. « 38 of 42 (=42-4) » is a remark. */
function isDraft(text: string): boolean {
  if (text.startsWith("=")) return false;
  const found = [...text.matchAll(CALCULATION)];
  return found.length > 1 || (found.length === 1 && text.indexOf("?", found[0]!.index) > 0);
}

/** « Tom paid nothing »: his 0 is no invention. */
const SAYS_NONE = /\b(?:nothing|no|none|zero|free|rien|aucune?|gratuit\w*|sans)\b/;

/** `said`: the request and what was read for it, to see whether a result that was typed comes from its figures. */
export function sheetFromTable(text: string, name: string, given: Set<number>, locale: LocaleCode, dollars = new Set<number>(), said = ""): MadeSheet | null {
  const typedGrid = gridOf(text);
  if (!typedGrid) return null;
  const grid = asSaid(figuresAlone(typedGrid), said);
  const apart = apartIn(said);
  const dated = timetables(grid);
  if (SAYS_NONE.test(fold(said))) given = new Set([...given, 0]);
  const names = new Names(grid);
  const lost: Array<Wrong & { cell: Cell }> = [];
  const totals: Claim[] = [];
  let drafts = 0;
  const rows: Cell[][] = grid.map((line, r) =>
    line.map((typed, c): Cell => {
      if (r === 0) return { value: stripMarks(typed) || null, bold: true, author: "cocoon" };
      const bold = /^\*\*.*\*\*$/.test(typed.trim()) || saysTotal(line[0] ?? "", line.slice(1).some((one) => one.trim().startsWith("=")));
      if (c > 0 && isDraft(typed)) {
        drafts += 1;
        return { value: null, author: "cocoon" };
      }
      const plain = fraction(grid, plainFormula(typed.trim().replace(/^\*\*(.*)\*\*$/, "$1"), locale), c).replace(ONE_FIGURE, "$1").replace(ONE_DATE, "$1-$2-$3");
      const cell = parseInput(plain.startsWith("=") ? names.addressed(plain, r, c) : plain, locale);
      const ordinal = c === 0 && typeof cell.value === "number" && Number.isInteger(cell.value);
      const format = cell.format ?? (typeof cell.value === "number" && dollars.has(Math.abs(cell.value)) ? "currency" as const : undefined);
      const look = { ...(format ? { format } : {}), ...(bold ? { bold } : {}) };
      if (PLAIN_TOTAL.test(fold(line[0] ?? "")) && c > 0 && typeof cell.value === "number") {
        totals.push({ row: r, col: c, value: cell.value, percent: format === "percent" });
        return { value: null, author: "cocoon", ...look };
      }
      if ((cell.formula && dated.has(c)) || (cell.value === 0 && saysWhoPaid(grid, c, given) && !isToCome(line[0]!, said))) return { ...cell, ...look, author: "cocoon" };
      const parts = c > 0 && line.length === 2 && !cell.formula && typeof cell.value === "number" && apart(line[0]!, cell.value);
      if (parts || (!ordinal && !known(cell, given) && !(cell.value === 1 && QUANTITY.test(fold(grid[0]![c] ?? ""))))) {
        lost.push({ ref: toA1(r, c), formula: plain, error: "", cell: { ...cell, ...look, author: "cocoon" } });
        return { value: null, author: "cocoon", ...look };
      }
      return { ...cell, ...look, author: "cocoon" };
    }),
  );
  flatAmounts(rows, new Set(lost.map(({ ref }) => ref)));
  const width = grid[0]!.length;
  unknownShare(rows, width, said);
  sumTotals(rows, width, totals);
  lastLineToo(rows, said);
  ofAllOfThem(rows, width, said);
  pointed(rows);
  const unfilled = forgotten(rows, width, said);
  const { readers, person } = notesOf(text, given);
  if (readers.length) rows.push([], ...readers.map((note): Cell[] => [{ value: workedOut(note, locale), author: "cocoon" }]));
  const sheet: Sheet = { id: newId("sh"), name, rows, charts: [] };
  const waiting = new Set(lost.map(({ ref }) => ref));
  let left = new Set<string>();
  const meant = (): string[] => {
    apartFromBudget(rows);
    wholeTotals(rows, waiting, left);
    if (!waiting.size) apartFromWhole(rows);
    return ofTheAmount(rows, said);
  };
  meant();
  const open = workedFrom(sheet, lost, totals, given, said);
  waiting.clear();
  left = new Set(open.map(({ ref }) => ref));
  // Once more, for the calculations that took the place of a result, and what is worked out from their totals.
  meant();
  const empty = [...workedFrom(sheet, open, totals, given, said).map(({ cell: _cell, ...one }) => one), ...unfilled.map((ref) => ({ ref, formula: "", error: "" }))];
  const unclear = meant();
  const [first] = recalculate([sheet]);
  rows.forEach((row, r) => row.forEach((cell, c) => { if (cell.formula) rows[r]![c] = { ...cell, formula: takenOnce(first!.rows, cell.formula) }; }));
  const [tried] = recalculate([sheet]);
  const wrong = tried!.rows.flatMap((row, r) => row.flatMap((cell, c) => (cell.formula && cell.error && c < width ? [{ ref: toA1(r, c), formula: cell.formula, error: cell.error }] : [])));
  const off = [...sharesOff(rows, said), ...[...readsNothing(rows.slice(0, grid.length), width).map((ref) => [ref, "#REF!"] as const), ...unclear.map((ref) => [ref, "%"] as const)].map(([ref, error]) => ({ ref, formula: rows[parseA1(ref)!.startRow]![parseA1(ref)!.startCol]!.formula!, error }))].filter(({ ref }) => !wrong.some((w) => w.ref === ref));
  wrong.push(...off);
  const bad = new Set(wrong.map((w) => w.ref));
  sheet.rows = rows.map((row, r) => row.map((cell, c) => (bad.has(toA1(r, c)) ? { value: null, author: "cocoon" } : cell)));
  waitingFor(sheet.rows, [...empty, ...wrong].map(({ ref }) => ref), said);
  return { sheet: recalculate([{ ...sheet, rows: moneyAlong(sheet.rows) }])[0]!, empty, wrong, drafts, said: person.map((note) => workedOut(note, locale)) };
}

/** The figures that nobody gave: those that the sheet or the request shows how to work out are put in as calculations. The others are told. */
function workedFrom(sheet: Sheet, lost: Array<Wrong & { cell: Cell }>, totals: Claim[], given: Set<number>, said: string): Array<Wrong & { cell: Cell }> {
  const { rows } = sheet;
  let open = lost;
  for (let before = -1; before !== open.length;) {
    before = open.length;
    const [shown] = recalculate([sheet]);
    open = open.filter(({ ref, cell }) => {
      const { startRow, startCol } = parseA1(ref)!;
      const named = namedFigures(cell, shown!, given);
      if (named) rows[startRow]![startCol] = named;
      return !named;
    });
    const claims = open.flatMap(({ ref, cell }): Claim[] => {
      const { startRow: row, startCol: col } = parseA1(ref)!;
      const value = cell.formula ? worked(cell.formula) : cell.value;
      return typeof value === "number" && col > 0 ? [{ row, col, value, percent: cell.format === "percent" }] : [];
    });
    const left = new Set(proven(rows, rows[0]!.length, [...claims, ...totals.filter(({ row, col }) => !rows[row]![col]!.formula)], said).map(({ row, col }) => toA1(row, col)));
    const tried = new Set(claims.map(({ row, col }) => toA1(row, col)));
    open = open.filter(({ ref }) => !tried.has(ref) || left.has(ref));
  }
  return open;
}

/** One hose, one delivery: nobody says « 1 », and it is no invention. */
const QUANTITY = /(?<![a-z])(?:qty|qte|quantit\w*|units?|unites?|number|nombre|nb|count|how many|combien)(?![a-z])/;
/** « =DATE(2027,1,4) »: a date, not a calculation. */
const ONE_DATE = /^=\s*DATE\(\s*(\d{4})\s*[,;]\s*(\d{1,2})\s*[,;]\s*(\d{1,2})\s*\)$/i;

const FRACTION = /^(?:(\d{1,3})\s+)?(\d{1,2})\s*\/\s*(\d{1,2})$/;
/** « 1/3 », « 1 1/2 » among the numbers of a column is a number; alone in its column it may be a day or a page. */
function fraction(grid: string[][], typed: string, c: number): string {
  const [, whole, part, of] = FRACTION.exec(typed) ?? [];
  if (!of || !Number(of)) return typed;
  const others = grid.slice(1).map((line) => (line[c] ?? "").replace(/\*\*/g, "").trim()).filter((one) => one && !FRACTION.test(one));
  const numbers = others.length > 0 && others.every((one) => /^=|^[\s$€-]*\d[\d\s.,]*[%$€]?$/.test(one));
  return numbers ? `=${whole ? `${whole}+` : ""}${part}/${of}` : typed;
}

/** « =DATE(2027,1,4)+14 », « =C2+14 » under a day: so many days later. */
const LATER = /^=\s*(DATE\([^()]*\)|\$?[A-Z]\$?\d{1,3})(?:\s*\+\s*(\d{1,3}))?$/i;
const A_DAY = /^\W*(?:=\s*DATE\(|\d{4}-\d{1,2}-\d{1,2}\b)/i;
/** The columns of a timetable: the same day, then 7, 14 and 21 days later. Nobody gave these figures, and nobody has to. */
function timetables(grid: string[][]): Set<number> {
  const steady = (days: number[]): boolean => days.length > 2 && days[1]! > days[0]! && days.every((n, i) => !i || n - days[i - 1]! === days[1]! - days[0]!);
  return new Set(grid[0]!.flatMap((_, c) => {
    const cells = grid.slice(1).map((line) => (line[c] ?? "").replace(/\*\*/g, "").trim()).filter(Boolean);
    const later = cells.map((cell) => LATER.exec(cell));
    const from = new Set(later.flatMap((m) => (m ? [m[1]!.replace(/[\s$]/g, "").toUpperCase()] : [])));
    // Its first line may be the day itself.
    const days = later.flatMap((m, i) => (m ? [Number(m[2] ?? 0)] : i === 0 && A_DAY.test(cells[0]!) ? [0] : []));
    const [one = ""] = from;
    return from.size === 1 && days.length === cells.length && steady(days) && (one.startsWith("DATE") || A_DAY.test(grid[Number(one.slice(1)) - 1]?.[one.charCodeAt(0) - 65] ?? "")) ? [c] : [];
  }));
}
/** « Paid »: with two amounts or more that the request gives, a 0 says who paid nothing. */
const PAID = /\b(?:paid|paye\w*|verse\w*|advanced|avance\w*)\b/;
const saysWhoPaid = (grid: string[][], c: number, given: Set<number>): boolean =>
  PAID.test(fold(grid[0]![c] ?? "")) && grid.slice(1).filter((line) => !PLAIN_TOTAL.test(fold(line[0] ?? "")) && [...numbersIn(line[c] ?? "")].some((n) => n > 1 && given.has(n))).length > 1;

/** « Mia will tell me what she paid », « Tom? »: nobody knows it yet, and it is not 0. */
const LATER_ON = /\b(?:will (?:tell|say|send|let|check|confirm)|(?:don't|do not|doesn't|does not) know|not sure|no idea|(?:va|vont) (?:me |nous )?(?:dire|envoyer|confirmer|verifier)|(?:me|nous) (?:dira|diront|enverra|confirmera)|(?:sais|sait|savons) pas|pas sure?|aucune idee|to be confirmed|a confirmer)\b/;
function isToCome(name: string, words: string): boolean {
  const [said, who] = [fold(words).replace(/’/g, "'"), fold(name).replace(/\*/g, "").trim()];
  return LATER_ON.test(said) || (who.length > 1 && said.includes(`${who}?`)) || said.includes(`${who} ?`);
}

/** « =40 », « =35-0 »: a figure, not a calculation. */
const ONE_FIGURE = /^=\s*(-?\d+(?:\.\d+)?)(?:\s*[-+]\s*0|\s*[*/]\s*1)?$/;
const PLAIN_TOTAL = /^\W*(?:sub-?total|sous-total|grand total|totals?|totaux|total general)\W*$/;

/** Rates and shares are never added up; a price is not, when another column multiplies it. */
const EACH = /(?<![a-z])(?:unit|unite|unitaire|each|chacun|rate|taux|tarif|per|percent|pourcent\w*|marg\w*)(?![a-z])|%/;
/** « =Qty*Pric »: a multiplication by something that is no cell. What it was meant to multiply is not known, so no price is added up. */
const LOST_NAME = /\*.*[\p{L}_]{2,}|[\p{L}_]{2,}.*\*/u;
const multipliesWhat = (formula: string): boolean => LOST_NAME.test(formula.replace(/"[^"]*"|'[^']*'!|[\p{L}.]+(?=\()|\$?[A-Z]{1,2}\$?\d+/gu, " "));
const PRICE = /(?<![a-z])(?:prices?|prix|costs?|couts?)(?![a-z])/;
function addsUp(rows: Cell[][], c: number): boolean {
  const title = fold(String(rows[0]?.[c]?.value ?? ""));
  const letter = toA1(0, c).replace(/\d+$/, "");
  const factor = new RegExp(`(?<![A-Z])${letter}\\d+\\s*\\*|\\*\\s*${letter}\\d+`);
  return !EACH.test(title) && !(PRICE.test(title) && rows.some((row) => row.some((cell) => cell?.formula && (factor.test(cell.formula) || multipliesWhat(cell.formula)))));
}

/** « Tape, a flat 45 »: no quantity, so the amount is the 45 and not zero. One that was `asked` for again may still come. */
function flatAmounts(rows: Cell[][], asked: Set<string>): void {
  const at = (ref: string): Cell | undefined => { const a = parseA1(ref)!; return rows[a.startRow]?.[a.startCol]; };
  rows.forEach((row, r) => row.forEach((cell, c) => {
    const factors = /^=\s*([A-Z]\d+)\s*\*\s*([A-Z]\d+)$/.exec(cell.formula ?? "")?.slice(1);
    if (!factors?.every((ref) => Number(ref.slice(1)) === r + 1)) return;
    const [there, gone] = [factors.filter((ref) => isNumber(at(ref))), factors.filter((ref) => isEmpty(at(ref)) && !asked.has(ref))];
    if (there.length === 1 && gone.length === 1) row[c] = { ...cell, formula: `=${there[0]}` };
  }));
}

/** A total row without a formula gets them from code; one with a formula was thought about, and stays as it is. */
function sumTotals(rows: Cell[][], columns: number, typed: Claim[]): void {
  rows.forEach((row, r) => {
    if (r < 2 || !PLAIN_TOTAL.test(fold(String(row[0]?.value ?? ""))) || row.some((cell) => cell.formula)) return;
    for (let c = 1; c < columns; c += 1) {
      // A model that typed some totals left the others empty on purpose.
      const own = typed.filter((one) => one.row === r);
      if (!addsUp(rows, c) || (own.length && !own.some((one) => one.col === c))) continue;
      const above = rows.slice(1, r).map((line) => line[c]);
      // An amount left empty on purpose still belongs to the sum: it counts once it is filled in.
      if (above.some((cell) => typeof cell?.value === "string") || !above.some((cell) => isNumber(cell) || cell?.value === null)) continue;
      while (row.length <= c) row.push({ value: null, author: "cocoon" });
      row[c] = { value: null, formula: `=SUM(${toA1(1, c)}:${toA1(r - 1, c)})`, bold: true, author: "cocoon", ...(row[c]?.format ? { format: row[c]!.format } : {}) };
    }
  });
}

/** What is worked out from dollars is in dollars, except one amount divided by another. */
function moneyAlong(rows: Cell[][]): Cell[][] {
  const out = rows.map((row) => [...row]);
  const money = (ref: RegExpMatchArray): boolean => out[Number(ref[2]) - 1]?.[ref[1]!.charCodeAt(0) - 65]?.format === "currency";
  for (let pass = 0; pass < 3; pass += 1) {
    out.forEach((row, r) => row.forEach((cell, c) => {
      if (!cell.formula || cell.format) return;
      const from = [...cell.formula.replace(/"[^"]*"/g, "").matchAll(/\b([A-Z])(\d+)\b/g)].filter(money);
      if (from.length && !(from.length > 1 && cell.formula.includes("/")) && !/\bCOUNT/.test(cell.formula)) out[r]![c] = { ...cell, format: "currency" };
    }));
  }
  return out;
}
