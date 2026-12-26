import { useRef, type KeyboardEvent } from "react";
import { letterOf } from "@cocoon/kit";
import type { Sheet } from "@cocoon/shared";
import { jump, rangeOf, usedSize, type Pos, type Sel } from "./range.js";
import type { CellAct } from "./SheetTools.js";

interface Options {
  sheet: Sheet;
  sel: Sel;
  rows: number;
  cols: number;
  readOnly: boolean;
  /** How many rows a page of the screen holds. */
  page: () => number;
  onSelect: (sel: Sel) => void;
  onEdit: () => void;
  onType: () => void;
  onAct: (act: CellAct) => void;
  onBold: () => void;
}

const ARROWS: Record<string, [number, number] | undefined> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };

interface Press { key: string; mod: boolean; shift: boolean }

/** Where a key takes the moving end of the selection. Null when it moves nothing. */
function target({ sheet, sel, rows, cols, page }: Options, { key, mod, shift }: Press): Pos | null {
  const from = shift && key !== "Tab" && key !== "Enter" ? sel.head : sel.anchor;
  const arrow = ARROWS[key];
  if (arrow) {
    const [dRow, dCol] = arrow;
    return mod ? jump(sheet, from, dRow, dCol, { row: rows - 1, col: cols - 1 }) : { row: from.row + dRow, col: from.col + dCol };
  }
  const used = usedSize(sheet);
  switch (key) {
    case "Tab": return { row: from.row, col: from.col + (shift ? -1 : 1) };
    case "Enter": return { row: from.row + (shift ? -1 : 1), col: from.col };
    case "PageDown": return { row: from.row + page(), col: from.col };
    case "PageUp": return { row: from.row - page(), col: from.col };
    case "Home": return { row: mod ? 0 : from.row, col: 0 };
    case "End": return mod ? { row: used.rows - 1, col: used.cols - 1 } : { row: from.row, col: (sheet.rows[from.row]?.length ?? 1) - 1 };
    default: return null;
  }
}

/** Shift + space takes the whole rows, Control + space the whole columns, Mod + A what is filled. */
function wide({ sheet, sel, rows, cols }: Options, { key, mod, shift }: Press, control: boolean): Sel | null {
  const r = rangeOf(sel);
  if (key === " " && shift) return { anchor: { row: r.top, col: 0 }, head: { row: r.bottom, col: cols - 1 } };
  if (key === " " && control) return { anchor: { row: 0, col: r.left }, head: { row: rows - 1, col: r.right } };
  if (key.toLowerCase() !== "a" || !mod) return null;
  const used = usedSize(sheet);
  return { anchor: { row: 0, col: 0 }, head: { row: Math.max(0, used.rows - 1), col: Math.max(0, used.cols - 1) } };
}

/** The keys of the grid while nothing is being typed. */
export function useGridKeys(o: Options) {
  // After Escape, Tab leaves the grid: the keyboard is never held inside it.
  const leaving = useRef(false);

  const write = ({ key, mod }: Press): boolean => {
    if (key === "F2") o.onEdit();
    else if (key === "Delete" || key === "Backspace") o.onAct("clear");
    else if (mod && key.toLowerCase() === "d") o.onAct("fillDown");
    else if (mod && key.toLowerCase() === "b") o.onBold();
    else return false;
    return true;
  };

  return (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    const mod = event.metaKey || event.ctrlKey;
    const press = { key: mod ? letterOf(event) : event.key, mod, shift: event.shiftKey };
    const { key, shift } = press;
    const leave = leaving.current;
    leaving.current = key === "Escape" || (leave && key === "Shift");
    if ((leave && key === "Tab") || (event.altKey && ARROWS[key])) return;

    const to = target(o, press);
    const all = to ? null : wide(o, press, event.ctrlKey);
    if (to) {
      const head = { row: Math.min(o.rows - 1, Math.max(0, to.row)), col: Math.min(o.cols - 1, Math.max(0, to.col)) };
      o.onSelect({ anchor: shift && key !== "Tab" && key !== "Enter" ? o.sel.anchor : head, head });
    } else if (all) o.onSelect(all);
    else if (o.readOnly || !write(press)) {
      // Not prevented: the letter itself, or the accent that waits for one, goes in the field.
      if (!o.readOnly && !mod && (key.length === 1 || key === "Dead" || key === "Process")) o.onType();
      return;
    }
    event.preventDefault();
  };
}
