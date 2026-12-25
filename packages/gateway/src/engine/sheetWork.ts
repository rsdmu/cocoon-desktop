import { cellText, columnName, newId, normalizeFormula, parseA1, parseInput, recalculate, shiftFormula, toA1, type A1Range, type Cell, type LocaleCode, type Sheet } from "@cocoon/shared";
import { fold } from "./language.js";
import { parseLine } from "./protocol.js";
import { cellsIn, forEachRow, forRow, guessed, rowsNamed, rowsOf, tableAt, titlesOver, unreadBeside, unreadIn, type Table } from "./sheetRows.js";
import { isEmpty, isNumber, known, sumsFor, width, type Edit, type Placed } from "./sheets.js";

/**
 * Work on a sheet that is there. The model says what to do in a line; code copies a formula down,
 * sorts, picks the rows of a new tab, adds up. No model is trusted with twenty addresses in a row.
 */
export type SheetAct =
  | { act: "cell"; sheet: string | null; at: A1Range; value: string }
  | { act: "fill"; sheet: string | null; at: A1Range; value: string }
  | { act: "sort"; sheet: string | null; at: A1Range; keys: Key[] }
  | { act: "total"; sheet: string | null; columns: number[] }
  | { act: "copy"; sheet: string | null; at: A1Range; name: string; where: string | null; keys: Key[] };

interface Key { col: number; down: boolean }

/** A formula that gives an error, told to the model once so that it can write it again. */
export interface Wrong { ref: string; formula: string; error: string }

const SHEET = String.raw`(?:'?([^'!:=]{1,64}?)'?!)?`;
const AREA = String.raw`\$?([A-Z]{1,2}\$?\d{1,5}(?:\s*(?::|TO|À)\s*\$?[A-Z]{1,2}\$?\d{1,5})?)`;
const LEAD = /^[\s>*`#•-]*/;
const FILL = new RegExp(String.raw`^(?:FILL|REMPLIR|REMPLISSEZ)\s+${SHEET}${AREA}\s*(?::|WITH:?|AVEC:?|(?==))\s*(.+)$`, "i");
/** « FILL I2:I7 » with its formula on the next line. */
const FORMULA_BELOW = /^([\s>*`#•-]*(?:FILL|REMPLIR|REMPLISSEZ|CELL|CELLULE)\b[^\n=]*\d)[\s*`:]*\n[\s`]*(?==)/gim;
const ADDRESS = /^\$?[A-Z]{1,2}\$?\d+\s*:?$/;
const SORT = new RegExp(String.raw`^(?:SORT|TRIER|TRIEZ)\s+${SHEET}${AREA}\s+(?:BY|PAR)\s*:?\s+(.+)$`, "i");
const TOTAL = new RegExp(String.raw`^TOTAL\s*:?\s+${SHEET}((?:[A-Z]{1,2}\s*(?:,|and|et|AND|&)?\s*){1,12})$`);
const COPY = new RegExp(String.raw`^(?:COPY|COPIER|COPIEZ)\s+${SHEET}${AREA}\s+(?:TO|VERS|DANS)\s+(.+?)(?:\s+(?:WHERE|IF|SI|OÙ)\s*:?\s+(=?.+?))?(?:\s+(?:SORT(?:ED)?\s+BY|TRI(?:ER|É)?\s+PAR)\s*:?\s+(.+))?$`, "i");

const areaOf = (raw: string): A1Range | null => parseA1(raw.replace(/\s*(?::|\bTO\b|À)\s*/i, ":").replace(/\$/g, "").toUpperCase());

function keysOf(raw: string): Key[] {
  return raw.split(/,|;|\bthen\b|\bpuis\b|\band\b|\bet\b/i).flatMap((part) => {
    const m = /^\s*(?:column|colonne)?\s*([A-Z]{1,2})\b(.*)$/.exec(part.replace(/`/g, ""));
    const at = m && parseA1(`${m[1]}1`);
    return at ? [{ col: at.startCol, down: /desc|décr|decr|z-a|largest|newest|plus (?:grand|récent)/i.test(m![2]!) }] : [];
  });
}

export function sheetActs(full: string): SheetAct[] {
  const out: SheetAct[] = [];
  for (const raw of full.replace(FORMULA_BELOW, "$1: ").split("\n")) {
    const line = raw.replace(LEAD, "").replace(/\*\*/g, "").replace(/[`\s]+$/, "");
    let m = FILL.exec(line);
    let at = m && areaOf(m[2]!);
    // « FILL I2:I7 » with nothing after it: the last address is not what to write.
    if (m && ADDRESS.test(m[3]!)) continue;
    if (m && at) {
      out.push({ act: "fill", sheet: m[1] ?? null, at, value: m[3]!.replace(/^`/, "") });
      continue;
    }
    m = SORT.exec(line);
    at = m && areaOf(m[2]!);
    if (m && at) {
      out.push({ act: "sort", sheet: m[1] ?? null, at, keys: keysOf(m[3]!) });
      continue;
    }
    m = TOTAL.exec(line);
    if (m) {
      out.push({ act: "total", sheet: m[1] ?? null, columns: keysOf(m[2]!.replace(/\b(?:and|et|AND)\b|&|\s+/g, ",")).map((k) => k.col) });
      continue;
    }
    m = COPY.exec(line);
    at = m && areaOf(m[2]!);
    if (m && at) {
      out.push({ act: "copy", sheet: m[1] ?? null, at, name: m[3]!.replace(/^["'«“\s]+|["'»”\s]+$/g, ""), where: m[4] ?? null, keys: m[5] ? keysOf(m[5]) : [] });
      continue;
    }
    const cell = parseLine(raw);
    at = cell?.act === "cell" ? parseA1(cell.ref) : null;
    if (cell?.act === "cell" && at) out.push({ act: "cell", sheet: cell.sheet, at, value: cell.value.replace(/^`|`$/g, "").replace(/^"(.*)"$/, "$1") });
  }
  return out;
}

/** What one line of the model changed, before the whole is calculated. */
interface Done { sheet: string; places: Placed[]; filled: boolean }

export class SheetWork {
  private sheets: Sheet[];
  private readonly done: Done[] = [];
  private readonly made = new Set<string>();
  private sorted = false;
  private latest: string | null = null;
  private readonly skipped = new Set<string>();
  refused = 0;
  /** New tabs with some of the rows: they hold values, and the person is told. */
  readonly copies: string[] = [];
  /** The rows and columns that were sorted, when the table was not sure. */
  readonly extents: string[] = [];

  constructor(private readonly before: Sheet[], private readonly home: Sheet, private readonly given: Set<number>, private readonly locale: LocaleCode) {
    this.sheets = before;
  }

  run(acts: SheetAct[]): void {
    for (const act of acts) {
      const sheet = this.named(act.sheet, act.act === "total");
      if (!sheet || !this.take(sheet, act)) this.refused += 1;
      else this.sheets = recalculate(this.sheets);
    }
  }

  private named(name: string | null, afterCopy: boolean): Sheet | undefined {
    if (name) return this.sheets.find((s) => fold(s.name) === fold(name.trim()));
    return this.sheets.find((s) => s.id === (afterCopy && this.latest ? this.latest : this.home.id));
  }

  private take(sheet: Sheet, act: SheetAct): boolean {
    switch (act.act) {
      case "cell": return this.cell(sheet, act.at, act.value);
      case "fill": return this.fill(sheet, act.at, act.value);
      case "sort": return this.sort(sheet, act.at, act.keys);
      case "copy": return this.copy(sheet, act);
      case "total": {
        const cells = sumsFor(sheet, "SUM", this.locale, act.columns.length ? act.columns : undefined);
        return cells.length > 0 && this.put(sheet, cells);
      }
    }
  }

  private read(value: string): Cell | null {
    const cell = value.startsWith("=") ? { value: null, formula: normalizeFormula(value) } : parseInput(value, this.locale);
    return known(cell, this.given) ? { ...cell, author: "cocoon" } : null;
  }

  private cell(sheet: Sheet, { startRow: row, startCol: col }: A1Range, value: string): boolean {
    const cell = this.read(value);
    if (!cell || row > sheet.rows.length + 50 || col > width(sheet) + 20) return false;
    const old = sheet.rows[row]?.[col];
    const format = cell.format ?? old?.format ?? (cell.formula ? sheet.rows[row - 1]?.[col]?.format : undefined);
    const title = row === 0 ? sheet.rows[0]?.some((c) => c.bold) : old?.bold;
    return this.put(sheet, [{ row, col, cell: { ...cell, ...(format ? { format } : {}), ...(title ? { bold: true } : {}), ...(old?.fill ? { fill: old.fill } : {}) } }]);
  }

  /** The formula of the first row, copied down as in a spreadsheet, to the end of the table it reads. */
  private fill(sheet: Sheet, at: A1Range, value: string): boolean {
    const cell = this.read(value);
    if (!cell || at.startCol > width(sheet) + 20) return false;
    let own = this.beside(sheet, at, cell.formula ?? "", at.startRow);
    const formula = cell.formula && !rowsNamed(cell.formula).length ? forEachRow(cell.formula, own.rows, own.table) : cell.formula;
    // « C1:C9: =B2*2 » starts on the titles: the formula says itself for which row it is written.
    if (formula && !own.rows.includes(at.startRow)) own = rowsNamed(formula).map((row) => this.beside(sheet, at, formula, row)).find((o) => o.rows.includes(o.written)) ?? own;
    const { written, reads, table, rows } = own;
    const places: Placed[] = [];
    for (const row of rows) {
      const line = sheet.rows[row]!;
      // A note under the table has nothing to calculate.
      if (reads.length && reads.every((col) => isEmpty(line[col])) && line.slice(table.from, table.to + 1).filter((c) => !isEmpty(c)).length < 2) continue;
      for (let col = at.startCol; col <= at.endCol; col += 1) {
        const format = cell.format ?? line[col]?.format;
        places.push({ row, col, cell: { ...cell, ...(formula ? { formula: shiftFormula(formula, row - written, col - at.startCol) } : {}), ...(format ? { format } : {}), ...(line[col]?.fill ? { fill: line[col]!.fill } : {}) } });
      }
    }
    return places.length > 0 && this.put(sheet, places, true);
  }

  /** The table that a formula reads on the row it is written for, or the one to the left. */
  private beside(sheet: Sheet, at: A1Range, formula: string, written: number): { written: number; reads: number[]; table: Table; rows: number[] } {
    const reads = cellsIn(formula).filter((ref) => ref.row === written).map((ref) => ref.col);
    const left = Math.max(0, at.startCol - 1);
    const table = tableAt(sheet, { ...at, ...(reads.length ? { startCol: Math.min(...reads), endCol: Math.max(...reads) } : { startCol: left, endCol: left }) });
    return { written, reads, table, rows: rowsOf(sheet, at, table) };
  }

  /** The rows of one table move whole, with their colours; a table beside it, the titles and the totals stay. */
  private sort(sheet: Sheet, at: A1Range, keys: Key[]): boolean {
    const table = tableAt(sheet, at);
    const rows = rowsOf(sheet, at, table);
    if (!keys.length || rows.length < 2 || keys.some((k) => k.col < table.from || k.col > table.to)) return false;
    const order = [...rows].sort(this.by(sheet, keys));
    const places = rows.flatMap((to, i): Placed[] => {
      const from = order[i]!;
      return Array.from({ length: table.to - table.from + 1 }, (_, n) => {
        const cell = sheet.rows[from]?.[table.from + n];
        return { row: to, col: table.from + n, cell: cell?.formula ? { ...cell, formula: shiftFormula(cell.formula, to - from, 0) } : (cell ?? null) };
      });
    });
    this.sorted = true;
    if (guessed(sheet, at, table, rows)) this.extents.push(`${toA1(rows[0]!, table.from)}:${toA1(rows.at(-1)!, table.to)}`);
    return this.put(sheet, places);
  }

  /** The rows that answer a condition, or null when it does not work out. The model writes it for the first row it names. */
  private rowsWhere(sheet: Sheet, at: A1Range, rows: number[], where: string): number[] | null {
    const test = forEachRow(normalizeFormula(where.startsWith("=") ? where : `=${where}`), rows, tableAt(sheet, at));
    const [written] = rowsNamed(test);
    // The same answer for every row is no choice.
    if (written === undefined) return null;
    const free = width(sheet) + 1;
    const own = (r: number): string => forRow(test, written, r);
    const probe = { ...sheet, rows: sheet.rows.map((row, r) => (rows.includes(r) ? [...Array.from({ length: free }, (_, c) => row[c] ?? { value: null }), { value: null, formula: own(r) }] : row)) };
    const tried = recalculate(this.sheets.map((s) => (s.id === sheet.id ? probe : s))).find((s) => s.id === sheet.id)!;
    if (rows.some((r) => tried.rows[r]?.[free]?.error)) return null;
    return rows.filter((r) => {
      const words = unreadBeside(sheet, own(r));
      for (const one of words) this.skipped.add(one);
      return !words.length && tried.rows[r]?.[free]?.value === true;
    });
  }

  /** A new tab with the title row and the rows that answer the condition, counted by code. */
  private copy(sheet: Sheet, { at, name, where, keys }: Extract<SheetAct, { act: "copy" }>): boolean {
    const title = name.replace(/[\\/?*[\]:]/g, " ").slice(0, 31).trim();
    if (!title || this.sheets.some((s) => fold(s.name) === fold(title))) return false;
    const table = tableAt(sheet, at);
    const all = rowsOf(sheet, at, table);
    const first = all[0];
    let rows = where ? this.rowsWhere(sheet, at, all, where) : all;
    if (first === undefined || !rows) return false;
    if (keys.length) rows = [...rows].sort(this.by(sheet, keys));
    const line = (r: number): Cell[] => Array.from({ length: at.endCol - at.startCol + 1 }, (_, i) => {
      const { formula: _formula, error: _error, ...cell } = sheet.rows[r]?.[at.startCol + i] ?? { value: null };
      return { ...cell, author: "cocoon" };
    });
    const titles = titlesOver(sheet, first, table) ?? first - 1;
    const head = titles >= 0 ? [line(titles).map((c) => ({ ...c, bold: true }))] : [];
    const made: Sheet = { id: newId("sh"), name: title, rows: [...head, ...rows.map(line)], charts: [] };
    this.sheets = [...this.sheets, made];
    this.made.add(made.id);
    this.copies.push(title);
    this.latest = made.id;
    return true;
  }

  private by(sheet: Sheet, keys: Key[]): (a: number, b: number) => number {
    const words = new Intl.Collator(this.locale, { numeric: true, sensitivity: "base" });
    return (a, b) => {
      for (const { col, down } of keys) {
        const [x, y] = [sheet.rows[a]?.[col], sheet.rows[b]?.[col]];
        // What is empty goes last, in both directions.
        if (isEmpty(x) || isEmpty(y)) {
          if (isEmpty(x) !== isEmpty(y)) return isEmpty(x) ? 1 : -1;
          continue;
        }
        const side = typeof x!.value === "number" && typeof y!.value === "number" ? x!.value - y!.value : words.compare(String(x!.value), String(y!.value));
        if (side) return down ? -side : side;
      }
      return a - b;
    };
  }

  private put(sheet: Sheet, places: Placed[], filled = false): boolean {
    const rows = sheet.rows.map((row) => [...row]);
    for (const { row, col, cell } of places) {
      while (rows.length <= row) rows.push([]);
      while (rows[row]!.length <= col) rows[row]!.push({ value: null });
      rows[row]![col] = cell ?? { value: null };
    }
    this.sheets = this.sheets.map((s) => (s.id === sheet.id ? { ...s, rows } : s));
    this.done.push({ sheet: sheet.id, places, filled });
    return true;
  }

  private at(id: string, row: number, col: number): Cell | undefined {
    return this.sheets.find((s) => s.id === id)?.rows[row]?.[col];
  }

  /**
   * The formulas that do not calculate. In a column where a few rows lack a figure, those rows show nothing;
   * any other formula with an error is taken out, and told.
   */
  settle(): Wrong[] {
    const wrong: Wrong[] = [];
    for (const { sheet, places, filled } of [...this.done]) {
      const bad = places.filter((p) => p.cell?.formula && this.at(sheet, p.row, p.col)?.error);
      if (!bad.length) continue;
      const mine = this.sheets.find((s) => s.id === sheet)!;
      if (filled && bad.length * 2 < places.length && bad.every((p) => this.at(sheet, p.row, p.col)!.error !== "#NAME?")) {
        for (const p of bad) this.tell(mine, p);
        this.put(mine, places.flatMap((p) => (p.cell?.formula ? [{ ...p, cell: { ...p.cell, formula: `=IFERROR(${p.cell.formula.slice(1)},"")` } }] : [])));
      } else {
        for (const p of bad.slice(0, 5)) wrong.push({ ref: `${mine.id === this.home.id ? "" : `${mine.name}!`}${toA1(p.row, p.col)}`, formula: p.cell!.formula!, error: this.at(sheet, p.row, p.col)!.error! });
        this.put(mine, bad.map((p) => ({ ...p, cell: this.before.find((s) => s.id === sheet)?.rows[p.row]?.[p.col] ?? null })));
        this.refused += bad.length;
      }
      this.sheets = recalculate(this.sheets);
    }
    return wrong;
  }

  /** Why a row of a column stays empty. A figure that is not there yet is seen; anything else is said. */
  private tell(sheet: Sheet, { row, col, cell }: Placed): void {
    const words = unreadIn(sheet, cell!.formula!, true);
    for (const one of words) this.skipped.add(one);
    const missing = cellsIn(cell!.formula!).some((ref) => ["", null, undefined].includes(sheet.rows[ref.row]?.[ref.col]?.value as string | null | undefined));
    if (!words.length && !missing) this.skipped.add(`${toA1(row, col)} (${sheet.rows[row]![col]!.error})`);
  }

  /** The cells that no calculation could use, with their place. */
  unread(): string[] {
    for (const { sheet, places } of this.done) {
      const mine = this.sheets.find((s) => s.id === sheet)!;
      for (const { row, col } of places) for (const one of unreadIn(mine, mine.rows[row]?.[col]?.formula ?? "", false)) this.skipped.add(one);
    }
    return [...this.skipped];
  }

  /** One proposal for each thing done; all in one when rows moved, since the rest stands on the new order. */
  edits(): Edit[] {
    const out: Edit[] = [];
    for (const old of this.before) {
      const seen = new Set<string>();
      const groups = this.done.filter((d) => d.sheet === old.id).map((d) => d.places.filter(({ row, col }) => !seen.has(`${row}:${col}`) && Boolean(seen.add(`${row}:${col}`))));
      const changed = groups.map((places) => places.flatMap(({ row, col }): Placed[] => {
        const now = this.dressed(old.id, row, col);
        const was = old.rows[row]?.[col];
        return same(now, was) ? [] : [{ row, col, cell: isEmpty(now) && !now?.fill ? null : now! }];
      }));
      for (const cells of this.sorted ? [changed.flat()] : changed) if (cells.length) out.push({ op: { op: "set_cells", sheetId: old.id, cells: cells.sort((a, b) => a.row - b.row || a.col - b.col) } });
    }
    for (const sheet of this.sheets) if (this.made.has(sheet.id)) out.push({ op: { op: "add_sheet", sheet: { ...sheet, rows: sheet.rows.map((row, r) => row.map((_, c) => this.dressed(sheet.id, r, c) ?? { value: null })) } } });
    return out;
  }

  /** The sheets as they are after the work, for one that nobody has seen yet. */
  result(): Sheet[] {
    return this.sheets.map((s) => ({ ...s, rows: s.rows.map((row, r) => row.map((cell, c) => this.dressed(s.id, r, c) ?? cell)) }));
  }

  private dressed(id: string, row: number, col: number): Cell | undefined {
    const cell = this.at(id, row, col);
    if (cell?.author !== "cocoon" || !cell.formula || cell.format || typeof cell.value !== "number") return cell;
    const format = this.lookOf(this.sheets.find((s) => s.id === id)!, row, col);
    return format ? { ...cell, format } : cell;
  }

  /**
   * One look for a column under its title. A share is a division that stays small, and is shown in %;
   * long fractions get two decimals: 0.278, not 0.277777777778.
   */
  private lookOf(sheet: Sheet, row: number, col: number): Cell["format"] {
    const head = sheet.rows.slice(0, row).findLastIndex((line) => typeof line[col]?.value === "string" && !line[col]!.formula);
    const next = sheet.rows.findIndex((line, r) => r > row && typeof line[col]?.value === "string" && !line[col]!.formula);
    const mine = sheet.rows.slice(head + 1, next < 0 ? undefined : next).map((line) => line[col]).filter((c) => c?.formula && !c.format && typeof c.value === "number") as Cell[];
    if (mine.every((c) => cellText(c, "en").replace(/^.*\.|^-?\d+$/, "").length <= 2)) return undefined;
    const title = String(sheet.rows[head]?.[col]?.value ?? "");
    const own = mine.filter((c) => !/^=\s*(?:SUM|SOMME|AVERAGE|MOYENNE|MIN|MAX)\(/i.test(c.formula!));
    const share = /%|percent|pourcent|margin|marge|share|\bpart\b|\brate\b|taux/i.test(title) && own.length > 0 && own.every((c) => c.formula!.includes("/") && !/\*\s*100\b/.test(c.formula!)) && mine.every((c) => Math.abs(c.value as number) <= 5);
    return share ? "percent" : "number";
  }
}

/** The same to the eye: what it holds and how it looks. An empty cell with a colour is not an empty cell. */
const same = (a: Cell | undefined, b: Cell | undefined): boolean =>
  isEmpty(a) && isEmpty(b) ? a?.fill === b?.fill : a?.value === b?.value && a?.formula === b?.formula && a?.fill === b?.fill && Boolean(a?.bold) === Boolean(b?.bold) && a?.format === b?.format;

/** Where the data ends and where there is room: the model does not count the rows. */
export function edgesOf(sheet: Sheet, locale: LocaleCode): string {
  const last = sheet.rows.findLastIndex((row) => row.some((c) => !isEmpty(c))) + 1;
  const free = columnName(width(sheet));
  return locale === "fr" ? `Dernière ligne remplie : ${last}. Première colonne libre : ${free}.` : `Last filled row: ${last}. First free column: ${free}.`;
}

export const figures = (sheets: Sheet[]): string => sheets.flatMap((s) => s.rows.flatMap((r) => r.flatMap((c) => (isNumber(c) && typeof c.value === "number" ? [String(c.value)] : [])))).join("\n");
