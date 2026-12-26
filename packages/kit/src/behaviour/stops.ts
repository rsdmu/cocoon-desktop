const CONTROLS = [
  "a[href]", "button", 'input:not([type="hidden"])', "select", "textarea", "summary", '[contenteditable="true"]', "[tabindex]",
].join(",");

const shown = (element: HTMLElement): boolean =>
  !element.closest("[inert], [hidden]") && (element.checkVisibility?.({ visibilityProperty: true }) ?? true);

/** The stops of Tab inside `node`, in order. A radio group is one stop, as in the browser. */
export function stopsIn(node: Element): HTMLElement[] {
  return [...node.querySelectorAll<HTMLElement>(CONTROLS)].filter((element) => {
    if (element.tabIndex < 0 || element.matches(":disabled") || !shown(element)) return false;
    if (!(element instanceof HTMLInputElement) || element.type !== "radio" || element.checked || !element.name) return true;
    const group = [...node.querySelectorAll<HTMLInputElement>('input[type="radio"]')].filter(
      (other) => other.name === element.name && other.form === element.form,
    );
    return !group.some((other) => other.checked) && group[0] === element;
  });
}

const canTake = (element: HTMLElement): boolean => element.isConnected && shown(element) && !element.matches(":disabled");

/** On an iPhone every browser is this one. */
const isSafari = (): boolean => /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Edg/.test(navigator.userAgent);

/**
 * As in the other browsers, a button that is clicked takes the focus. Safari gives it to what stands around:
 * a button beside a table cell closed with the cell before the press was done. One that keeps the focus elsewhere
 * has already refused the press, and is left alone.
 */
export function focusPressed(event: MouseEvent): void {
  const button = event.target instanceof Element ? event.target.closest("button") : null;
  // Held back, the press would also not begin a drag.
  if (!button || event.button !== 0 || event.defaultPrevented || button.closest("[draggable=true]")) return;
  event.preventDefault();
  // A mouse needs no ring around what it just pressed.
  button.focus({ preventScroll: true, focusVisible: false } as FocusOptions);
}

let pressed: { element: HTMLElement; at: number } | null = null;
if (typeof document !== "undefined") {
  // Safari gives no focus to a button that is clicked: the press says what opened the part.
  document.addEventListener("pointerdown", ({ target }) => {
    const element = target instanceof Element ? target.closest<HTMLElement>(CONTROLS) : null;
    pressed = element ? { element, at: performance.now() } : null;
  }, true);
  if (isSafari()) document.addEventListener("mousedown", focusPressed);
}

/** Remembers what has the focus now, and its place: when it is gone later, its neighbour answers. */
export function rememberFocus(): () => HTMLElement | null {
  const active = document.activeElement;
  const origin = active instanceof HTMLElement && active !== document.body
    ? active
    : pressed && performance.now() - pressed.at < 1000 ? pressed.element : null;
  if (!origin) return () => null;
  const places: Array<{ around: HTMLElement; index: number }> = [];
  for (let around = origin.parentElement; around && around !== document.body && places.length < 8; around = around.parentElement) {
    places.push({ around, index: stopsIn(around).indexOf(origin) });
  }
  return () => {
    if (canTake(origin)) return origin;
    for (const { around, index } of places) {
      if (!around.isConnected) continue;
      const stops = stopsIn(around);
      if (stops.length) return stops[Math.min(Math.max(index, 0), stops.length - 1)] ?? null;
    }
    return null;
  };
}
