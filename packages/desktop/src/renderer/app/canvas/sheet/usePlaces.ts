import { useCallback, useEffect, useRef, useState } from "react";
import type { LocaleCode, Sheet } from "@cocoon/shared";
import { setSelection } from "../../../client/store.js";
import { hear } from "../../areas.js";
import { at, rangeName, rangeOf, readRange, type Range, type Sel } from "./range.js";
import { textOf } from "./useClipboard.js";

/** Most rows and columns whose words go with a question about the selection. */
const TOLD = { rows: 100, cols: 26 };
const FLASH = 1600;

export const selOf = (r: Range): Sel => ({ anchor: { row: r.top, col: r.left }, head: { row: r.bottom, col: r.right } });

/** What is selected on each sheet, found again when the sheet comes back; and going to a place asked from elsewhere. */
export function usePlaces(docId: string, sheets: Sheet[], sheet: Sheet, onSheet: (id: string) => void) {
  const [places, setPlaces] = useState<Record<string, Sel>>({});
  const [flash, setFlash] = useState<Range | null>(null);
  /** The person chose the cells. Where Cocoon goes to show something, nothing is chosen for the next request. */
  const [chosen, setChosen] = useState(false);
  const sel = places[sheet.id] ?? at(0, 0);

  const select = useCallback((next: Sel) => {
    setPlaces((old) => ({ ...old, [sheet.id]: next }));
    setChosen(true);
  }, [sheet.id]);

  const goTo = useCallback((sheetId: string, r: Range) => {
    onSheet(sheetId);
    setPlaces((old) => ({ ...old, [sheetId]: selOf(r) }));
    setChosen(true);
    // A new object each time: the same place asked twice lights up twice.
    setFlash({ ...r });
  }, [onSheet]);

  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(null), FLASH);
    return () => clearTimeout(timer);
  }, [flash]);

  const latest = useRef(sheets);
  latest.current = sheets;
  useEffect(() => hear("reveal", ({ docId: asked, range }) => {
    if (asked !== docId || !range) return;
    const target = latest.current.find((s) => s.id === range.sheetId) ?? latest.current[0];
    const r = readRange(range.a1);
    if (!target || !r) return;
    goTo(target.id, r);
    setChosen(false);
  }), [docId, goTo]);

  return { sel, select, goTo, flash, chosen: chosen && sheet.id in places };
}

/** Tells the conversation what is selected, once the person has selected something. */
export function useToldSelection(docId: string, sheet: Sheet, range: Range, chosen: boolean, locale: LocaleCode) {
  const name = rangeName(range);
  useEffect(() => {
    if (!chosen) return setSelection(null);
    const timer = setTimeout(() => setSelection({ docId, range: { sheetId: sheet.id, a1: name }, text: textOf(sheet, range, locale, TOLD) }), 150);
    return () => clearTimeout(timer);
  }, [chosen, docId, sheet, name, locale]); // eslint-disable-line react-hooks/exhaustive-deps -- `name` stands for `range`
  useEffect(() => () => setSelection(null), []);
}
