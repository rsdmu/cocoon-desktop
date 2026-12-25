import { cellText, columnName, newId, normalizeFormula, parseA1, parseInput, recalculate, shiftFormula, toA1, type A1Range, type Cell, type LocaleCode, type Sheet } from "@cocoon/shared";
import { fold } from "./language.js";
import { parseLine } from "./protocol.js";
import { isEmpty, isNumber, isTotal, known, sumsFor, width, type Edit, type Placed } from "./sheets.js";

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
  refused = 0;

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

  /** The formula of the first row, copied down as in a spreadsheet. Rows without anything in them stay so. */
  private fill(sheet: Sheet, at: A1Range, value: string): boolean {
    const cell = this.read(value);
    if (!cell || at.startCol > width(sheet) + 20) return false;
    const last = sheet.rows.findLastIndex((row) => row.some((c) => !isEmpty(c)));
    const places: Placed[] = [];
    const end = at.endRow > at.startRow ? Math.min(at.endRow, last) : last;
    for (let row = at.startRow; row <= end; row += 1) {
      const line = sheet.rows[row] ?? [];
      if (line.every((c) => isEmpty(c)) || (row > at.startRow && isTotal(line))) continue;
      for (let col = at.startCol; col <= at.endCol; col += 1) {
        const format = cell.format ?? line[col]?.format;
        places.push({ row, col, cell: { ...cell, ...(cell.formula ? { formula: shiftFormula(cell.formula, row - at.startRow, col - at.startCol) } : {}), ...(format ? { format } : {}), ...(line[col]?.fill ? { fill: line[col]!.fill } : {}) } });
      }
    }
    return places.length > 0 && this.put(sheet, places, true);
  }

  /** Whole rows move, so that nothing is left beside another name. Titles and totals stay where they are. */
  private sort(sheet: Sheet, at: A1Range, keys: Key[]): boolean {
    const rows = this.rowsIn(sheet, at);
    if (!keys.length || rows.length < 2) return false;
    const order = [...rows].sort(this.by(sheet, keys));
    const columns = width(sheet);
    const places = rows.flatMap((to, i): Placed[] => {
      const from = order[i]!;
      return Array.from({ length: columns }, (_, col) => {
        const cell = sheet.rows[from]?.[col];
        return { row: to, col, cell: isEmpty(cell) ? null : cell!.formula ? { ...cell!, formula: shiftFormula(cell!.formula, to - from, 0) } : cell! };
      });
    });
    this.sorted = true;
    return this.put(sheet, places);
  }

  /** A new tab with the title row and the rows that answer the condition, counted by code. */
  private copy(sheet: Sheet, { at, name, where, keys }: Extract<SheetAct, { act: "copy" }>): boolean {
    const title = name.replace(/[\\/?*[\]:]/g, " ").slice(0, 31).trim();
    if (!title || this.sheets.some((s) => fold(s.name) === fold(title))) return false;
    let rows = this.rowsIn(sheet, at);
    const first = rows[0];
    if (first === undefined) return false;
    if (where) {
      const test = normalizeFormula(where.startsWith("=") ? where : `=${where}`);
      const free = width(sheet) + 1;
      // The model writes the test for one row; the row it speaks of is the first one it names.
      const written = Number(/[A-Z]{1,2}\$?(\d+)/.exec(test.replace(/"[^"]*"/g, ""))?.[1] ?? first + 1) - 1;
      const probe = { ...sheet, rows: sheet.rows.map((row, r) => (rows.includes(r) ? [...Array.from({ length: free }, (_, c) => row[c] ?? { value: null }), { value: null, formula: shiftFormula(test, r - written, 0) }] : row)) };
      const tried = recalculate(this.sheets.map((s) => (s.id === sheet.id ? probe : s))).find((s) => s.id === sheet.id)!;
      if (rows.some((r) => tried.rows[r]?.[free]?.error)) return false;
      rows = rows.filter((r) => tried.rows[r]?.[free]?.value === true);
    }
    if (keys.length) rows = [...rows].sort(this.by(sheet, keys));
    const line = (r: number): Cell[] => Array.from({ length: at.endCol - at.startCol + 1 }, (_, i) => {
      const { formula: _formula, error: _error, ...cell } = sheet.rows[r]?.[at.startCol + i] ?? { value: null };
      return { ...cell, author: "cocoon" };
    });
    const head = first > 0 ? [line(first - 1).map((c) => ({ ...c, bold: true }))] : [];
    const made: Sheet = { id: newId("sh"), name: title, rows: [...head, ...rows.map(line)], charts: [] };
    this.sheets = [...this.sheets, made];
    this.made.add(made.id);
    this.latest = made.id;
    return true;
  }

  /** The rows of data in a range: not the titles, the totals or the empty ones. */
  private rowsIn(sheet: Sheet, at: A1Range): number[] {
    const single = at.startRow === at.endRow;
    const end = single ? sheet.rows.length - 1 : Math.min(at.endRow, sheet.rows.length - 1);
    const rows = Array.from({ length: Math.max(0, end - at.startRow + 1) }, (_, i) => at.startRow + i).filter((r) => sheet.rows[r]!.some((c) => !isEmpty(c)) && !isTotal(sheet.rows[r]!));
    const titles = rows.length > 1 && sheet.rows[rows[0]!]!.every((c) => isEmpty(c) || typeof c.value === "string") && (rows[0] === 0 || sheet.rows[rows[0]!]!.some((c) => c.bold));
    return titles ? rows.slice(1) : rows;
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
   * The formulas that do not calculate. A column where a few rows lack a figure shows nothing in those rows;
   * any other formula with an error is taken out, and told.
   */
  settle(): Wrong[] {
    const wrong: Wrong[] = [];
    for (const { sheet, places, filled } of [...this.done]) {
      const bad = places.filter((p) => p.cell?.formula && this.at(sheet, p.row, p.col)?.error);
      if (!bad.length) continue;
      const mine = this.sheets.find((s) => s.id === sheet)!;
      if (filled && bad.length * 2 < places.length && bad.every((p) => this.at(sheet, p.row, p.col)!.error !== "#NAME?")) {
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

  /** One proposal for each thing done; all in one when rows moved, since the rest stands on the new order. */
  edits(): Edit[] {
    const out: Edit[] = [];
    for (const old of this.before) {
      const seen = new Set<string>();
      const groups = this.done.filter((d) => d.sheet === old.id).map((d) => d.places.filter(({ row, col }) => !seen.has(`${row}:${col}`) && Boolean(seen.add(`${row}:${col}`))));
      const changed = groups.map((places) => places.flatMap(({ row, col }): Placed[] => {
        const now = this.dressed(old.id, row, col);
        const was = old.rows[row]?.[col];
        return (isEmpty(now) && isEmpty(was)) || (now?.value === was?.value && now?.formula === was?.formula) ? [] : [{ row, col, cell: isEmpty(now) ? null : now! }];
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

  /** A share is shown in %, and a long fraction with two decimals: 0.278, not 0.277777777778. */
  private dressed(id: string, row: number, col: number): Cell | undefined {
    const cell = this.at(id, row, col);
    if (!cell?.formula || cell.format || typeof cell.value !== "number" || cellText(cell, "en").replace(/^.*\.|^\d+$/, "").length <= 2) return cell;
    const title = this.sheets.find((s) => s.id === id)?.rows.slice(0, row).findLast((r) => typeof r[col]?.value === "string")?.[col]?.value;
    const share = Math.abs(cell.value) <= 5 && /%|percent|pourcent|margin|marge|share|\bpart\b|\brate\b|taux/i.test(String(title ?? "")) && !/\*\s*100\b/.test(cell.formula);
    return { ...cell, format: share ? "percent" : "number" };
  }
}

/** Where the data ends and where there is room: the model does not count the rows. */
export function edgesOf(sheet: Sheet, locale: LocaleCode): string {
  const last = sheet.rows.findLastIndex((row) => row.some((c) => !isEmpty(c))) + 1;
  const free = columnName(width(sheet));
  return locale === "fr" ? `Dernière ligne remplie : ${last}. Première colonne libre : ${free}.` : `Last filled row: ${last}. First free column: ${free}.`;
}

export const figures = (sheets: Sheet[]): string => sheets.flatMap((s) => s.rows.flatMap((r) => r.flatMap((c) => (isNumber(c) && typeof c.value === "number" ? [String(c.value)] : [])))).join("\n");
