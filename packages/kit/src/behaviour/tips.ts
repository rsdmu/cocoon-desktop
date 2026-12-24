import { useEffect } from "react";
import { showKeys } from "./keys.js";

/**
 * The tooltips of the whole page: one engine, one layer. A control gives `data-ct-tip` (its
 * words) and `data-ct-tip-keys`; `data-ct-tip-side` on it or round it asks for a side. The words
 * show after a rest of the pointer or of the keyboard focus, or by a long press of a finger, and
 * at once when the neighbour's were just showing. They are drawn only: the control says them itself.
 */
export type TipSide = "top" | "bottom" | "left" | "right";

const REST_MS = 300;
const PRESS_MS = 500;
/** A finger hides the control: the words stay a moment once it has lifted. */
const LINGER_MS = 1500;
/** After one has hidden, how long the next still shows at once. */
const WARM_MS = 300;
const GAP = 6;
const EDGE = 8;
const ACROSS: Record<TipSide, TipSide> = { top: "bottom", bottom: "top", left: "right", right: "left" };

interface Box { left: number; top: number; right: number; bottom: number; width: number; height: number }

/** Beside its control, on the side asked, then the one across, then the others; never over it. */
export function placeTip(of: Box, tip: { width: number; height: number }, view: { width: number; height: number }, side: TipSide) {
  const room: Record<TipSide, number> = {
    top: of.top - GAP - tip.height,
    bottom: view.height - of.bottom - GAP - tip.height,
    left: of.left - GAP - tip.width,
    right: view.width - of.right - GAP - tip.width,
  };
  const order: TipSide[] = [side, ACROSS[side], "bottom", "top", "right", "left"];
  const chosen = order.find((one) => room[one] >= EDGE) ?? order.reduce((best, one) => (room[one] > room[best] ? one : best));
  const upright = chosen === "top" || chosen === "bottom";
  const within = (at: number, size: number, most: number) => Math.max(EDGE, Math.min(at, most - size - EDGE));
  const left = upright ? within(of.left + of.width / 2 - tip.width / 2, tip.width, view.width) : chosen === "left" ? of.left - GAP - tip.width : of.right + GAP;
  const top = !upright ? within(of.top + of.height / 2 - tip.height / 2, tip.height, view.height) : chosen === "top" ? of.top - GAP - tip.height : of.bottom + GAP;
  return { left: Math.round(left), top: Math.round(top), side: chosen };
}

function sideOf(control: Element): TipSide {
  const asked = control.closest<HTMLElement>("[data-ct-tip-side]")?.dataset.ctTipSide;
  if (asked) return asked as TipSide;
  // Under a neighbour of a vertical rail the words would cover it.
  return control.closest('[aria-orientation="vertical"]') ? "right" : "bottom";
}

/** A wrapper has no box of its own: its child is the control. */
const controlOf = (holder: HTMLElement) =>
  holder.classList.contains("ct-tip-for") ? (holder.firstElementChild as HTMLElement | null) : holder;

const holderOf = (target: EventTarget | null) =>
  target instanceof Element ? target.closest<HTMLElement>("[data-ct-tip]") : null;

function start(): () => void {
  const layer = document.createElement("div");
  layer.className = "ct-tip";
  layer.setAttribute("aria-hidden", "true");
  document.body.append(layer);

  let current: HTMLElement | null = null;
  let shown = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let hiddenAt = -WARM_MS;
  let finger = false;
  let swallow = false;
  /** Just pressed: its name does not come back until the pointer has left it. */
  let pressed: HTMLElement | null = null;
  let watching: MutationObserver | null = null;

  const hide = () => {
    clearTimeout(timer);
    watching?.disconnect();
    watching = null;
    current = null;
    if (!shown) return;
    shown = false;
    hiddenAt = performance.now();
    layer.classList.remove("ct-tip-on");
  };

  /** Writes and places it; false when there is nothing left to show. */
  const draw = (): boolean => {
    const control = current?.isConnected ? controlOf(current) : null;
    const text = current?.dataset.ctTip;
    // Open, it shows more than its name.
    if (!control || !text || control.getAttribute("aria-expanded") === "true") return false;
    const box = control.getBoundingClientRect();
    if (!box.width && !box.height) return false;
    const keys = current?.dataset.ctTipKeys;
    const words = document.createElement("span");
    words.textContent = text;
    layer.replaceChildren(words);
    if (keys && !finger) {
      const hint = document.createElement("kbd");
      hint.className = "ct-key";
      hint.textContent = showKeys(keys);
      layer.append(hint);
    }
    const at = placeTip(box, { width: layer.offsetWidth, height: layer.offsetHeight }, { width: window.innerWidth, height: window.innerHeight }, sideOf(control));
    layer.style.left = `${at.left}px`;
    layer.style.top = `${at.top}px`;
    layer.dataset.side = at.side;
    return true;
  };

  const show = () => {
    if (!draw()) return hide();
    shown = true;
    layer.classList.add("ct-tip-on");
    // Its words may change under the pointer (« Copy », « Copied »), or the control may go away.
    watching = new MutationObserver((changes) => {
      if (changes.every((change) => layer.contains(change.target) || change.target === layer)) return;
      const mine = changes.some((change) => change.type === "attributes" && current?.contains(change.target));
      if (!current?.isConnected || (mine && !draw())) hide();
    });
    watching.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-ct-tip", "aria-expanded"] });
  };

  const wait = (holder: HTMLElement, rest: number) => {
    if (holder === current) return;
    const warm = shown || performance.now() - hiddenAt < WARM_MS;
    hide();
    current = holder;
    timer = setTimeout(show, warm && !finger ? 0 : rest);
  };

  const gone = new AbortController();
  const options = { signal: gone.signal, capture: true };
  document.addEventListener("pointerover", (event) => {
    if (event.pointerType === "touch") return;
    finger = false;
    const holder = holderOf(event.target);
    if (holder !== pressed) pressed = null;
    if (holder && !pressed) wait(holder, REST_MS);
    else if (!holder && current && !current.querySelector(":focus-visible") && !current.matches(":focus-visible")) hide();
  }, options);
  document.documentElement.addEventListener("pointerleave", hide, { signal: gone.signal });
  document.addEventListener("focusin", (event) => {
    const holder = holderOf(event.target);
    if (!holder || !(event.target as Element).matches(":focus-visible")) return;
    finger = false;
    wait(holder, REST_MS);
  }, options);
  document.addEventListener("focusout", hide, options);
  document.addEventListener("pointerdown", (event) => {
    swallow = false;
    hide();
    const holder = holderOf(event.target);
    if (event.pointerType !== "touch" || !holder) {
      pressed = holder;
      return;
    }
    finger = true;
    wait(holder, PRESS_MS);
  }, options);
  document.addEventListener("pointerup", (event) => {
    if (event.pointerType !== "touch") return;
    clearTimeout(timer);
    if (!shown) return hide();
    // The long press asked for the name, not for the act.
    swallow = true;
    timer = setTimeout(hide, LINGER_MS);
  }, options);
  document.addEventListener("pointercancel", hide, options);
  document.addEventListener("click", (event) => {
    if (!swallow) return;
    swallow = false;
    event.preventDefault();
    event.stopPropagation();
  }, options);
  document.addEventListener("contextmenu", (event) => {
    if (finger && current && holderOf(event.target) === current) event.preventDefault();
  }, options);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") hide();
  }, options);
  window.addEventListener("scroll", (event) => {
    // Words that stream in another place scroll by themselves: only what carries the control counts.
    if (current && event.target instanceof Node && event.target.contains(current)) hide();
  }, options);
  window.addEventListener("blur", hide, { signal: gone.signal });
  window.addEventListener("resize", hide, { signal: gone.signal });
  return () => {
    hide();
    gone.abort();
    layer.remove();
  };
}

let users = 0;
let stop: (() => void) | null = null;

/** Every part that gives a tip calls it: the first one starts the engine, the last one stops it. */
export function useTips(): void {
  useEffect(() => {
    if (users++ === 0) stop = start();
    return () => {
      if (--users > 0) return;
      stop?.();
      stop = null;
    };
  }, []);
}
