import { cellText, type Cell, type Sheet } from "@cocoon/shared";

type Look = Cell["format"];

/** A share is a division that stays small, and is shown in %; long fractions get two decimals: 0.278, not 0.277777777778. */
function lookOf(title: string, cells: Cell[]): Look {
  const mine = cells.filter((c) => c?.formula && !c.format && typeof c.value === "number");
  if (mine.every((c) => cellText(c, "en").replace(/^.*\.|^-?\d+$/, "").length <= 2)) return undefined;
  const own = mine.filter((c) => !/^=\s*(?:SUM|SOMME|AVERAGE|MOYENNE|MIN|MAX)\(/i.test(c.formula!));
  const share = /%|percent|pourcent|margin|marge|share|\bpart\b|\brate\b|taux/i.test(title) && own.length > 0 && own.every((c) => c.formula!.includes("/") && !/\*\s*100\b/.test(c.formula!)) && mine.every((c) => Math.abs(c.value as number) <= 5);
  return share ? "percent" : "number";
}

const isTitle = (cell: Cell | undefined): boolean => typeof cell?.value === "string" && !cell.formula;
/** A sheet that changes is another object: what was read of it stays true. */
const read = new WeakMap<Sheet, Map<number, Look[]>>();

/** One look for a column under each of its titles, row by row. Read once: a long column asks for it at every cell. */
export function looksOf(sheet: Sheet, col: number): Look[] {
  const known = read.get(sheet) ?? new Map<number, Look[]>();
  read.set(sheet, known);
  const found = known.get(col);
  if (found) return found;
  const looks: Look[] = [];
  let from = 0;
  for (let row = 0; row <= sheet.rows.length; row += 1) {
    if (row < sheet.rows.length && !isTitle(sheet.rows[row]![col])) continue;
    const title = from > 0 ? String(sheet.rows[from - 1]![col]?.value ?? "") : "";
    const look = lookOf(title, sheet.rows.slice(from, row).map((line) => line[col]!));
    for (let r = from; r < row; r += 1) looks[r] = look;
    looks[row] = undefined;
    from = row + 1;
  }
  known.set(col, looks);
  return looks;
}
