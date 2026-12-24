import { useEffect, useRef } from "react";
import type { KeyHintProps, TooltipProps } from "./props.js";
import { useTips } from "./behaviour/tips.js";
import { showKeys } from "./behaviour/keys.js";
import "./Tooltip.css";

/**
 * More words about a control that already has its own. Round one control only; an `IconButton`
 * shows its name by itself and needs none. The page has one layer for all of them.
 */
export function Tooltip({ text, keys, side, children }: TooltipProps) {
  useTips();
  const holder = useRef<HTMLSpanElement>(null);
  // The layer is drawn only: the control itself carries the words for a screen reader.
  useEffect(() => {
    const control = holder.current?.querySelector<HTMLElement>("button, a, input, select, textarea, [tabindex]");
    if (!control || !text || control.textContent?.trim() === text || control.getAttribute("aria-label") === text) return;
    control.setAttribute("aria-description", text);
    return () => control.removeAttribute("aria-description");
  });
  return (
    <span ref={holder} className="ct-tip-for" data-ct-tip={text || undefined} data-ct-tip-keys={keys} data-ct-tip-side={side}>
      {children}
    </span>
  );
}

/** The keys of an act, as this computer writes them: ⌘S, Ctrl+S. */
export function KeyHint({ keys }: KeyHintProps) {
  return <kbd className="ct-key">{showKeys(keys)}</kbd>;
}
