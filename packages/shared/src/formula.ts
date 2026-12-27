/**
 * Calculation of sheets. Rows and columns are counted from 0. Dates are "YYYY-MM-DD" text, so they sort, compare
 * and travel as they are; a number shown as a date is a day number of Excel.
 */
export { MAX_COLS, MAX_ROWS, columnName, parseA1, toA1 } from "./formula/address.js";
export type { A1Range } from "./formula/address.js";
export { SUPPORTED_FUNCTIONS } from "./formula/functions.js";
export { recalculate } from "./formula/evaluate.js";
export { cellText, parseInput } from "./formula/format.js";
export { adjustFormula, areasRead, moveRow, normalizeFormula, quoteSheets, renameSheetInFormula, shiftFormula } from "./formula/references.js";
export type { ShapeChange } from "./formula/references.js";
