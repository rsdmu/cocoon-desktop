/**
 * One stop of Tab for a whole row, list or menu; arrows, Home, End and first letters inside.
 *
 * `useRoving(ref, …)` on the container. It writes the `tabindex` of the items itself: do not write
 * one in the markup. The stop is the item that has the focus, else the one chosen, else the last
 * one used, else the first. An item closed with its reason (`aria-disabled`) stays in reach.
 */
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { isComposing } from "./keys.js";

export interface RovingOptions {
  /** Selector of the items. All buttons and links when it is not given. */
  items?: string;
  axis?: "vertical" | "horizontal" | "both";
  /** Past the last one comes the first. True unless said. */
  loop?: boolean;
  /** A typed letter goes to the next item that begins with it. For menus and lists. */
  letters?: boolean;
  /** Told when a key moved to an item: a tab or a choice that follows the focus. */
  onMove?: (item: HTMLElement) => void;
}

/** Letters typed within this time make one word. */
const WORD_MS = 700;
const plain = (text: string): string => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().toLowerCase();

/** Where `key` leads from `at` in a list of `count`; null when the key is not a move. */
export function stepBy(key: string, at: number, count: number, { axis = "both", loop = true }: Pick<RovingOptions, "axis" | "loop"> = {}): number | null {
  if (!count) return null;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  const next = (axis !== "horizontal" && key === "ArrowDown") || (axis !== "vertical" && key === "ArrowRight");
  const back = (axis !== "horizontal" && key === "ArrowUp") || (axis !== "vertical" && key === "ArrowLeft");
  if (!next && !back) return null;
  if (at < 0) return next ? 0 : count - 1;
  const to = at + (next ? 1 : -1);
  return loop ? (to + count) % count : Math.max(0, Math.min(to, count - 1));
}

export interface Letters { typed: string; at: number }

/** The next of `texts` that begins with what is typed, accents apart; null when there is none. */
export function letterTo(key: string, at: number, texts: readonly string[], letters: Letters, now = performance.now()): number | null {
  if ([...key].length !== 1 || (key === " " && !letters.typed)) return null;
  const typed = (now - letters.at < WORD_MS ? letters.typed : "") + (key === " " ? " " : plain(key));
  letters.typed = typed;
  letters.at = now;
  // The same letter again goes on to the next word of that letter.
  const same = [...typed].every((letter) => letter === typed[0]);
  const search = same ? typed.slice(0, 1) : typed;
  const from = same ? at + 1 : Math.max(at, 0);
  for (let step = 0; step < texts.length; step += 1) {
    const index = (from + step) % texts.length;
    if (search && plain(texts[index] ?? "").startsWith(search)) return index;
  }
  return null;
}

const CHOSEN = '[aria-selected="true"], [aria-checked="true"], [aria-current]:not([aria-current="false"])';
const typing = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || target.matches('textarea, select, input:not([type="checkbox"], [type="radio"], [type="button"])'));

export function useRoving(ref: RefObject<HTMLElement | null>, options: RovingOptions = {}): void {
  const latest = useRef(options);
  const settle = useRef<() => void>(() => undefined);
  useLayoutEffect(() => {
    latest.current = options;
    settle.current();
  });

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    let last: HTMLElement | null = null;
    const letters: Letters = { typed: "", at: -Infinity };
    const itemsOf = (): HTMLElement[] =>
      [...node.querySelectorAll<HTMLElement>(latest.current.items ?? "button, a[href]")].filter(
        (item) => !item.matches(":disabled") && !item.closest("[hidden], [inert]"),
      );
    const settleNow = (): void => {
      const items = itemsOf();
      const stop = items.find((item) => item === document.activeElement) ?? items.find((item) => item.matches(CHOSEN)) ?? items.find((item) => item === last) ?? items[0];
      for (const item of items) {
        const index = item === stop ? 0 : -1;
        if (item.getAttribute("tabindex") !== String(index)) item.tabIndex = index;
      }
    };
    settle.current = settleNow;
    const onFocus = ({ target }: FocusEvent): void => {
      last = itemsOf().find((one) => one === target) ?? last;
      settleNow();
    };
    const onKeydown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || isComposing(event) || typing(event.target)) return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const items = itemsOf();
      const at = items.indexOf(document.activeElement as HTMLElement);
      const to = stepBy(event.key, at, items.length, latest.current)
        ?? (latest.current.letters ? letterTo(event.key, at, items.map((item) => item.textContent ?? ""), letters) : null);
      const item = to === null ? undefined : items[to];
      if (!item) return;
      event.preventDefault();
      event.stopPropagation();
      item.focus();
      item.scrollIntoView?.({ block: "nearest", inline: "nearest" });
      if (to !== at) latest.current.onMove?.(item);
    };
    const watch = new MutationObserver(settleNow);
    watch.observe(node, {
      childList: true, subtree: true, attributes: true,
      attributeFilter: ["disabled", "hidden", "aria-selected", "aria-checked", "aria-current"],
    });
    node.addEventListener("focusin", onFocus);
    node.addEventListener("focusout", settleNow);
    node.addEventListener("keydown", onKeydown);
    settleNow();
    return () => {
      settle.current = () => undefined;
      watch.disconnect();
      node.removeEventListener("focusin", onFocus);
      node.removeEventListener("focusout", settleNow);
      node.removeEventListener("keydown", onKeydown);
    };
  }, [ref]);
}
