import { cellText, columnName, newId, normalizeFormula, parseA1, parseInput, recalculate, shiftFormula, toA1, type A1Range, type Cell, type CellFill, type LocaleCode, type Sheet } from "@cocoon/shared";
import { amountIn } from "./invoices/amounts.js";
import { fold } from "./language.js";
import type { Key, SheetAct } from "./sheetActs.js";
import { cellsIn, countedTwice, forEachRow, forRow, guessed, isTotal, joined, mostlyWords, namesColumn, nothingYet, rowsNamed, rowsOf, smallTable, sumsOfCells, tableAt, takenOnce, titlesOver, typedUnder, unreadBeside, unreadIn, wholeSums, type Table } from "./sheetRows.js";
import { changedBy, heldByOrder, inOrder, placeAfter, readingMoved, type NewOrder } from "./sheetSort.js";
import { looksOf } from "./sheetLook.js";
import { isSummed, missedBy, sumsBy, sumsFor, type ByName } from "./sheetTotals.js";
import { isEmpty, unknownIn, width, type Edit, type Placed } from "./sheets.js";
import { LINE } from "./words.js";

/** A line that does not work, told to the model once so that it can write it again. */
export interface Wrong { ref: string; formula: string; error: string }

/** What one line of the model changed, before the whole is calculated. */
interface Done { sheet: string; places: Placed[]; filled: boolean }

export class SheetWork {
  private sheets: Sheet[];
  private acts: readonly SheetAct[] = [];
  private readonly done: Done[] = [];
  private readonly made = new Set<string>();
  private sorted = false;
  /** How the sheets were before what is still to check: as they came, or as the last sort left them. */
  private base: Sheet[];
  /** What was done up to here works, or was taken out. */
  private checked = 0;
  private readonly byName: Array<{ sheet: string; made: ByName }> = [];
  /** A cell that holds the order of the rows: they were not sorted. */
  readonly unsorted: string[] = [];
  /** Cells outside of a sorted table that read some of its rows. */
  readonly moved: string[] = [];
  /** The new tab that a total without a name is for; empty when it could not be made. */
  private latest: string | null = null;
  private readonly told: Wrong[] = [];
  private readonly skipped = new Set<string>();
  refused = 0;
  /** New tabs with some of the rows: they hold values, and the person is told. */
  readonly copies: string[] = [];
  private readonly fills = new Map<CellFill, string>();
  /** The rows and columns that were sorted, when the table was not sure. */
  readonly extents: string[] = [];
  /** « B3 (to come) »: sorted by amounts, and holds none. */
  readonly last = new Set<string>();

  /** `insisted`: the cells that the model was told about already, and writes again. `request`: the words of the person. */
  constructor(private readonly before: Sheet[], private readonly home: Sheet, private readonly given: Set<number>, private readonly locale: LocaleCode, private readonly insisted: ReadonlySet<string> = new Set(), private readonly request = "") {
    this.sheets = before;
    this.base = before;
  }

  /** « CELL E1: Amount » in the same answer, over « Delivered on »: the column that is filled is taken for a free one. */
  private retitled(sheet: Sheet, { startRow, startCol }: A1Range): boolean {
    return this.acts.some((act) => act.act === "cell" && act.at.startCol === startCol && act.at.startRow < startRow && !act.value.startsWith("=") && this.named(act.sheet, false) === sheet
      && typeof sheet.rows[act.at.startRow]?.[startCol]?.value === "string" && fold(act.value) !== fold(String(sheet.rows[act.at.startRow]![startCol]!.value)));
  }

  /** A line of this answer goes down over what a person typed under this title. */
  private goesOver(sheet: Sheet, row: number, col: number): boolean {
    return this.acts.some((act) => act.act === "fill" && act.value.startsWith("=") && act.at.startCol === col && act.at.startRow > row && this.named(act.sheet, false) === sheet && typedUnder(sheet, rowsOf(sheet, act.at, tableAt(sheet, act.at)), col) !== undefined);
  }

  run(acts: SheetAct[]): void {
    this.acts = acts;
    for (const act of acts) {
      const sheet = this.named(act.sheet, act.act === "total");
      if (!sheet || !this.take(sheet, act)) this.refused += 1;
      else this.sheets = recalculate(this.sheets);
    }
  }

  private named(name: string | null, afterCopy: boolean): Sheet | undefined {
    if (name) return this.sheets.find((s) => fold(s.name) === fold(name.trim()));
    // The total of a tab that could not be made is not for the list it was made from.
    return this.sheets.find((s) => s.id === (afterCopy ? this.latest ?? this.home.id : this.home.id));
  }

  /** Not done, and the model is told why. */
  private refuse(ref: string, formula: string, error: string): false {
    this.told.push({ ref, formula, error });
    return false;
  }

  private take(sheet: Sheet, act: SheetAct): boolean {
    // « The first three in green », of an order that was not made.
    if (this.unsorted.length && (act.act === "colour" || act.act === "copy") && !act.where) return false;
    switch (act.act) {
      case "cell": return this.cell(sheet, act.at, act.value);
      case "fill": return this.fill(sheet, act.at, act.value);
      case "sort": return this.sort(sheet, act.at, act.keys);
      case "copy": return this.copy(sheet, act);
      case "colour": return this.colour(sheet, act);
      case "total": {
        if (act.by !== null) return this.sumBy(sheet, act.columns, act.by);
        const cells = sumsFor(sheet, "SUM", this.locale, { ...act, ...this.added(sheet, act.columns) });
        return cells.length > 0 ? this.put(sheet, cells) : isSummed(sheet, act.columns);
      }
    }
  }

  private sumBy(sheet: Sheet, columns: number[], by: number): boolean {
    const made = sumsBy(sheet, columns, by, this.locale);
    if (!made) return false;
    this.byName.push({ sheet: sheet.id, made });
    return this.put(sheet, made.cells);
  }

  /** The small table that this answer has just put beside a long one: its total goes right under it. */
  private added(sheet: Sheet, columns: number[]): { table: Table; end: number } | null {
    const was = this.before.find((s) => s.id === sheet.id);
    const isNew = (col: number): boolean => was !== undefined && was.rows.every((row) => isEmpty(row[col]));
    if (!columns.length || !columns.every(isNew)) return null;
    const to = Math.max(...columns);
    let from = Math.min(...columns);
    while (from > 0 && isNew(from - 1)) from -= 1;
    const rows = sheet.rows.map((_, r) => r).filter((r) => sheet.rows[r]!.slice(from, to + 1).some((c) => !isEmpty(c)));
    const table = smallTable(sheet, { startRow: rows[0]! + 1, endRow: rows.at(-1)!, startCol: from, endCol: to });
    return table && { table, end: rows.at(-1)! };
  }

  private read(at: A1Range, value: string): Cell | null {
    const cell = value.startsWith("=") ? { value: null, formula: wholeSums(normalizeFormula(value)) } : parseInput(value, this.locale);
    const [unknown] = unknownIn(cell, this.given);
    const twice = countedTwice(cell.formula ?? "");
    if (unknown === undefined && !twice) return { ...cell, author: "cocoon" };
    this.refuse(toA1(at.startRow, at.startCol), value, twice ? LINE.twice(this.locale, twice) : LINE.notGiven(this.locale, String(unknown)));
    return null;
  }

  private cell(sheet: Sheet, at: A1Range, value: string): boolean {
    const { startRow: row, startCol: col } = at;
    const cell = this.read(at, value);
    if (!cell || row > sheet.rows.length + 50 || col > width(sheet) + 20) return false;
    const old = sheet.rows[row]?.[col];
    // The amount of a person, written over the name of their team: the column is not the right one.
    if (typeof cell.value === "number" && !this.insisted.has(toA1(row, col)) && mostlyWords(sheet, row, col)) return this.refuse(toA1(row, col), value, LINE.holdsWords(this.locale, String(old!.value)));
    // « Amount », written over « Delivered on », and a formula to go down over the days that stand there.
    if (typeof cell.value === "string" && typeof old?.value === "string" && fold(cell.value) !== fold(old.value) && !this.insisted.has(toA1(row, col)) && this.goesOver(sheet, row, col)) return this.refuse(toA1(row, col), value, LINE.holdsWords(this.locale, old.value));
    const format = cell.format ?? old?.format ?? (cell.formula ? sheet.rows[row - 1]?.[col]?.format : undefined);
    const title = row === 0 ? sheet.rows[0]?.some((c) => c.bold) : old?.bold;
    return this.put(sheet, [{ row, col, cell: { ...cell, ...(format ? { format } : {}), ...(title ? { bold: true } : {}), ...(old?.fill ? { fill: old.fill } : {}) } }]);
  }

  /** The formula of the first row, copied down as in a spreadsheet, to the end of the table it reads. */
  private fill(sheet: Sheet, at: A1Range, value: string): boolean {
    if (!value) return this.goDown(sheet, at);
    // « FILL D9: =D7+D8 », written for the total row: it is for that cell, not for what stands under the table.
    if (at.startRow === at.endRow && isTotal(sheet, at.startRow, tableAt(sheet, at))) return this.cell(sheet, at, value);
    const cell = this.read(at, value);
    if (!cell || at.startCol > width(sheet) + 20) return false;
    let own = this.beside(sheet, at, cell.formula ?? "", at.startRow);
    const formula = cell.formula && !rowsNamed(cell.formula).length ? forEachRow(cell.formula, own.rows, own.table) : cell.formula;
    // « C1:C9: =B2*2 » starts on the titles: the formula says itself for which row it is written.
    if (formula && !own.rows.includes(at.startRow)) own = rowsNamed(formula).map((row) => this.beside(sheet, at, formula, row)).find((o) => o.rows.includes(o.written)) ?? own;
    const { written, reads, table, rows } = own;
    const typed = formula && !this.insisted.has(toA1(at.startRow, at.startCol)) ? typedUnder(sheet, rows, at.startCol) : undefined;
    if (typed && (this.retitled(sheet, at) || !namesColumn(this.request, sheet, at.startRow, at.startCol))) return this.refuse(toA1(at.startRow, at.startCol), value, LINE.holdsWords(this.locale, cellText(typed, this.locale)));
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

  /** « FILL I2:J7 » alone: the formulas of its first row go down, as with the handle of a spreadsheet. */
  private goDown(sheet: Sheet, at: A1Range): boolean {
    const row = sheet.rows[at.startRow] ?? [];
    const places = Array.from({ length: at.endCol - at.startCol + 1 }, (_, i) => at.startCol + i).flatMap((col): Placed[] => {
      const { formula, value: _value, error: _error, ...look } = row[col] ?? { value: null };
      return formula ? Array.from({ length: at.endRow - at.startRow }, (_, i) => ({ row: at.startRow + 1 + i, col, cell: { value: null, formula: shiftFormula(formula, i + 1, 0), ...look } })) : [];
    });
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
  private sort({ id }: Sheet, at: A1Range, keys: Key[]): boolean {
    // A formula of this answer that does not work must not move: its place would be another row's.
    this.check();
    this.sheets = recalculate(this.sheets);
    const [was, sheet] = [this.sheets, this.sheets.find((s) => s.id === id)!];
    const table = smallTable(sheet, at) ?? tableAt(sheet, at);
    const rows = rowsOf(sheet, at, table);
    if (!keys.length || rows.length < 2 || keys.some((k) => k.col < table.from || k.col > table.to)) return false;
    const { compare, unread } = this.by(sheet, rows, keys);
    const sorted: NewOrder = { sheet, table, rows, order: [...rows].sort(compare) };
    const held = heldByOrder(sorted);
    if (held === null) {
      this.put(sheet, inOrder(sorted));
      this.sheets = recalculate(this.sheets);
    }
    const changed = held ?? changedBy(sorted, this.sheets.find((s) => s.id === id)!);
    if (changed !== null) {
      this.sheets = was;
      this.done.length = this.checked;
      this.unsorted.push(changed);
      return true;
    }
    this.sorted = true;
    this.base = this.sheets;
    this.checked = this.done.length;
    if (guessed(sheet, at, table, rows)) this.extents.push(`${toA1(rows[0]!, table.from)}:${toA1(rows.at(-1)!, table.to)}`);
    this.moved.push(...readingMoved(this.sheets, sorted));
    // « D2 » was named as not counted, and stands in another row now.
    for (const one of unread) this.last.add(one);
    for (const list of [this.skipped, this.last]) {
      const told = [...list];
      list.clear();
      for (const one of told) list.add(one.replace(/^[A-Z]+\d+(?= \()/, (ref) => placeAfter(sorted, ref)));
    }
    return true;
  }

  /** The rows that answer a condition, or null when it does not work out. The model writes it for the first row it names. */
  private rowsWhere(sheet: Sheet, at: A1Range, rows: number[], where: string): number[] | null {
    const test = forEachRow(normalizeFormula(`=${joined(where.replace(/(^|\s(?:AND|OR|ET|OU)\s+)=/gi, "$1"))}`), rows, tableAt(sheet, at));
    const [written] = rowsNamed(test);
    // The same answer for every row is no choice.
    if (written === undefined) return null;
    const free = width(sheet) + 1;
    const asked = new Set(rows);
    const own = (r: number): string => forRow(test, written, r);
    const probe = { ...sheet, rows: sheet.rows.map((row, r) => (asked.has(r) ? [...Array.from({ length: free }, (_, c) => row[c] ?? { value: null }), { value: null, formula: nothingYet(sheet, own(r)) }] : row)) };
    const tried = recalculate(this.sheets.map((s) => (s.id === sheet.id ? probe : s))).find((s) => s.id === sheet.id)!;
    if (rows.some((r) => tried.rows[r]?.[free]?.error)) return null;
    return rows.filter((r) => {
      const words = unreadBeside(sheet, own(r));
      for (const one of words) this.skipped.add(one);
      return !words.length && tried.rows[r]?.[free]?.value === true;
    });
  }

  private colour(sheet: Sheet, { at, fill, where }: Extract<SheetAct, { act: "colour" }>): boolean {
    // Without a condition, the cells named are the ones meant, a title or a total too.
    const named = Array.from({ length: Math.min(at.endRow, sheet.rows.length - 1) - at.startRow + 1 }, (_, i) => at.startRow + i);
    const rows = where ? this.rowsWhere(sheet, at, rowsOf(sheet, at, tableAt(sheet, at)), where) : named;
    if (!rows) return this.refuse(`COLOUR ${toA1(at.startRow, at.startCol)}:${toA1(at.endRow, at.endCol)} WHERE`, where ?? "", LINE.noTest(this.locale));
    const places = rows.flatMap((row) => Array.from({ length: at.endCol - at.startCol + 1 }, (_, i): Placed => {
      const { fill: _old, ...cell } = sheet.rows[row]?.[at.startCol + i] ?? { value: null };
      return { row, col: at.startCol + i, cell: { ...cell, ...(fill ? { fill } : {}) } };
    }));
    if (fill) this.fills.set(fill, sheet.id);
    return !places.length || this.put(sheet, places);
  }

  /** The rows that have a colour given now, to say them in words: a colour alone is not seen by everyone. */
  coloured(): Array<{ fill: CellFill; rows: number[] }> {
    return [...this.fills].map(([fill, id]) => ({ fill, rows: this.sheets.find((s) => s.id === id)!.rows.flatMap((row, r) => (row.some((c) => c?.fill === fill) ? [r + 1] : [])) }));
  }

  /** A new tab with the title row and the rows that answer the condition, counted by code. */
  private copy(sheet: Sheet, { at, name, where, keys }: Extract<SheetAct, { act: "copy" }>): boolean {
    const title = name.replace(/[\\/?*[\]:]/g, " ").slice(0, 31).trim();
    this.latest = "";
    if (!title || this.sheets.some((s) => fold(s.name) === fold(title))) return false;
    const table = tableAt(sheet, at);
    const all = rowsOf(sheet, at, table);
    const first = all[0];
    let rows = where ? this.rowsWhere(sheet, at, all, where) : all;
    if (first === undefined || !rows) return first !== undefined && this.refuse(`COPY ${toA1(at.startRow, at.startCol)}:${toA1(at.endRow, at.endCol)} TO ${name} WHERE`, where ?? "", LINE.noTest(this.locale));
    if (keys.length) {
      const { compare, unread } = this.by(sheet, rows, keys);
      rows = [...rows].sort(compare);
      for (const one of unread) this.last.add(one);
    }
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

  /** The order of rows, and the cells of a column of amounts where no amount can be read. */
  private by(sheet: Sheet, rows: number[], keys: Key[]): { compare: (a: number, b: number) => number; unread: string[] } {
    const words = new Intl.Collator(this.locale, { numeric: true, sensitivity: "base" });
    const unread: string[] = [];
    const columns = keys.map(({ col, down }) => {
      const amounts = this.amounts(sheet, rows, col);
      for (const r of rows) if (amounts && !isEmpty(sheet.rows[r]![col]) && amounts.get(r) === null) unread.push(`${toA1(r, col)} (${String(sheet.rows[r]![col]!.value).slice(0, 40)})`);
      return { col, down, amounts };
    });
    const compare = (a: number, b: number): number => {
      for (const { col, down, amounts } of columns) {
        const [x, y] = [sheet.rows[a]?.[col], sheet.rows[b]?.[col]];
        const [m, n] = [amounts?.get(a), amounts?.get(b)];
        // What is empty or has no amount goes last, in both directions.
        const [i, k] = [isEmpty(x) ? 2 : m === null ? 1 : 0, isEmpty(y) ? 2 : n === null ? 1 : 0];
        if (i || k) {
          if (i !== k) return i - k;
          continue;
        }
        const [v, w] = [m ?? x!.value, n ?? y!.value];
        const side = typeof v === "number" && typeof w === "number" ? v - w : words.compare(String(v), String(w));
        if (side) return down ? -side : side;
      }
      return a - b;
    };
    return { compare, unread };
  }

  /** « 900 », « 1 000 € », « 50 »: each row's amount, when at least half of the column is amounts. Null for the others, like the apartments « 2 », « 2B », « 3 ». */
  private amounts(sheet: Sheet, rows: number[], col: number): Map<number, number | null> | null {
    const cells = rows.filter((r) => !isEmpty(sheet.rows[r]![col])).map((r) => ({ r, cell: sheet.rows[r]![col]! }));
    const written = cells.filter(({ cell }) => typeof cell.value === "string" && amountIn(cell.value.trim(), true) !== null).length;
    const plain = written + cells.filter(({ cell }) => typeof cell.value === "number").length;
    if (!(written || cells.some(({ cell }) => cell.format === "currency")) || plain * 2 < cells.length) return null;
    return new Map(cells.map(({ r, cell }) => [r, typeof cell.value === "number" ? cell.value : amountIn(String(cell.value))]));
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

  /** The same places, where formulas that are surely wrong are put right. */
  private corrected(id: string, places: Placed[]): Placed[] {
    const mine = this.sheets.find((s) => s.id === id)!;
    const own = places.filter((p) => p.cell?.formula);
    const once = own.map((p) => takenOnce(mine.rows, p.cell!.formula!));
    const right = sumsOfCells(mine, once) ?? once;
    if (right.every((formula, i) => formula === own[i]!.cell!.formula)) return places;
    const put = new Map(own.map((p, i) => [p, right[i]!]));
    const out = places.map((p) => (put.has(p) ? { ...p, cell: { ...p.cell!, formula: put.get(p)! } } : p));
    this.put(mine, out);
    this.sheets = recalculate(this.sheets);
    return out;
  }

  /** What does not work, once all is done. */
  settle(): Wrong[] {
    this.check();
    for (const { sheet, made } of this.byName) {
      const mine = this.sheets.find((s) => s.id === sheet)!;
      if (!missedBy(mine, made)) continue;
      this.put(mine, made.cells.map((p) => ({ ...p, cell: this.base.find((s) => s.id === sheet)?.rows[p.row]?.[p.col] ?? null })));
      this.refused += 1;
    }
    return [...this.told];
  }

  /**
   * The formulas that do not calculate. In a column where a few rows lack a figure, those rows show nothing;
   * any other formula with an error is taken out, and told.
   */
  private check(): void {
    const fresh = this.done.slice(this.checked);
    // « FILL G2:H9 », then « FILL H2:H9 »: a cell belongs to the last line that wrote it.
    const last = new Map(fresh.flatMap(({ sheet, places }) => places.map((p) => [`${sheet} ${p.row}:${p.col}`, p] as const)));
    for (const { sheet, places: all, filled } of fresh) {
      const places = this.corrected(sheet, all.filter((p) => last.get(`${sheet} ${p.row}:${p.col}`) === p));
      const bad = places.filter((p) => p.cell?.formula && this.at(sheet, p.row, p.col)?.error);
      if (!bad.length) continue;
      const mine = this.sheets.find((s) => s.id === sheet)!;
      if (filled && bad.length * 2 < places.length && bad.every((p) => this.at(sheet, p.row, p.col)!.error !== "#NAME?")) {
        for (const p of bad) this.tell(mine, p);
        this.put(mine, places.flatMap((p) => (p.cell?.formula ? [{ ...p, cell: { ...p.cell, formula: `=IFERROR(${p.cell.formula.slice(1)},"")` } }] : [])));
      } else {
        for (const p of bad.slice(0, 5)) this.refuse(`${mine.id === this.home.id ? "" : `${mine.name}!`}${toA1(p.row, p.col)}`, p.cell!.formula!, this.at(sheet, p.row, p.col)!.error!);
        const old = this.base.find((s) => s.id === sheet);
        this.put(mine, bad.map((p) => ({ ...p, cell: old?.rows[p.row]?.[p.col] ?? null })));
        this.refused += bad.length;
      }
      this.sheets = recalculate(this.sheets);
    }
    this.checked = this.done.length;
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
    const format = looksOf(this.sheets.find((s) => s.id === id)!, col)[row];
    return format ? { ...cell, format } : cell;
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
