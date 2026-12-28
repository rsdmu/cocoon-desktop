import { useEffect, useLayoutEffect, useRef } from "react";
import { useCoarse } from "@cocoon/kit";
import { hear } from "../../areas.js";
import { changeDraft, goesOnIn, useDraft } from "./drafts.js";
import { attach } from "./files.js";

/** Nothing the person chose has the focus: the page has it, or nothing. */
const isFree = ({ activeElement: at }: Document) => !at || at === document.body || at.id === "main";

/** The field: its words are the draft, its height follows them, and other areas may put words in it. */
export function useField(key: string) {
  const { text } = useDraft(key);
  const field = useRef<HTMLTextAreaElement>(null);
  /** Where the caret goes once the new words are drawn. */
  const caret = useRef<number | null>(null);
  const coarse = useCoarse();

  useLayoutEffect(() => {
    const area = field.current;
    if (!area) return;
    const stretch = () => {
      area.style.height = "auto";
      area.style.height = `${area.scrollHeight}px`;
    };
    stretch();
    if (caret.current !== null) {
      area.setSelectionRange(caret.current, caret.current);
      caret.current = null;
    }
    if (typeof ResizeObserver === "undefined") return;
    let width = area.offsetWidth;
    const watch = new ResizeObserver(() => {
      if (area.offsetWidth !== width) stretch();
      width = area.offsetWidth;
    });
    watch.observe(area);
    return () => watch.disconnect();
  }, [text]);

  useEffect(() => {
    // On a phone, the focus would open the keyboard over the answer.
    if (goesOnIn(key) && !coarse && isFree(document)) field.current?.focus({ preventScroll: true });
  }, [key, coarse]);

  useEffect(() => hear("compose", ({ text: words, focus = true, command, attachments = [] }) => {
    changeDraft(key, (before) => {
      // Its chip says the command: the field is left for what goes with it.
      if (command) return { text: "", command };
      const next = before.text.trim() ? `${before.text.trimEnd()}\n${words}` : words;
      caret.current = next.length;
      return { text: next };
    });
    for (const one of attachments) attach(key, one);
    if (focus) field.current?.focus();
  }), [key]);

  return {
    field,
    write: (words: string, at: number) => {
      caret.current = at;
      changeDraft(key, () => ({ text: words }));
    },
    /** Words that came by themselves become one step of the field: « Undo » gives back `before`, what they replaced included. */
    settle: (before: string, start: number, end: number, words: string) => {
      const area = field.current;
      if (!area) return;
      const { value, selectionEnd } = area;
      area.readOnly = false;
      area.value = before;
      area.setSelectionRange(start, end);
      // The only way a page has to write in the field's own history.
      if (!document.execCommand?.("insertText", false, words)) area.value = value;
      area.setSelectionRange(selectionEnd, selectionEnd);
    },
    focus: () => field.current?.focus(),
  };
}

export type ComposerField = ReturnType<typeof useField>;
