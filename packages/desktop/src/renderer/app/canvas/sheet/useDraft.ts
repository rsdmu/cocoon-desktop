import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { isComposing } from "@cocoon/kit";
import { flushSync } from "react-dom";
import type { LocaleCode } from "@cocoon/shared";
import { canPoint, finished, functionToken, pointAt, references, takeFunction, type Draft } from "./draft.js";
import { functionsFor } from "./functions.js";
import { rangeName, type Range } from "./range.js";

interface Options {
  locale: LocaleCode;
  /** The text of the cell as it is. */
  rest: string;
  onCommit: (text: string) => void;
  /** Where to go after Enter, Tab or an arrow. */
  onMove: (dRow: number, dCol: number) => void;
  /** The grid takes the focus back. */
  onLeave: () => void;
}

const ARROWS: Record<string, [number, number] | undefined> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };

/** What is being typed in the active cell, with the help for functions and the cells pressed for a formula. */
export function useDraft({ locale, rest, onCommit, onMove, onLeave }: Options) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [caret, setCaret] = useState(0);
  const [choice, setChoice] = useState(0);
  const [closed, setClosed] = useState(false);
  const listId = `csh${useId().replace(/[^\w]/g, "")}`;
  const inCell = useRef<HTMLInputElement>(null);
  const inField = useRef<HTMLInputElement>(null);

  const now = useRef({ draft, onCommit });
  now.current = { draft, onCommit };
  // Words typed and not yet entered are kept when the person opens another work.
  useEffect(() => () => { if (now.current.draft) now.current.onCommit(now.current.draft.text); }, []);

  const token = draft && !closed ? functionToken(draft.text, caret) : null;
  const items = token ? functionsFor(token, locale) : [];
  const help = items.length ? { id: listId, items, index: Math.min(choice, items.length - 1) } : null;

  const write = (next: Draft, at: number) => { setDraft(next); setCaret(at); setClosed(false); setChoice(0); };

  const begin = useCallback((mode: Draft["mode"], text: string, where: "cell" | "field") => {
    // At once, so that the key being pressed (an accent too) is written in the field.
    flushSync(() => { setDraft({ text, mode }); setCaret(text.length); setClosed(false); setChoice(0); });
    const input = (where === "cell" ? inCell.current : null) ?? inField.current;
    input?.focus({ preventScroll: true });
    input?.setSelectionRange(text.length, text.length);
  }, []);

  /** Enters what is typed; the focus stays where it is. */
  const commit = () => {
    if (!draft) return;
    setDraft(null);
    if (draft.text !== rest) onCommit(finished(draft.text));
  };
  const accept = (dRow: number, dCol: number) => { commit(); onMove(dRow, dCol); onLeave(); };
  const cancel = () => { setDraft(null); onLeave(); };

  const take = (index: number) => {
    if (!draft || !token || !items[index]) return;
    const next = takeFunction(draft.text, caret, token, items[index].name);
    write({ mode: "edit", text: next.text, point: { from: next.caret, to: next.caret } }, next.caret);
  };

  /** A pressed cell written in the formula. False when the text does not wait for one. */
  const point = (range: Range, moving: boolean): boolean => {
    if (!draft || (!moving && !canPoint(draft, caret))) return false;
    const next = pointAt(draft, caret, rangeName(range));
    write(next, next.point!.to);
    return true;
  };

  /** The keys of the list of functions. True when one was for it. */
  const helpKey = (key: string): boolean => {
    if (!help) return false;
    if (key === "ArrowDown" || key === "ArrowUp") setChoice((help.index + (key === "ArrowDown" ? 1 : -1) + items.length) % items.length);
    else if (key === "Tab" || (key === "Enter" && token !== items[help.index].name)) take(help.index);
    else if (key === "Escape") setClosed(true);
    else return false;
    return true;
  };
  const draftKey = (key: string, back: boolean): boolean => {
    if (!draft) return false;
    const arrow = ARROWS[key];
    if (key === "Enter") accept(back ? -1 : 1, 0);
    else if (key === "Tab") accept(0, back ? -1 : 1);
    else if (key === "Escape") cancel();
    else if (key === "F2") setDraft({ ...draft, mode: draft.mode === "edit" ? "type" : "edit" });
    else if (arrow && draft.mode === "type" && !draft.text.startsWith("=")) accept(...arrow);
    else return false;
    return true;
  };

  return {
    draft, help, inCell, inField, begin, commit, cancel, accept, take, point,
    refs: draft ? references(draft.text) : [],
    /** What both fields share. */
    field: {
      onText: (text: string, at: number) => write({ text, mode: draft?.mode ?? "edit" }, at),
      onCaret: setCaret,
      onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
        if (!draft) return;
        // Undo and the letters belong to the field while something is typed in it, not to the work.
        event.stopPropagation();
        if (isComposing(event.nativeEvent)) return;
        if (helpKey(event.key) || draftKey(event.key, event.shiftKey)) event.preventDefault();
      },
    },
  };
}
