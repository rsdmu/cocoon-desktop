import type { Block, DocOp } from "../workspace.js";
import { DocOpError } from "./error.js";

export type CellsOp = Extract<DocOp, { op: "set_table_cells" }>;
type Table = Extract<Block, { type: "table" }>;

const plain = (text: string): string => text.replace(/[\u2610-\u2612\u2713-\u2718\u25a0\u25a1\u25fb\u25fc]/g, " ").replace(/\s+/g, " ").trim();
const sameWords = (a: string, b: string): boolean => a === b || plain(a) === plain(b);

/** Where a person is to write: a line, dots, a wide space, « [name] », or what Word says there. « Type of lease » is a label. */
const TO_FILL = /_{2,}|\.{4,}|…|\u2002{2,}|\[[^\]]{0,60}\]|\b(?:click (?:or tap )?(?:here|to )|tap here|(?:choose|select) an? (?:item|date|building block)\b|enter (?:text|a date|a value)\b|cliquez (?:ou appuyez )?(?:ici|pour )|(?:choisissez|s[ée]lectionnez) une? (?:[ée]l[ée]ment|date|bloc)|entrez (?:du texte|une date|une valeur))/iu;

/** The words of a cell that are not to be filled: « Phone: ____ » is « Phone: ». `open`: something may be written after them. */
function printed(text: string): { words: string; open: boolean } {
  const at = text.search(TO_FILL);
  return at < 0 ? { words: plain(text), open: false } : { words: plain(text.slice(0, at)), open: true };
}

const lines = (table: Table): string[][] => [table.headers, ...table.rows];

/** The printed words of a table, read once: a form is looked at again for each of its answers. */
const read = new WeakMap<Table, string[][]>();
function printedIn(table: Table): string[][] {
  const known = read.get(table) ?? lines(table).map((line) => line.map((words) => printed(words).words));
  read.set(table, known);
  return known;
}

/**
 * What stands now in the cells an op names. Null when the block is not a table, when a cell is not in it, or when the
 * label of the answer is not in the row nor above in the column.
 */
export function tableCells(block: Block | undefined, op: CellsOp): string[] | null {
  if (block?.type !== "table" || !op.cells.length) return null;
  const grid = lines(block);
  const label = op.beside?.trim();
  const now = op.cells.map(({ row, col }) => {
    const words = grid[row]?.[col];
    if (words === undefined || !label) return words;
    return grid[row]!.some((other, i) => i !== col && sameWords(other, label)) || grid.slice(0, row).some((line) => sameWords(line[col] ?? "", label)) ? words : undefined;
  });
  return now.every((words) => words !== undefined) ? now : null;
}

/** A cell that had words still has them; what was to be filled may be filled since. */
function stands(was: string | undefined, now: string | undefined): boolean {
  if (was === now || was === undefined) return true;
  const { words, open } = printed(was);
  if (!words) return true;
  return now !== undefined && (open ? plain(now).startsWith(words) : plain(now) === words);
}

/** Words that can name what is under them: not an amount, nor a date. */
const names = (text: string): boolean => /\p{L}/u.test(text) && !/\d/.test(text);

/**
 * Is each cell of the op still the same one? `was` is the table the answer was made for, `taken` the other answers written
 * in it since. The words of its row have to stand where they stood, as the headings above it and the titles of the parts:
 * the father's phone never lands under « Mother ». A row or a column that no words of its own tell apart from another must
 * hold what it held and the answers it got.
 */
export function sameCells(was: Block | undefined, now: Block | undefined, op: CellsOp, taken: readonly CellsOp[] = []): boolean {
  if (was?.type !== "table" || now?.type !== "table" || was.headers.length !== now.headers.length) return false;
  const [old, new_, fixed] = [lines(was), lines(now), printedIn(was)];
  const at = (row: number, col: number): string => `${row}:${col}`;
  const own = new Set(op.cells.map(({ row, col }) => at(row, col)));
  const put = new Map(taken.flatMap((one) => one.cells.map(({ row, col, text }) => [at(row, col), text])));
  /** What it held, or the answer it got. `blank`: a cell that was blank may have been filled by hand. */
  const holds = (row: number, col: number, blank = false): boolean => {
    const answer = put.get(at(row, col));
    const [before, after] = [old[row]?.[col] ?? "", new_[row]?.[col] ?? ""];
    return own.has(at(row, col)) || (answer === undefined && blank ? stands(before, after) : sameWords(answer ?? before, after));
  };
  /** Its words stand, or it holds the answer it got: « Phone: Click here to enter text. » becomes « Phone: 514 555-0199 ». */
  const still = (row: number, col: number): boolean => {
    const [answer, now] = [put.get(at(row, col)), new_[row]?.[col]];
    return stands(old[row]![col], now) || (answer !== undefined && now !== undefined && sameWords(answer, now));
  };
  const label = op.beside && plain(op.beside);
  /**
   * The words of a cell when they may be a heading. In a list of labels and answers, « Name | Marie » above « Phone | »
   * is another answer: the label of the row says it all.
   */
  const heads = (row: number, col: number, under: number): string => {
    const words = fixed[row]![col] ?? "";
    if (words === label) return words;
    const listed = old[row]!.length === 2 && fixed[under]![1 - col] === label && fixed[row]![1 - col];
    return !listed && (row === 0 || names(old[row]![col] ?? "")) ? words : "";
  };

  return op.cells.every(({ row, col }) => {
    const [line, here] = [old[row], new_[row]];
    if (!line || !here || !line.every((_, i) => own.has(at(row, i)) || still(row, i))) return false;
    const above = old.slice(0, row).map((_, i) => i);
    if (!above.every((i) => still(i, 0) && (!heads(i, col, row) || still(i, col)))) return false;

    const words = fixed[row]!.map((word, i) => (own.has(at(row, i)) ? "" : word));
    const rowKnown = fixed.every((other, i) => i === row || words.some((word, j) => word && word !== other[j])) && new_.every((other, i) => i === row || words.some((word, j) => word && line[j] !== other[j]));
    if (!rowKnown && (old.length !== new_.length || !line.every((_, i) => holds(row, i)))) return false;
    const alike = words.flatMap((word, i) => (word || i === col || above.some((j) => heads(j, col, row) && heads(j, col, row) !== heads(j, i, row)) ? [] : [i]));
    return !alike.length || old.every((_, i) => [col, ...alike].every((j) => holds(i, j, true)));
  });
}

export function withCells(block: Block, op: CellsOp): Table {
  if (!tableCells(block, op)) throw new DocOpError("not_found", `These cells are not in ${op.blockId}`);
  const table = block as Table;
  const put = (line: string[], row: number): string[] =>
    line.map((words, col) => op.cells.findLast((cell) => cell.row === row && cell.col === col)?.text ?? words);
  return { ...table, headers: put(table.headers, 0), rows: table.rows.map((line, i) => put(line, i + 1)), author: op.author ?? table.author };
}

/** « Phone | » and « Phone | 514 555-0199 »: the label and its cells, or their whole rows when no label is told. */
export function describeCells(block: Block, op: CellsOp): { before: string; after: string } {
  const label = op.beside?.trim();
  const said = (table: Table): string => {
    const grid = lines(table);
    if (label) return [label, ...op.cells.map(({ row, col }) => grid[row]![col])].join(" | ").trimEnd();
    return [...new Set(op.cells.map(({ row }) => row))].map((row) => grid[row]!.join(" | ").trimEnd()).join("\n");
  };
  const after = said(withCells(block, op));
  return { before: said(block as Table), after };
}
