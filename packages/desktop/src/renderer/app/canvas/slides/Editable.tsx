import { useLayoutEffect, useRef, type ClipboardEvent, type KeyboardEvent } from "react";
import { isComposing } from "@cocoon/kit";
import { flushSync } from "react-dom";

export interface EditableProps {
  value: string;
  label: string;
  className?: string;
  placeholder?: string;
  /** Without it the words are only shown. */
  onChange?: (value: string) => void;
  onKey?: (event: KeyboardEvent<HTMLElement>, caret: { at: number; end: number }) => void;
  /** Several lines were pasted: a list makes one point of each. */
  onLines?: (lines: string[], caret: { at: number; end: number }) => void;
  onFocus?: () => void;
  /** Names the part, so that the focus can be sent to it. */
  part?: string;
}

/** Words edited where they stand. The browser owns the text while it is typed; React only corrects it. */
export function Editable({ value, label, className, placeholder, onChange, onKey, onLines, onFocus, part }: EditableProps) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (ref.current && ref.current.textContent !== value) ref.current.textContent = value;
  }, [value]);

  if (!onChange) return <div className={`cv-words ${className ?? ""}`} data-part={part}>{value}</div>;

  const paste = (event: ClipboardEvent<HTMLDivElement>) => {
    event.preventDefault();
    const text = event.clipboardData.getData("text/plain");
    const lines = text.split(/\r?\n/).map((l) => l.replace(/^\s*[•\-–*]\s+/, "").trim()).filter(Boolean);
    const caret = caretOf(event.currentTarget);
    if (lines.length > 1 && onLines) return onLines(lines, caret);
    // Within a line everything counts: the spaces at the ends, and a dash. At its start, a bullet and blanks do not.
    const piece = text.replace(/[\r\n]+$/, "").replace(caret.at === 0 ? /^\s*(?:[•\-–*]\s+)?/ : "", "").replace(/\s+/g, " ");
    const flat = lines.length > 1 ? lines.join(" ") : piece;
    // Drawn at once: what is typed next goes after the pasted words.
    flushSync(() => onChange(value.slice(0, caret.at) + flat + value.slice(caret.end)));
    placeCaret(event.currentTarget, caret.at + flat.length);
  };

  return (
    <div
      ref={ref}
      className={`cv-words cv-words-edit ${className ?? ""}`}
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      role="textbox"
      tabIndex={0}
      aria-label={label}
      data-placeholder={placeholder}
      data-empty={value === "" || undefined}
      data-part={part}
      spellCheck
      onFocus={onFocus}
      onInput={(e) => onChange((e.currentTarget.textContent ?? "").replace(/[\r\n]+/g, " "))}
      onPaste={paste}
      onKeyDown={(e) => {
        if (isComposing(e.nativeEvent)) return;
        onKey?.(e, caretOf(e.currentTarget));
        // One line each: Enter never breaks the line of a title or a cell.
        if (e.key === "Enter" && !e.defaultPrevented) e.preventDefault();
      }}
    />
  );
}

function caretOf(el: HTMLElement): { at: number; end: number } {
  const selection = window.getSelection();
  const length = el.textContent?.length ?? 0;
  if (!selection || selection.rangeCount === 0 || !el.contains(selection.anchorNode)) return { at: length, end: length };
  const range = selection.getRangeAt(0);
  const before = range.cloneRange();
  before.selectNodeContents(el);
  before.setEnd(range.startContainer, range.startOffset);
  const at = before.toString().length;
  return { at, end: at + range.toString().length };
}

export function placeCaret(el: HTMLElement, at: number): void {
  el.focus();
  const node = el.firstChild;
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  if (node) range.setStart(node, Math.min(at, node.textContent?.length ?? 0));
  else range.setStart(el, 0);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
}
