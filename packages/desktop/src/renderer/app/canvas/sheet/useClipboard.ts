import { useEffect, useRef } from "react";
import { cellText, type DocOp, type LocaleCode, type Sheet } from "@cocoon/shared";
import { readTsv, toTsv } from "./clipboard.js";
import { clear, clipOf, pasteClip, pasteText, setCells, type CellEdit, type Clip } from "./edits.js";
import { cellAt, fits, usedSize, type Range } from "./range.js";

interface Options {
  sheet: Sheet;
  sheets: Sheet[];
  range: Range;
  locale: LocaleCode;
  readOnly: boolean;
  /** The grid itself has the focus: in a field the browser copies and pastes by itself. */
  here: () => boolean;
  onEdit: (ops: DocOp[]) => void;
  onPasted: (range: Range) => void;
  /** It would run over the last cell a sheet can hold: nothing is written. */
  onPast: () => void;
  onCopied: (range: Range) => void;
  /** The browser does not give what was copied. */
  onBlocked: () => void;
}

/** The words of a range, as they are shown, within what is filled and `most` rows and columns. */
export function textOf(sheet: Sheet, r: Range, locale: LocaleCode, most = { rows: Infinity, cols: Infinity }): string {
  const used = usedSize(sheet);
  const lines: string[][] = [];
  for (let row = r.top; row <= Math.min(r.bottom, used.rows - 1, r.top + most.rows - 1); row++) {
    const line: string[] = [];
    for (let col = r.left; col <= Math.min(r.right, used.cols - 1, r.left + most.cols - 1); col++) line.push(cellText(cellAt(sheet, row, col), locale));
    lines.push(line);
  }
  return toTsv(lines);
}

/** Pasted cells, and what they leave behind when they were cut. */
function moveOps(clip: Clip, cells: CellEdit[], sheets: Sheet[], sheetId: string): DocOp[] {
  const from = clip.cut ? sheets.find((s) => s.id === clip.sheetId) : undefined;
  if (!from) return [setCells(sheetId, cells)];
  const gone = clear(from, clip.range).map((c) => ({ ...c, cell: null }));
  if (from.id !== sheetId) return [setCells(from.id, gone), setCells(sheetId, cells)];
  // In one write when it stays on its sheet, so that one undo brings everything back.
  const taken = new Set(cells.map((c) => `${c.row}:${c.col}`));
  return [setCells(sheetId, [...gone.filter((c) => !taken.has(`${c.row}:${c.col}`)), ...cells])];
}

/** Copy, cut and paste as tab-separated text; cells copied here keep their formulas and their look. */
export function useClipboard(options: Options) {
  const latest = useRef(options);
  latest.current = options;
  const clip = useRef<Clip | null>(null);

  const take = (cut: boolean): string => {
    const { sheet, range, locale, readOnly, onCopied } = latest.current;
    const used = usedSize(sheet);
    const held = {
      ...range,
      bottom: Math.max(range.top, Math.min(range.bottom, used.rows - 1)),
      right: Math.max(range.left, Math.min(range.right, used.cols - 1)),
    };
    const text = textOf(sheet, held, locale);
    clip.current = clipOf(sheet, held, text, cut && !readOnly);
    onCopied(held);
    return text;
  };

  const put = (raw: string) => {
    const { sheet, sheets, range, locale, readOnly, onEdit, onPasted, onPast } = latest.current;
    const text = raw.replace(/\r\n?/g, "\n");
    const own = clip.current?.text === text || clip.current?.text === text.replace(/\n$/, "") ? clip.current : null;
    if (readOnly || (text === "" && !own)) return;
    const laid = own ? pasteClip(own, range) : pasteText(sheet, readTsv(text), range, locale);
    if (!fits(laid.range)) return onPast();
    onEdit(own ? moveOps(own, laid.cells, sheets, sheet.id) : [setCells(sheet.id, laid.cells)]);
    if (own?.cut) clip.current = null;
    onPasted(laid.range);
  };

  useEffect(() => {
    const copying = (event: ClipboardEvent) => {
      if (!latest.current.here() || !event.clipboardData) return;
      event.preventDefault();
      event.clipboardData.setData("text/plain", take(event.type === "cut"));
    };
    const pasting = (event: ClipboardEvent) => {
      if (!latest.current.here() || !event.clipboardData) return;
      event.preventDefault();
      put(event.clipboardData.getData("text/plain"));
    };
    document.addEventListener("copy", copying);
    document.addEventListener("cut", copying);
    document.addEventListener("paste", pasting);
    return () => {
      document.removeEventListener("copy", copying);
      document.removeEventListener("cut", copying);
      document.removeEventListener("paste", pasting);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- both read `latest`

  /** From the menu, where the browser may refuse: cells copied here can still be pasted. */
  const fallBack = () => (clip.current ? put(clip.current.text) : latest.current.onBlocked());
  return {
    copy: (cut: boolean) => void navigator.clipboard?.writeText(take(cut)).catch(() => undefined),
    paste: () => {
      const reading = navigator.clipboard?.readText?.();
      if (reading) reading.then(put, fallBack);
      else fallBack();
    },
  };
}
