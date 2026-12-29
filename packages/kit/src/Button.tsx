import { useEffect, useId, useImperativeHandle, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode, type Ref } from "react";
import type { ButtonProps } from "./props.js";
import { useHold } from "./behaviour/hold.js";
import { pageLocale } from "./behaviour/keys.js";
import "./Button.css";

/** How long the past word stands before the act comes back. */
const TOLD_MS = 1600;

/** True for a moment after `done` turns true; never for a page that opens already done. */
function useTold(done: boolean): boolean {
  const [told, setTold] = useState(false);
  const was = useRef(done);
  useEffect(() => {
    if (done === was.current) return;
    was.current = done;
    setTold(done);
  }, [done]);
  useEffect(() => {
    if (!told) return;
    const timer = setTimeout(() => setTold(false), TOLD_MS);
    return () => clearTimeout(timer);
  }, [told]);
  return told;
}

/** The most that was ever true in this run: a measure never goes back. */
function useMost(busy: boolean, progress: number | null): number {
  const [most, setMost] = useState(0);
  const now = busy && progress !== null ? Math.max(most, Math.min(1, progress)) : 0;
  if (now !== most) setMost(now);
  return now;
}

/** All the faces stand in the same cell: the widest one gives the width, and it never jumps. */
function Face({ on, className = "", children }: { on: boolean; className?: string; children: ReactNode }) {
  return (
    <span className={`ct-button-face ${className}${on ? "" : " ct-button-off"}`} aria-hidden={!on}>
      {children}
    </span>
  );
}

/**
 * What a person presses: its words on a soft ground. `solid` is the one act of a screen, `plain` a way
 * out or an act among the words of a row, `danger` what destroys, which is held. `why` closes it and
 * stands before it, in words; when the page already says the reason, give its id as `aria-describedby`
 * and it is not written twice. At work it keeps its width, its words and the focus, and takes no second press.
 */
export function Button(props: ButtonProps) {
  const { children, kind = "quiet", size = "m", busy = false, progress = null, done = false, past, why, hold, onPress } = props;
  const { href, type = "button", full, id, autoFocus, className, style, ref } = props;
  const node = useRef<HTMLButtonElement>(null);
  useImperativeHandle(ref, () => node.current as HTMLButtonElement, [href === undefined]);
  const made = useId();
  const closed = Boolean(why);
  // A page of the web opens beside Cocoon, never in its place.
  const away = href?.startsWith("https://") ? { target: "_blank", rel: "noreferrer" } : undefined;
  const told = useTold(done);
  const most = useMost(busy, progress);
  const measured = busy && progress !== null;
  const held = useHold(node, { on: Boolean(hold), off: busy || closed, act: () => onPress?.() });

  const face = told && past ? "past" : hold && held === "again" ? "again" : "act";
  const beside = why || hold?.how;
  const given = props["aria-describedby"];
  const press = (event: MouseEvent) => {
    if (busy || closed || hold) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    onPress?.();
  };

  const shared = {
    id,
    autoFocus,
    className: ["ct-button", `ct-button-${kind}`, size === "l" && "ct-button-l", hold && "ct-button-hold", closed && "ct-button-closed", busy && "ct-button-busy", held === "down" && "ct-button-held"].filter(Boolean).join(" "),
    "aria-disabled": closed || busy ? true : undefined,
    "aria-busy": busy || undefined,
    "aria-describedby": given ?? (beside ? `${made}-why` : undefined),
    "aria-expanded": props["aria-expanded"],
    "aria-controls": props["aria-controls"],
    "data-testid": props["data-testid"],
    onClick: press,
  };
  const inside = (
    <span className={measured ? "ct-button-faces ct-button-measured" : "ct-button-faces"}>
      <Face on={face === "act"} className="ct-button-words">
        {children}
        {busy && <span className={measured ? "ct-button-work ct-button-work-known" : "ct-button-work"} style={measured ? ({ "--done": most } as CSSProperties) : undefined} />}
      </Face>
      {past && (
        <Face on={face === "past"} className="ct-button-past">
          {past}
        </Face>
      )}
      {hold && <Face on={face === "again"}>{hold.again}</Face>}
      {measured && (
        <span className="ct-button-face ct-button-percent" aria-hidden="true">
          {new Intl.NumberFormat(pageLocale(), { style: "percent" }).format(most)}
        </span>
      )}
    </span>
  );

  return (
    <span className={["ct-act", full && "ct-act-full", className].filter(Boolean).join(" ")} style={style}>
      {beside && !given && <span className="ct-act-beside" id={`${made}-why`}>{beside}</span>}
      {href === undefined ? (
        <button {...shared} ref={node} type={type}>{inside}</button>
      ) : (
        <a {...shared} {...away} ref={node as unknown as Ref<HTMLAnchorElement>} href={closed ? undefined : href} role={closed ? "link" : undefined} tabIndex={closed ? 0 : undefined}>
          {inside}
        </a>
      )}
      {(past || hold) && (
        <span className="unseen" role="status">
          {face === "past" ? past : face === "again" ? `${hold?.again}. ${hold?.how}` : ""}
        </span>
      )}
    </span>
  );
}
