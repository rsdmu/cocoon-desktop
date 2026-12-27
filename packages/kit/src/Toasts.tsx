import { useEffect, useRef, useState, useSyncExternalStore, type FocusEvent } from "react";
import { createPortal } from "react-dom";
import { Button } from "./Button.js";
import { Icon } from "./Icon.js";
import { IconButton } from "./IconButton.js";
import type { IconName, ToastInput } from "./props.js";
import { onModal } from "./behaviour/layer.js";
import { isNarrow, useNarrow } from "./behaviour/media.js";
import { say } from "./behaviour/say.js";
import "./behaviour/opens.css";
import "./Toasts.css";

interface Told extends ToastInput { id: number; left: number; at: number }

const LIFE_MS = 6000;
const TICK_MS = 250;
/** Told this shortly before the page changes or a dialog opens, it is why. */
const JUST_MS = 1000;
/** How many are drawn; the others are one press away. On a phone each one covers the page. */
const MOST = 3;
const MOST_NARROW = 1;

let told: readonly Told[] = [];
let made = 0;
const listeners = new Set<() => void>();
const write = (next: readonly Told[]): void => {
  told = next;
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const remove = (id: number): void => write(told.filter((one) => one.id !== id));
const stays = (one: ToastInput): boolean => one.stay ?? (Boolean(one.act) || one.tone === "danger");

/** Tells something from anywhere. The same words again start anew, they do not pile up. Returns its way out. */
export function toast(input: ToastInput): () => void {
  const one: Told = { ...input, id: ++made, left: LIFE_MS, at: Date.now() };
  write([...told.filter((other) => other.text !== input.text || other.tone !== input.tone), one]);
  return () => remove(one.id);
}

/** Another page: what went wrong on the one before stays there. What can still be undone comes along. */
export function leaveToasts(): void {
  const old = (one: Told) => one.tone === "danger" && !one.act;
  if (!told.some(old)) return;
  const now = Date.now();
  write(told.filter((one) => !old(one) || now - one.at < JUST_MS).map((one) => (old(one) ? { ...one, stay: false } : one)));
}

// In a narrow window a toast lies over the title of what opens, and its way out. Good news leaves, unless
// it asks to stay; what went wrong and what can be undone stay, even when their time is counted.
onModal(() => {
  const now = Date.now();
  const old = (one: Told) => !stays(one) && !one.act && one.tone !== "danger" && one.tone !== "warning" && now - one.at >= JUST_MS;
  if (isNarrow() && told.some(old)) write(told.filter((one) => !old(one)));
});

/** Time passes for what is drawn and not read just now. */
function pass(): void {
  if (document.visibilityState === "hidden") return;
  for (const one of told) if (!stays(one)) one.left -= TICK_MS;
  if (told.some((one) => one.left <= 0)) write(told.filter((one) => one.left > 0));
}

const ICONS: Record<NonNullable<ToastInput["tone"]>, IconName | null> = { plain: null, success: "check", warning: "warning", danger: "warning" };

/**
 * The one stack of what is told by `toast()`, mounted once in the page. Bottom right, left of an
 * open panel; at the top on a phone, where the foot belongs to the composer. It never takes the
 * focus, waits under the pointer or the focus, and stays in reach while a dialog is open.
 */
export function Toasts() {
  const all = useSyncExternalStore(subscribe, () => told);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [unfolded, setUnfolded] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const origin = useRef<() => HTMLElement | null>(() => null);
  const most = useNarrow() ? MOST_NARROW : MOST;
  const some = all.length > 0;

  useEffect(() => {
    if (!some || hovered || focused) return;
    const clock = setInterval(pass, TICK_MS);
    return () => clearInterval(clock);
  }, [some, hovered, focused]);

  // The last one left without a word from the pointer: nothing is held any more.
  useEffect(() => {
    if (some) return;
    setHovered(false);
    setFocused(false);
    setUnfolded(false);
  }, [some]);

  // What had the focus is gone: it goes back where it came from.
  useEffect(() => {
    if (!focused || host.current?.contains(document.activeElement)) return;
    setFocused(false);
    if (!document.activeElement || document.activeElement === document.body) origin.current()?.focus({ preventScroll: true });
  }, [all, focused]);

  const onFocus = ({ relatedTarget }: FocusEvent) => {
    setFocused(true);
    if (relatedTarget instanceof HTMLElement && !host.current?.contains(relatedTarget)) origin.current = () => (relatedTarget.isConnected ? relatedTarget : null);
  };
  const onBlur = ({ relatedTarget }: FocusEvent) => {
    // No next target: the button may just have gone; the effect above decides.
    if (relatedTarget && !host.current?.contains(relatedTarget)) setFocused(false);
  };

  const drawn = unfolded ? all : all.slice(-most);
  const more = all.length - drawn.length;
  const draw = (alert: boolean) => drawn.filter((one) => (one.tone === "danger") === alert).map((one) => <Card key={one.id} one={one} />);
  return createPortal(
    <div
      ref={host}
      className="ct-toasts"
      data-not-shade=""
      onPointerEnter={({ pointerType }) => pointerType === "mouse" && setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={onFocus}
      onBlur={onBlur}
    >
      {more > 0 ? <Button kind="quiet" className="ct-toasts-more" onPress={() => setUnfolded(true)}>{say("others", more)}</Button> : null}
      {/* Both stand in the page from the start, so that what comes into them is heard. */}
      <div className="ct-toasts-list" role="alert" aria-atomic="false">{draw(true)}</div>
      <div className="ct-toasts-list" role="status" aria-atomic="false">{draw(false)}</div>
    </div>,
    document.body,
  );
}

function Card({ one }: { one: Told }) {
  const tone = one.tone ?? "plain";
  const icon = ICONS[tone];
  return (
    <div className={`ct-toast ct-toast-${tone}`}>
      {icon ? <span className="ct-toast-mark"><Icon name={icon} /></span> : null}
      <p>{one.text}</p>
      {one.act ? (
        <Button
          kind="quiet"
          onPress={() => {
            remove(one.id);
            one.act?.onPress();
          }}
        >
          {one.act.label}
        </Button>
      ) : null}
      <IconButton icon="close" label={say("close")} onPress={() => remove(one.id)} />
    </div>
  );
}
