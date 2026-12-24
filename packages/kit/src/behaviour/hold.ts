import { useEffect, useRef, useState, type RefObject } from "react";

/** `down`: held, the fill grows. `again`: a short press, a second one acts. */
export type HoldState = "rest" | "down" | "again";

const HOLD_MS = 900;
/** The second press counts from this long after the first: a drumming finger never acts. */
const APART_MS = 600;

/** Length of the hold, from the token, so the fill and the act end together. */
function holdTime(): number {
  const value = getComputedStyle(document.documentElement).getPropertyValue("--ct-dur-hold").trim();
  const read = parseFloat(value) || 0;
  return (value.endsWith("ms") ? read : read * 1000) || HOLD_MS;
}

interface Given { act: () => void; state: (now: HoldState) => void; off: boolean }

/**
 * Hold to confirm: by finger, mouse, or Space and Enter kept down. It acts once, at the end of
 * the hold. Letting go early, sliding off, scrolling, Escape, Tab or a window that goes away
 * sends nothing. A short press turns to `again`: a second press then acts. A press from a
 * screen reader, by voice or by a switch has no hold in it and takes that same road.
 */
function watch(node: HTMLElement, given: { current: Given }): () => void {
  let now: HoldState = "rest";
  let by: "pointer" | "key" | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let armedAt = 0;
  /** The click that ends a press of the hand: already counted. */
  let clickIsOurs = false;
  let second = false;

  const to = (next: HoldState) => {
    if (next === now) return;
    now = next;
    given.current.state(next);
  };
  const rest = () => {
    clearTimeout(timer);
    by = null;
    second = false;
    to("rest");
  };
  const fire = () => {
    rest();
    given.current.act();
  };
  const begin = (from: "pointer" | "key") => {
    second = now === "again";
    by = from;
    clearTimeout(timer);
    timer = setTimeout(fire, holdTime());
    to("down");
  };
  const short = () => {
    const was = second || now === "again";
    const late = performance.now() - armedAt >= APART_MS;
    clearTimeout(timer);
    by = null;
    second = false;
    if (was && late) return fire();
    armedAt = performance.now();
    to("again");
  };

  const gone = new AbortController();
  const { signal } = gone;
  node.addEventListener("pointerdown", (event) => {
    clickIsOurs = false;
    if (given.current.off || event.button !== 0 || by) return;
    begin("pointer");
  }, { signal });
  node.addEventListener("pointerup", () => {
    clickIsOurs = true;
    if (by === "pointer") short();
  }, { signal });
  node.addEventListener("pointercancel", rest, { signal });
  node.addEventListener("pointerleave", (event) => {
    // A finger that lifts also « leaves »: its pointerup has already been counted.
    if (by === "pointer" || (now === "again" && event.pointerType === "mouse")) rest();
  }, { signal });
  node.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (!given.current.off && !event.repeat && !by) begin("key");
      return;
    }
    if (!by || (event.key !== "Escape" && event.key !== "Tab")) return;
    // This Escape stops the hold; the next one is the dialog's.
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
    }
    rest();
  }, { signal });
  node.addEventListener("keyup", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    if (by === "key") short();
  }, { signal });
  node.addEventListener("blur", rest, { signal });
  node.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (clickIsOurs) {
      clickIsOurs = false;
      return;
    }
    if (!given.current.off && !by) short();
  }, { signal, capture: true });
  node.addEventListener("contextmenu", (event) => {
    if (by) event.preventDefault();
  }, { signal });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") rest();
  }, { signal });
  window.addEventListener("blur", rest, { signal });
  window.addEventListener("scroll", () => {
    if (by === "pointer") rest();
  }, { signal, capture: true });
  return () => {
    clearTimeout(timer);
    gone.abort();
  };
}

export function useHold(node: RefObject<HTMLElement | null>, { on, off, act }: { on: boolean; off: boolean; act: () => void }): HoldState {
  const [state, setState] = useState<HoldState>("rest");
  const given = useRef<Given>({ act, state: setState, off });
  useEffect(() => {
    given.current = { act, state: setState, off };
  });
  // Closed or at work: what had begun is given up.
  useEffect(() => {
    if (!on || off || !node.current) return;
    const stop = watch(node.current, given);
    return () => {
      stop();
      setState("rest");
    };
  }, [node, on, off]);
  return state;
}
