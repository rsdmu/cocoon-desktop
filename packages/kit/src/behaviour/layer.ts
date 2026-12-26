/**
 * What is open, in one stack. A menu, a popover, a dialog and a panel call `useLayer(ref, …)` in
 * a component that is mounted only while it is open; the page behind, Escape, Tab, a press
 * outside, the focus on the way in and on the way back are decided here, once.
 *
 *  - `modal`: the page behind is inert, Tab goes round inside. What is around `card` is the shade:
 *    a press that began on it and ended on it leaves.
 *  - `float`: a menu, a popover. A press anywhere else leaves; so does Tab past its last control.
 *  - `docked`: a panel beside the work. Only Escape leaves it: at once when the focus is in it,
 *    else after the page had its own turn (a page that used the key calls `preventDefault`).
 *
 * Only what stands on top answers. `onLeave` is a request: a part that must stay, stays.
 */
import { createContext, useContext, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { rememberFocus, stopsIn } from "./stops.js";
import { isComposing } from "./keys.js";

export { stopsIn };
export type LayerKind = "modal" | "float" | "docked";
export type LeaveBy = "escape" | "outside" | "tab";
export interface LayerOptions {
  kind: LayerKind;
  onLeave: (by: LeaveBy) => void;
  /** `modal`: the part that is not the shade. The first child when it is not given. */
  card?: RefObject<HTMLElement | null>;
  /** What counts as inside though it stands elsewhere: the control that opened it. */
  inside?: () => Array<Element | null | undefined>;
  /** Where the focus goes: nothing said, `[data-autofocus]`, else the first control; `false` leaves it. */
  focus?: false | (() => HTMLElement | false | null | undefined);
}

/** Marks what lives over a dialog without being part of it or of the page behind: the toasts. */
const NOT_SHADE = "data-not-shade";

interface Layer { node: HTMLElement; options: LayerOptions; opener: () => HTMLElement | null }
const stack: Layer[] = [];
const topmost = (fits: (one: Layer) => boolean): Layer | undefined => [...stack].reverse().find(fits);

/** How many layers stand over the page, docked panels apart. */
const layersOpen = (): number => stack.filter((one) => one.options.kind !== "docked").length;

/** The dialog a part stands in: what it opens is drawn in that dialog, where it can be reached. */
export const LayerHome = createContext<RefObject<HTMLElement | null> | null>(null);
export function useLayerHome(): HTMLElement {
  return useContext(LayerHome)?.current ?? document.body;
}

/* ── The page behind ── */

const held = new Map<HTMLElement, boolean>();
let overflow: string | null = null;

function settlePage(): void {
  const front = topmost((one) => one.options.kind === "modal");
  const from = front ? stack.indexOf(front) : -1;
  const reachable = from < 0 ? [] : stack.slice(from).map((one) => one.node);
  for (const child of document.body.children) {
    if (!(child instanceof HTMLElement) || child.hasAttribute(NOT_SHADE)) continue;
    const stays = from < 0 || reachable.some((node) => child.contains(node));
    if (stays && held.has(child)) {
      child.toggleAttribute("inert", held.get(child));
      held.delete(child);
    } else if (!stays && !held.has(child)) {
      held.set(child, child.hasAttribute("inert"));
      child.setAttribute("inert", "");
    }
  }
  for (const element of [...held.keys()]) if (!element.isConnected) held.delete(element);
  const { style } = document.body;
  if (from >= 0 && overflow === null) {
    overflow = style.overflow;
    style.overflow = "hidden";
  } else if (from < 0 && overflow !== null) {
    style.overflow = overflow;
    overflow = null;
  }
}

/** The height the on-screen keyboard takes, for what lies at the foot of the window. */
function settleKeyboard(): void {
  const view = window.visualViewport;
  const taken = view && view.scale === 1 ? Math.max(0, Math.round(window.innerHeight - view.height - view.offsetTop)) : 0;
  document.documentElement.style.setProperty("--ct-room-keyboard", `${stack.length ? taken : 0}px`);
}

/* ── Keys ── */

function onEscape(event: KeyboardEvent): void {
  const at = document.activeElement;
  const one = topmost(({ options, node }) => options.kind !== "docked" || node.contains(at));
  if (one) {
    event.preventDefault();
    event.stopPropagation();
    one.options.onLeave("escape");
    return;
  }
  const docked = stack.at(-1);
  if (!docked) return;
  // The page's own listeners stand on `window`, after this one: they come first.
  setTimeout(() => {
    if (!event.defaultPrevented && stack.includes(docked) && !layersOpen()) docked.options.onLeave("escape");
  });
}

function round(one: Layer, event: KeyboardEvent): void {
  const others = [...document.querySelectorAll(`[${NOT_SHADE}]`)].flatMap(stopsIn);
  const stops = [...stopsIn(one.node), ...others];
  const at = stops.indexOf(document.activeElement as HTMLElement);
  const step = event.shiftKey ? -1 : 1;
  const active = document.activeElement;
  // From a title or a text in it, the browser finds the next stop alone.
  if (at < 0 && active !== one.node && one.node.contains(active) && stops.length > 1) return;
  event.preventDefault();
  const to = at < 0 ? (step > 0 ? 0 : stops.length - 1) : (at + step + stops.length) % stops.length;
  (stops[to] ?? one.node).focus();
}

function onTab(event: KeyboardEvent): void {
  const one = topmost((other) => other.options.kind !== "docked");
  if (!one) return;
  if (one.options.kind === "modal") return round(one, event);
  const at = document.activeElement;
  const stops = stopsIn(one.node);
  if (!at || !one.node.contains(at)) {
    // From the control that opened it, Tab enters it, wherever it is drawn.
    const from = one.options.inside?.().some((element) => element?.contains(at)) ?? false;
    if (from && !event.shiftKey && stops[0]) {
      event.preventDefault();
      stops[0].focus({ preventScroll: true });
    }
    return;
  }
  const leaves = event.shiftKey ? at === stops[0] || at === one.node : at === (stops.at(-1) ?? at);
  if (!leaves) return;
  // It closes behind the person, who goes on from the control that opened it.
  one.opener()?.focus({ preventScroll: true });
  if (event.shiftKey) event.preventDefault();
  one.options.onLeave("tab");
}

function onKeydown(event: KeyboardEvent): void {
  if (event.defaultPrevented || isComposing(event)) return;
  if (event.key === "Escape") onEscape(event);
  else if (event.key === "Tab" && !event.altKey && !event.ctrlKey && !event.metaKey) onTab(event);
}

/* ── Presses ── */

/** The press that is ending may not leave a dialog: it began inside, or closed something. */
let spent = false;

const onShade = (one: Layer, target: Element): boolean =>
  one.node.contains(target) && !(one.options.card?.current ?? one.node.firstElementChild)?.contains(target);

function onPointerdown({ target }: PointerEvent): void {
  spent = false;
  if (!(target instanceof Element) || target.closest(`[${NOT_SHADE}]`)) return;
  for (const one of [...stack].reverse()) {
    if (one.options.kind === "docked") {
      if (one.node.contains(target)) return;
    } else if (one.options.kind === "modal") {
      if (!onShade(one, target)) spent = true;
      return;
    } else {
      if (one.node.contains(target) || one.options.inside?.().some((other) => other?.contains(target))) return;
      one.options.onLeave("outside");
      spent = true;
    }
  }
}

function onClick({ target }: MouseEvent): void {
  const was = spent;
  spent = false;
  const one = topmost((other) => other.options.kind !== "docked");
  if (was || one?.options.kind !== "modal" || !(target instanceof Element) || !onShade(one, target)) return;
  one.options.onLeave("outside");
}

function listen(on: boolean): void {
  const act = on ? "addEventListener" : "removeEventListener";
  document[act]("keydown", onKeydown as EventListener);
  document[act]("pointerdown", onPointerdown as EventListener, true);
  document[act]("click", onClick as EventListener, true);
  window.visualViewport?.[act]("resize", settleKeyboard);
  window.visualViewport?.[act]("scroll", settleKeyboard);
}

/* ── In and out ── */

const opened = new Set<() => void>();
/** Calls back each time something that holds the page opens. */
export function onModal(listener: () => void): void {
  opened.add(listener);
}

function openerNow(): () => HTMLElement | null {
  const find = rememberFocus();
  // Opened from a menu that goes away: the focus comes back to what opened the menu.
  const from = topmost((one) => one.options.kind !== "docked" && one.node.contains(document.activeElement));
  return () => {
    const own = find();
    return own && !(from && !from.node.isConnected) ? own : (from?.opener() ?? own);
  };
}

function enter(one: Layer): void {
  const { focus } = one.options;
  if (focus === false || one.node.contains(document.activeElement)) return;
  const asked = focus?.();
  if (asked === false) return;
  const target = asked ?? one.node.querySelector<HTMLElement>("[data-autofocus]") ?? stopsIn(one.node)[0] ?? one.node;
  target.focus({ preventScroll: true });
}

/** React has let the element go: it comes back, inert and nameless, for its `[data-leaving]` animation. */
function fadeAway(node: HTMLElement, home: Element, scrolled: Array<[Element, number]>): void {
  if (typeof node.getAnimations !== "function" || !home.isConnected) return;
  for (const element of [node, ...node.querySelectorAll("*")]) {
    for (const name of ["id", "role", "aria-modal", "aria-label", "aria-labelledby", "data-testid", "name"]) element.removeAttribute(name);
  }
  node.setAttribute("data-leaving", "");
  node.setAttribute("aria-hidden", "true");
  node.setAttribute("inert", "");
  home.append(node);
  for (const [element, top] of scrolled) element.scrollTop = top;
  // A loop inside never ends: it is not waited for.
  const moves = node.getAnimations({ subtree: true }).filter((move) => Number.isFinite(move.effect?.getComputedTiming().endTime));
  void Promise.allSettled(moves.map((move) => move.finished)).then(() => node.remove());
}

/** For the outermost element of a part that is mounted while it is open. */
export function useLayer(ref: RefObject<HTMLElement | null>, options: LayerOptions): void {
  // Read as it is first drawn: a field with `autoFocus` takes the focus before any effect.
  const [opener] = useState(openerNow);
  const layer = useRef<Layer | null>(null);
  const latest = useRef(options);
  const { kind } = options;

  useLayoutEffect(() => {
    latest.current = options;
    if (layer.current) layer.current.options = options;
  });

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const one: Layer = { node, options: latest.current, opener };
    layer.current = one;
    if (!node.hasAttribute("tabindex")) node.tabIndex = -1;
    if (!stack.length) listen(true);
    stack.push(one);
    settlePage();
    settleKeyboard();
    enter(one);
    if (one.options.kind === "modal") for (const listener of opened) listener();
    return () => {
      const home = node.parentElement;
      const inside = node.contains(document.activeElement);
      const scrolled = [...node.querySelectorAll("*")].filter((element) => element.scrollTop > 0).map((element): [Element, number] => [element, element.scrollTop]);
      layer.current = null;
      stack.splice(stack.indexOf(one), 1);
      if (!stack.length) listen(false);
      // After the change is written: React puts no focus back over ours, and its handlers hear it.
      queueMicrotask(() => {
        settlePage();
        settleKeyboard();
        const now = document.activeElement;
        // Whoever has placed the focus elsewhere meanwhile keeps it.
        if (!node.isConnected && (!now || now === document.body) && (inside || one.options.kind === "modal")) {
          opener()?.focus({ preventScroll: true });
        }
        if (!node.isConnected && home) fadeAway(node, home, scrolled);
      });
    };
  }, [ref, opener]);

  // A window that becomes narrow turns a menu into a sheet, which holds the page.
  useLayoutEffect(settlePage, [kind]);
}
