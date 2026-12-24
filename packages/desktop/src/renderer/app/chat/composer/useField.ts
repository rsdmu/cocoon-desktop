import { useEffect, useLayoutEffect, useRef } from "react";
import { hear } from "../../areas.js";
import { changeDraft, useDraft } from "./drafts.js";

/** The field: its words are the draft, its height follows them, and other areas may put words in it. */
export function useField(key: string) {
  const { text } = useDraft(key);
  const field = useRef<HTMLTextAreaElement>(null);
  /** Where the caret goes once the new words are drawn. */
  const caret = useRef<number | null>(null);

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

  useEffect(() => hear("compose", ({ text: words, focus = true, command }) => {
    changeDraft(key, (before) => {
      // Its chip says the command: the field is left for what goes with it.
      if (command) return { text: "", command };
      const next = before.text.trim() ? `${before.text.trimEnd()}\n${words}` : words;
      caret.current = next.length;
      return { text: next };
    });
    if (focus) field.current?.focus();
  }), [key]);

  return {
    field,
    write: (words: string, at: number) => {
      caret.current = at;
      changeDraft(key, () => ({ text: words }));
    },
    focus: () => field.current?.focus(),
  };
}

export type ComposerField = ReturnType<typeof useField>;
