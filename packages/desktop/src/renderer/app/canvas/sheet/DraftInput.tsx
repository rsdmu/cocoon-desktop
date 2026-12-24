import { useLayoutEffect, useRef, type KeyboardEvent, type Ref } from "react";
import type { Draft } from "./draft.js";

export interface DraftInputProps {
  draft: Draft | null;
  /** What the cell holds while nothing is being typed. */
  rest: string;
  label: string;
  className: string;
  readOnly?: boolean;
  placeholder?: string;
  /** The list of functions under it, for a screen reader. */
  list?: { id: string; index: number } | null;
  onText: (text: string, caret: number) => void;
  onCaret: (caret: number) => void;
  onStart?: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
  ref?: Ref<HTMLInputElement>;
}

/** One line of text shared by the cell and the field at the top: both show the same draft. */
export function DraftInput(p: DraftInputProps) {
  const own = useRef<HTMLInputElement | null>(null);
  const point = p.draft?.point;
  // After a pressed cell was written, the caret stands behind it.
  useLayoutEffect(() => {
    if (point && own.current === document.activeElement) own.current?.setSelectionRange(point.to, point.to);
  }, [point]);
  return (
    <input
      ref={(node) => {
        own.current = node;
        if (typeof p.ref === "function") p.ref(node);
        else if (p.ref) p.ref.current = node;
      }}
      className={p.className} type="text" value={p.draft?.text ?? p.rest} aria-label={p.label} placeholder={p.placeholder}
      readOnly={p.readOnly} spellCheck={false} autoComplete="off" autoCapitalize="off" enterKeyHint="done"
      role="combobox" aria-expanded={!!p.list} aria-controls={p.list?.id} aria-autocomplete="list"
      aria-activedescendant={p.list ? `${p.list.id}-${p.list.index}` : undefined}
      onFocus={() => { if (!p.draft && !p.readOnly) p.onStart?.(); }}
      onChange={(e) => p.onText(e.target.value, e.target.selectionStart ?? e.target.value.length)}
      onSelect={(e) => p.onCaret(e.currentTarget.selectionStart ?? 0)}
      onKeyDown={p.onKeyDown}
    />
  );
}
