import { recalculate, toA1, type Cell } from "@cocoon/shared";
import { worked } from "./deckMend.js";
import { isNumber } from "./sheets.js";
import { saysTotal } from "./sheetRows.js";

/** « =6*48.5+75+450 » under cells that hold these figures: a total that would not follow when one of them is changed. */

const FIGURES_ONLY = /^=[\d\s.()+*/%-]+$/;

/** « 6*48.5+(9-7)*14+75 » in the parts that it adds up; null when it adds nothing. */
function partsOf(sum: string): string[] | null {
  const parts = [""];
  let depth = 0;
  for (const sign of sum) {
    if (sign === "(") depth += 1;
    if (sign === ")") depth -= 1;
    if (!depth && sign === "+") parts.push("");
    else parts[parts.length - 1] += sign;
  }
  return parts.length > 1 && parts.every(Boolean) ? parts : null;
}

/** The first of the cells right above that hold these figures, each of them once and nothing else; null when they do not. */
function heldAbove(shown: Cell[][], row: number, col: number, parts: string[]): number | null {
  const left = parts.map((part) => worked(`=${part}`));
  const first = row - parts.length;
  const isLine = (r: number): boolean => isNumber(shown[r]?.[col]) && !saysTotal(String(shown[r]![0]?.value ?? ""), true);
  // One more figure above them was left out on purpose, or forgotten: not for code to say.
  if (first < 1 || isLine(first - 1)) return null;
  for (let r = first; r < row; r += 1) {
    const at = isLine(r) ? left.findIndex((value) => value !== null && Math.abs(value - Number(shown[r]![col]!.value)) < 1e-6) : -1;
    if (at < 0) return null;
    left.splice(at, 1);
  }
  return first;
}

/** The totals point to the cells above them, and « =(6*48.5+75+450)-500 » points to its total. Changes `rows`. */
export function pointed(rows: Cell[][]): void {
  const typed = rows.map((row) => row.map((cell) => (FIGURES_ONLY.test(cell?.formula ?? "") ? cell.formula!.slice(1).replace(/\s/g, "") : "")));
  if (!typed.some((row) => row.some((sum) => sum.includes("+")))) return;
  const shown = recalculate([{ id: "x", name: "x", charts: [], rows }])[0]!.rows;
  const found = new Map<string, string>();
  rows.forEach((row, r) => {
    if (!saysTotal(String(row[0]?.value ?? ""), true)) return;
    const sums = typed[r]!.map((sum, c) => {
      const parts = c ? partsOf(sum) : null;
      const first = parts && heldAbove(shown, r, c, parts);
      return first ? `=SUM(${toA1(first, c)}:${toA1(r - 1, c)})` : "";
    });
    sums.forEach((formula, c) => {
      if (!formula) return;
      row[c] = { ...row[c]!, formula };
      found.set(typed[r]![c]!, toA1(r, c));
      // « Total | 2530 | 2530 »: the same total under the names of the things says nothing more.
      row.forEach((cell, i) => { if (i !== c && typed[r]![i] === typed[r]![c] && !sums[i] && typeof shown[r - 1]?.[i]?.value === "string") row[i] = { ...cell, value: null, formula: undefined }; });
    });
  });
  if (!found.size) return;
  rows.forEach((row, r) => row.forEach((cell, c) => {
    const sum = typed[r]![c]!;
    if (!sum || cell.formula?.slice(1).replace(/\s/g, "") !== sum) return;
    // The longest first: « Left » holds the total, and « Each » holds « Left ».
    const formula = [...found].sort(([a], [b]) => b.length - a.length).reduce((out, [total, at]) => (out.startsWith(`${total}-`) || out.startsWith(`${total}+`) ? `${at}${out.slice(total.length)}` : out.replaceAll(`(${total})`, at)), sum);
    if (formula === sum) return;
    row[c] = { ...cell, formula: `=${formula}` };
    if (/[-+]/.test(sum)) found.set(sum, toA1(r, c));
  }));
}
